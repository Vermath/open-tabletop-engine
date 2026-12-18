export const tunnelFrameSchemaVersion = 1;

const reservedWebSocketCloseCodes = new Set([1004, 1005, 1006, 1015]);

export type TunnelHeaders = Record<string, string>;

/** Identifies a malformed message whose socket alone can be closed with code 1002. */
export class InvalidWebSocketMessageError extends Error {
  readonly socketId: string;

  constructor(socketId: string, cause: unknown) {
    super(cause instanceof Error ? cause.message : "Invalid WebSocket message frame", { cause });
    this.name = "InvalidWebSocketMessageError";
    this.socketId = socketId;
  }
}

export type TunnelFrame =
  | {
      type: "host.hello";
      protocolVersion: typeof tunnelFrameSchemaVersion;
      tableSlug: string;
      hostToken: string;
    }
  | {
      type: "http.request";
      requestId: string;
      method: string;
      path: string;
      headers: TunnelHeaders;
    }
  | { type: "http.body"; requestId: string; bodyBase64: string }
  | { type: "http.end"; requestId: string }
  | {
      type: "http.response";
      requestId: string;
      status: number;
      headers: TunnelHeaders;
    }
  | { type: "http.error"; requestId: string; status: number; code: string; message: string }
  | { type: "ws.open"; socketId: string; path: string; headers: TunnelHeaders }
  /** Only text frames set text to true. Legacy frames without a marker are binary. */
  | { type: "ws.message"; socketId: string; bodyBase64: string; text?: boolean }
  | { type: "ws.close"; socketId: string; code?: number; reason?: string }
  | { type: "control.ping"; sentAt: string };

const supportedFrameTypes = new Set<TunnelFrame["type"]>([
  "host.hello",
  "http.request",
  "http.body",
  "http.end",
  "http.response",
  "http.error",
  "ws.open",
  "ws.message",
  "ws.close",
  "control.ping",
]);

export function parseTunnelFrame(value: unknown): TunnelFrame {
  const record = requireRecord(value, "Tunnel frame must be an object");
  const type = stringField(record, "type");
  if (!supportedFrameTypes.has(type as TunnelFrame["type"]))
    throw new Error(`Unsupported tunnel frame type: ${type}`);
  switch (type) {
    case "host.hello":
      return {
        type,
        protocolVersion:
          numberField(record, "protocolVersion") === tunnelFrameSchemaVersion
            ? tunnelFrameSchemaVersion
            : fail("Unsupported tunnel protocol version"),
        tableSlug: stringField(record, "tableSlug"),
        hostToken: stringField(record, "hostToken"),
      };
    case "http.request":
      return {
        type,
        requestId: stringField(record, "requestId"),
        method: httpMethod(record),
        path: safePath(record),
        headers: headersField(record, "headers"),
      };
    case "http.body":
      return {
        type,
        requestId: stringField(record, "requestId"),
        bodyBase64: base64Field(record, "bodyBase64"),
      };
    case "http.end":
      return { type, requestId: stringField(record, "requestId") };
    case "http.response":
      return {
        type,
        requestId: stringField(record, "requestId"),
        status: statusField(record),
        headers: headersField(record, "headers"),
      };
    case "http.error":
      return {
        type,
        requestId: stringField(record, "requestId"),
        status: errorStatusField(record),
        code: stringField(record, "code"),
        message: stringField(record, "message"),
      };
    case "ws.open":
      return {
        type,
        socketId: stringField(record, "socketId"),
        path: safePath(record),
        headers: headersField(record, "headers"),
      };
    case "ws.message": {
      const socketId = stringField(record, "socketId");
      try {
        if ("text" in record && typeof record.text !== "boolean")
          throw new Error("text must be a boolean");
        return {
          type,
          socketId,
          bodyBase64: record.bodyBase64 === "" ? "" : base64Field(record, "bodyBase64"),
          ...(typeof record.text === "boolean" && { text: record.text }),
        };
      } catch (error) {
        throw new InvalidWebSocketMessageError(socketId, error);
      }
    }
    case "ws.close":
      return {
        type,
        socketId: stringField(record, "socketId"),
        code: optionalCode(record),
        reason: optionalCloseReason(record),
      };
    case "control.ping":
      return { type, sentAt: stringField(record, "sentAt") };
    default:
      return fail(`Unsupported tunnel frame type: ${type}`);
  }
}

export function serializeTunnelFrame(frame: TunnelFrame): string {
  return JSON.stringify(parseTunnelFrame(frame));
}

export function parseTunnelFrameText(text: string): TunnelFrame {
  try {
    return parseTunnelFrame(JSON.parse(text) as unknown);
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error("Invalid tunnel frame JSON");
  }
}

function requireRecord(
  value: unknown,
  message: string,
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(message);
  return value as Record<string, unknown>;
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.length === 0)
    throw new Error(`${key} must be a non-empty string`);
  return value;
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error(`${key} must be a string`);
  return value;
}

function numberField(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error(`${key} must be a finite number`);
  return value;
}

function headersField(
  record: Record<string, unknown>,
  key: string,
): TunnelHeaders {
  const headers = requireRecord(record[key], `${key} must be an object`);
  const clean: TunnelHeaders = {};
  for (const [headerKey, headerValue] of Object.entries(headers)) {
    if (typeof headerValue !== "string")
      throw new Error(`${key}.${headerKey} must be a string`);
    clean[headerKey.toLowerCase()] = headerValue;
  }
  return clean;
}

function safePath(record: Record<string, unknown>): string {
  return validateTunnelPath(stringField(record, "path"));
}

/** Paths that load the shared web application, relative to a table's mount. */
export function isTableDocumentPath(path: string): boolean {
  return /^\/(?:index\.html|join|reset-password)?(?:\?|$)/.test(path);
}

export function validateTunnelPath(path: unknown): string {
  if (typeof path !== "string" || path.length === 0)
    throw new Error("path must be a non-empty string");
  if (!path.startsWith("/")) throw new Error("path must start with /");
  if (/[\\\u0000-\u001f\u007f]/.test(path))
    throw new Error("path must not contain backslashes or control characters");
  const base = new URL("https://open-tabletop-tunnel.invalid/");
  if (path.startsWith("//") || new URL(path, base).origin !== base.origin)
    throw new Error("path must be relative to the shared table origin");
  return path;
}

function httpMethod(record: Record<string, unknown>): string {
  const method = stringField(record, "method").toUpperCase();
  if (!/^[A-Z]+$/.test(method)) throw new Error("method must be an HTTP token");
  return method;
}

function base64Field(record: Record<string, unknown>, key: string): string {
  const value = stringField(record, key);
  if (
    !/^(?:[a-zA-Z0-9+/]{4})*(?:[a-zA-Z0-9+/]{2}==|[a-zA-Z0-9+/]{3}=)?$/.test(
      value,
    )
  )
    throw new Error(`${key} must be base64 encoded`);
  return value;
}

function statusField(record: Record<string, unknown>): number {
  const status = numberField(record, "status");
  if (!Number.isInteger(status) || status < 100 || status > 599)
    throw new Error("status must be an HTTP status code");
  return status;
}

function errorStatusField(record: Record<string, unknown>): number {
  const status = statusField(record);
  if (status < 400) throw new Error("status must be an HTTP error status code");
  return status;
}

function optionalCode(record: Record<string, unknown>): number | undefined {
  const value = record.code;
  if (value === undefined) return undefined;
  if (!isSendableWebSocketCloseCode(value))
    throw new Error("code must be a sendable WebSocket close code");
  return value;
}

function optionalCloseReason(record: Record<string, unknown>): string | undefined {
  const reason = optionalString(record, "reason");
  if (reason !== undefined && new TextEncoder().encode(reason).byteLength > 123)
    throw new Error("reason must not exceed 123 UTF-8 bytes");
  return reason;
}

export function isSendableWebSocketCloseCode(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    ((value >= 1000 &&
      value <= 1014 &&
      !reservedWebSocketCloseCodes.has(value)) ||
      (value >= 3000 && value <= 4999))
  );
}

export function normalizeWebSocketCloseCode(
  value: unknown,
  fallback = 1011,
): number {
  if (!isSendableWebSocketCloseCode(fallback))
    throw new Error("fallback must be a sendable WebSocket close code");
  return isSendableWebSocketCloseCode(value) ? value : fallback;
}

function fail(message: string): never {
  throw new Error(message);
}
