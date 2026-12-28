import { svgMediaType } from "./asset-svg.js";
import { createHash, randomUUID } from "node:crypto";
import {
  accessSync,
  constants,
  createReadStream,
  existsSync,
  readFileSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { type FileHandle, mkdir, open, rename, rm } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import type { AssetStorageRef, MapAsset } from "@open-tabletop/core";

export interface AssetStorage {
  readonly provider: AssetStorageRef["provider"];
  /** Prepare provider-owned resources required before readiness can succeed. */
  initialize?(): Promise<void>;
  put(
    asset: MapAsset,
    body: Buffer,
    options?: AssetStorageWriteOptions,
  ): Promise<AssetStorageRef>;
  putStream?(
    asset: MapAsset,
    body: NodeJS.ReadableStream,
    sizeBytes?: number,
    options?: AssetStorageWriteOptions,
  ): Promise<AssetStorageRef>;
  read(asset: MapAsset): Promise<Buffer | undefined>;
  stream?(asset: MapAsset): Promise<NodeJS.ReadableStream | undefined>;
  /** Optional, chunked equivalent of read(), including the same missing-object
   * and read-error behavior. A selective stream() alone does not imply this. */
  readChunks?(asset: MapAsset): Promise<NodeJS.ReadableStream | undefined>;
  delete(asset: MapAsset): Promise<boolean>;
  healthCheck?(): Promise<{ ok: boolean; reason?: string }>;
}

export interface AssetStorageWriteOptions {
  /** Stable identity for one prepared per-object storage operation. */
  operationId?: string;
}

export interface AssetStorageOptions {
  uploadDir: string;
}

export function createAssetStorage(options: AssetStorageOptions): AssetStorage {
  const provider = (process.env.OTTE_ASSET_STORAGE ?? "local").toLowerCase();
  return createAssetStorageForProvider(provider, options);
}

export function createAssetStorageForProvider(
  provider: string,
  options: AssetStorageOptions,
): AssetStorage {
  if (provider === "s3" || provider === "minio") {
    return new S3AssetStorage({
      bucket: requiredEnv("OTTE_S3_BUCKET"),
      endpoint: process.env.OTTE_S3_ENDPOINT,
      region: process.env.OTTE_S3_REGION ?? "us-east-1",
      accessKeyId: process.env.OTTE_S3_ACCESS_KEY_ID,
      secretAccessKey: process.env.OTTE_S3_SECRET_ACCESS_KEY,
      forcePathStyle: booleanEnv(
        "OTTE_S3_FORCE_PATH_STYLE",
        Boolean(process.env.OTTE_S3_ENDPOINT),
      ),
    });
  }
  if (provider !== "local")
    throw new Error(`Unsupported OTTE_ASSET_STORAGE provider: ${provider}`);
  return new LocalAssetStorage(options.uploadDir);
}

function localAssetKey(asset: MapAsset): string {
  return asset.storage?.provider === "local" ? asset.storage.key : assetStorageKey(asset);
}

export class LocalAssetStorage implements AssetStorage {
  readonly readChunks?: AssetStorage["readChunks"];
  readonly provider = "local" as const;

  constructor(private readonly uploadDir: string) {
    // Subclasses can override read() to supply their own fallback.
    if (new.target === LocalAssetStorage) this.readChunks = this.openOriginal;
  }

  async put(
    asset: MapAsset,
    body: Buffer,
    _options?: AssetStorageWriteOptions,
  ): Promise<AssetStorageRef> {
    return this.writeAsset(asset, body);
  }

  async putStream(
    asset: MapAsset,
    body: NodeJS.ReadableStream,
    _sizeBytes?: number,
    _options?: AssetStorageWriteOptions,
  ): Promise<AssetStorageRef> {
    // Observe input errors even while opening the destination.
    return pipeline(body, (chunks) => this.writeAsset(asset, chunks));
  }

  private async writeAsset(
    asset: MapAsset,
    body: Buffer | AsyncIterable<Buffer | string>,
  ): Promise<AssetStorageRef> {
    const key = localAssetKey(asset);
    const filePath = this.filePathForKey(key);
    // A sibling of the upload root itself would be outside the allowed tree.
    if (filePath === resolve(this.uploadDir))
      throw new Error("Invalid asset storage path");
    const directory = dirname(filePath);
    await ensureAssetDirectory(directory);
    const current = statSync(filePath, { throwIfNoEntry: false });
    if (current) accessSync(filePath, constants.W_OK);
    const mode =
      current && current.uid === process.geteuid?.()
        ? current.mode & 0o600
        : 0o600;
    const temporaryPath = join(directory, `.asset-${randomUUID()}.tmp`);
    const file = await open(temporaryPath, "wx", mode);
    try {
      try {
        // FileHandle consumes stream chunks incrementally. Keep the prior file
        // intact until all bytes are on disk, including on archive restores.
        await file.writeFile(body);
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temporaryPath, filePath);
    } catch (error) {
      await rm(temporaryPath, { force: true });
      throw error;
    }
    await syncAssetDirectory(directory);
    return { provider: "local", key };
  }

  async read(asset: MapAsset): Promise<Buffer | undefined> {
    const filePath = this.filePathForKey(localAssetKey(asset));
    if (!existsSync(filePath)) return undefined;
    return readFileSync(filePath);
  }

  async stream(asset: MapAsset): Promise<NodeJS.ReadableStream | undefined> {
    const filePath = this.filePathForKey(localAssetKey(asset));
    return existsSync(filePath) ? createReadStream(filePath) : undefined;
  }

  private async openOriginal(asset: MapAsset): Promise<NodeJS.ReadableStream | undefined> {
    const filePath = this.filePathForKey(localAssetKey(asset));
    let file: FileHandle;
    try {
      file = await open(filePath, "r");
    } catch (error) {
      // Match read() when a parent path is inaccessible or no longer a directory.
      if ((error as NodeJS.ErrnoException).code === "ENOENT" || !existsSync(filePath)) return undefined;
      throw error;
    }
    try {
      return file.createReadStream();
    } catch (error) {
      await file.close();
      throw error;
    }
  }

  async delete(asset: MapAsset): Promise<boolean> {
    const filePath = this.filePathForKey(localAssetKey(asset));
    if (!existsSync(filePath)) return false;
    unlinkSync(filePath);
    return true;
  }

  async healthCheck(): Promise<{ ok: boolean; reason?: string }> {
    try {
      const root = resolve(this.uploadDir);
      await ensureAssetDirectory(root);
      accessSync(root, constants.R_OK | constants.W_OK);
      return { ok: true };
    } catch {
      return { ok: false, reason: "local_asset_storage_unavailable" };
    }
  }

  private filePathForKey(key: string): string {
    const root = resolve(this.uploadDir);
    const filePath = resolve(root, key);
    if (!isWithinPath(root, filePath))
      throw new Error("Invalid asset storage path");
    return filePath;
  }
}

async function ensureAssetDirectory(directory: string): Promise<void> {
  const created = await mkdir(directory, { recursive: true, mode: 0o700 });
  // Each newly created directory also needs its name persisted in its parent.
  while (created && isWithinPath(created, directory)) {
    const parent = dirname(directory);
    if (parent === directory) break;
    directory = parent;
    await syncAssetDirectory(directory);
  }
}

async function syncAssetDirectory(directory: string): Promise<void> {
  let handle: FileHandle | undefined;
  try {
    handle = await open(directory, "r");
    await handle.sync();
  } catch (error) {
    // Windows and some filesystems do not support syncing directories. Never
    // suppress file sync errors or directory I/O and out-of-space errors.
    const code = (error as NodeJS.ErrnoException).code ?? "";
    const unsupported = [
      "EPERM", "EACCES", "EINVAL", "EISDIR", "ENOTSUP", "EOPNOTSUPP", "ENOSYS",
    ];
    if (!unsupported.includes(code)) throw error;
  } finally {
    await handle?.close();
  }
}

export interface S3AssetStorageOptions {
  bucket: string;
  endpoint?: string;
  region: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle: boolean;
}

export class S3AssetStorage implements AssetStorage {
  readonly readChunks?: AssetStorage["readChunks"];
  readonly provider = "s3" as const;
  private readonly client: S3Client;
  private ready?: Promise<void>;

  constructor(private readonly options: S3AssetStorageOptions) {
    if (new.target === S3AssetStorage) this.readChunks = this.openOriginal;
    this.client = new S3Client({
      endpoint: options.endpoint,
      region: options.region,
      forcePathStyle: options.forcePathStyle,
      credentials:
        options.accessKeyId && options.secretAccessKey
          ? {
              accessKeyId: options.accessKeyId,
              secretAccessKey: options.secretAccessKey,
            }
          : undefined,
    });
  }

  async put(
    asset: MapAsset,
    body: Buffer,
    options?: AssetStorageWriteOptions,
  ): Promise<AssetStorageRef> {
    await this.ensureBucket();
    const key = this.configuredStorageKey(asset) ?? assetStorageKey(asset);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.options.bucket,
        Key: key,
        Body: body,
        ContentType: asset.mimeType,
        ...(svgMediaType(asset.mimeType) ? { ContentDisposition: "attachment" } : {}),
        Metadata: {
          assetId: asset.id,
          campaignId: asset.campaignId,
          ...(options?.operationId ? { operationId: options.operationId } : {}),
        },
      }),
    );
    return { provider: "s3", bucket: this.options.bucket, key };
  }

  async putStream(
    asset: MapAsset,
    body: NodeJS.ReadableStream,
    sizeBytes?: number,
    options?: AssetStorageWriteOptions,
  ): Promise<AssetStorageRef> {
    await this.ensureBucket();
    const key = this.configuredStorageKey(asset) ?? assetStorageKey(asset);
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.options.bucket,
        Key: key,
        Body: body as Readable,
        ...(sizeBytes !== undefined ? { ContentLength: sizeBytes } : {}),
        ContentType: asset.mimeType,
        ...(svgMediaType(asset.mimeType) ? { ContentDisposition: "attachment" } : {}),
        Metadata: {
          assetId: asset.id,
          campaignId: asset.campaignId,
          ...(options?.operationId ? { operationId: options.operationId } : {}),
        },
      }),
    );
    return { provider: "s3", bucket: this.options.bucket, key };
  }

  async read(asset: MapAsset): Promise<Buffer | undefined> {
    const key = this.configuredStorageKey(asset);
    if (!key) return undefined;
    await this.ensureBucket();
    try {
      const object = await this.client.send(
        new GetObjectCommand({
          Bucket: this.options.bucket,
          Key: key,
        }),
      );
      if (!object.Body) return undefined;
      return bodyToBuffer(object.Body);
    } catch (error) {
      if (isS3NotFound(error)) return undefined;
      throw error;
    }
  }

  async stream(asset: MapAsset): Promise<NodeJS.ReadableStream | undefined> {
    const key = this.configuredStorageKey(asset);
    if (!key) return undefined;
    await this.ensureBucket();
    try {
      const object = await this.client.send(
        new GetObjectCommand({ Bucket: this.options.bucket, Key: key }),
      );
      if (!object.Body) return undefined;
      return object.Body as NodeJS.ReadableStream;
    } catch (error) {
      if (isS3NotFound(error)) return undefined;
      throw error;
    }
  }

  private async openOriginal(asset: MapAsset): Promise<NodeJS.ReadableStream | undefined> {
    const source = await this.stream(asset);
    if (!source || source instanceof Readable) return source;
    // Byte-array-only SDK bodies can fail after a successful lookup.
    return Readable.from([await bodyToBuffer(source)]);
  }

  async delete(asset: MapAsset): Promise<boolean> {
    const key = this.configuredStorageKey(asset);
    if (!key) return false;
    await this.ensureBucket();
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.options.bucket,
        Key: key,
      }),
    );
    return true;
  }

  async healthCheck(): Promise<{ ok: boolean; reason?: string }> {
    try {
      await this.assertBucketReady();
      return { ok: true };
    } catch (error) {
      if (isS3NotFound(error)) {
        this.ready = undefined;
        try {
          await this.assertBucketReady();
          return { ok: true };
        } catch {
          // Return the same non-secret readiness reason for failed repair attempts.
        }
      }
      return { ok: false, reason: "s3_asset_storage_unavailable" };
    }
  }

  async initialize(): Promise<void> {
    await this.ensureBucket();
  }

  private async assertBucketReady(): Promise<void> {
    await this.initialize();
    await this.client.send(
      new HeadBucketCommand({ Bucket: this.options.bucket }),
    );
  }

  private async ensureBucket(): Promise<void> {
    const attempt = (this.ready ??= this.createBucketIfMissing());
    try {
      await attempt;
    } catch (error) {
      if (this.ready === attempt) this.ready = undefined;
      throw error;
    }
  }

  private configuredStorageKey(asset: MapAsset): string | undefined {
    if (asset.storage?.provider !== "s3") return assetStorageKey(asset);
    if (asset.storage.bucket !== this.options.bucket) return undefined;
    return asset.storage.key;
  }

  private async createBucketIfMissing(): Promise<void> {
    try {
      await this.client.send(
        new HeadBucketCommand({ Bucket: this.options.bucket }),
      );
    } catch (error) {
      if (!isS3NotFound(error)) throw error;
      await this.client.send(
        new CreateBucketCommand({ Bucket: this.options.bucket }),
      );
    }
  }
}

export function assetStorageKey(asset: MapAsset): string {
  return `${assetStorageKeyPart(asset.campaignId)}/${assetStorageKeyPart(asset.id)}${extensionForMimeType(asset.mimeType)}`;
}

function assetStorageKeyPart(value: string): string {
  if (/^[a-z0-9_-]+$/.test(value)) return value;
  const label =
    value
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 32) || "unknown";
  const digest = createHash("sha256")
    .update(value, "utf8")
    .digest("hex")
    .slice(0, 32);
  return `${label}--${digest}`;
}

function extensionForMimeType(mimeType: string): string {
  switch (mimeType) {
    case "image/png":
      return ".png";
    case "image/jpeg":
      return ".jpg";
    case "image/webp":
      return ".webp";
    case "image/gif":
      return ".gif";
    case "image/svg+xml":
      return ".svg";
    case "audio/mpeg":
      return ".mp3";
    case "audio/wav":
    case "audio/wave":
    case "audio/x-wav":
      return ".wav";
    case "audio/ogg":
      return ".ogg";
    case "video/mp4":
      return ".mp4";
    case "video/webm":
    case "audio/webm":
      return ".webm";
    case "audio/aac":
      return ".aac";
    case "audio/flac":
      return ".flac";
    case "audio/mp4":
      return ".m4a";
    default:
      return ".bin";
  }
}

function isWithinPath(parent: string, child: string): boolean {
  const normalizedParent = parent.endsWith(sep) ? parent : `${parent}${sep}`;
  return child === parent || child.startsWith(normalizedParent);
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required when OTTE_ASSET_STORAGE=s3`);
  return value;
}

function booleanEnv(name: string, defaultValue: boolean): boolean {
  const value = process.env[name];
  if (!value) return defaultValue;
  return value.toLowerCase() === "true";
}

async function bodyToBuffer(body: unknown): Promise<Buffer> {
  if (body instanceof Readable) {
    const chunks: Buffer[] = [];
    for await (const chunk of body) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }
  if (isTransformableBody(body))
    return Buffer.from(await body.transformToByteArray());
  throw new Error("Unsupported S3 body stream");
}

function isTransformableBody(
  body: unknown,
): body is { transformToByteArray(): Promise<Uint8Array> } {
  return Boolean(
    body && typeof body === "object" && "transformToByteArray" in body,
  );
}

function isS3NotFound(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.name === "NotFound" ||
    candidate.name === "NoSuchKey" ||
    candidate.name === "NoSuchBucket" ||
    candidate.$metadata?.httpStatusCode === 404
  );
}
