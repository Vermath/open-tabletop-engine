import { expectTypeOf, it } from "vitest";
import type { OpenTabletopClient } from "./index.js";

it("rejects unsupported write fields even when commands come from spreads", () => {
  type Client = OpenTabletopClient;
  type Revision = { expectedUpdatedAt: string };
  type Prepared = Revision & { preparedPreviewKey: string };
  type Patch = Parameters<Client["updateScene"]>[1];
  type Create = Parameters<Client["createScene"]>[1];
  type Plugin = Parameters<Client["runPluginChatCommand"]>[2];
  expectTypeOf<Revision & { shadows: boolean }>().not.toMatchTypeOf<Parameters<Client["createLight"]>[1]>();
  expectTypeOf<Revision & { shadows: boolean }>().not.toMatchTypeOf<Parameters<Client["updateLight"]>[2]>();
  expectTypeOf<{ command: string; actorId: string }>().not.toMatchTypeOf<Plugin>();
  expectTypeOf<{ command: string; tokenId: string }>().not.toMatchTypeOf<Plugin>();
  expectTypeOf<{ command: string; sceneId: string }>().not.toMatchTypeOf<Plugin>();
  expectTypeOf<Revision & { mapPins: [] }>().not.toMatchTypeOf<Create>();
  expectTypeOf<Revision & { foregroundTiles: [] }>().not.toMatchTypeOf<Create>();
  expectTypeOf<Revision & { levels: {} }>().not.toMatchTypeOf<Create>();
  expectTypeOf<Revision & { difficultTerrain: [] }>().not.toMatchTypeOf<Patch>();
  expectTypeOf<Revision & { coverOverrides: [] }>().not.toMatchTypeOf<Patch>();
  expectTypeOf<Revision & { templateShape: "line" }>().not.toMatchTypeOf<Parameters<Client["updateSceneAnnotation"]>[2]>();
  type Advance = Parameters<Client["advanceSystemActor"]>[3];
  type Commit = Parameters<Client["commitDnd5eSrdAdvancement"]>[2];
  expectTypeOf<Prepared>().toMatchTypeOf<Commit>();
  expectTypeOf<Prepared & { subclassId: string }>().not.toMatchTypeOf<Advance>();
  expectTypeOf<Prepared & { subclassId: string }>().not.toMatchTypeOf<Commit>();
  expectTypeOf<Prepared & { weaponMasteryChoices: string[] }>().not.toMatchTypeOf<Advance>();
  expectTypeOf<Prepared & { weaponMasteryChoices: string[] }>().not.toMatchTypeOf<Commit>();
});

it("exposes the real result envelopes and requires a receipt before pruning", () => {
  type Response<K extends keyof OpenTabletopClient> =
    OpenTabletopClient[K] extends (...args: never[]) => Promise<infer T> ? T : never;
  type Snapshot = Response<"aiEvaluations">;
  expectTypeOf<Snapshot["evaluations"]>().toBeArray();
  expectTypeOf<Snapshot["evaluationCount"]>().toBeNumber();
  type Design = Response<"aiEncounterDesign">;
  expectTypeOf<Design["proposal"]["id"]>().toBeString();
  expectTypeOf<Design["proposal"]["status"]>().toBeString();
  expectTypeOf<Design["encounter"]["id"]>().toBeString();
  type Preview = Response<"previewAiPrivacy">;
  type Prune = Parameters<OpenTabletopClient["pruneAiPrivacy"]>[1];
  type Confirmation = { dryRun: false; confirmation: "CLEAR_AI_OPERATIONAL_HISTORY" };
  expectTypeOf<Preview["targetSetHash"]>().toBeString();
  expectTypeOf<Confirmation>().not.toMatchTypeOf<Prune>();
  expectTypeOf<Confirmation & { expectedTargetSetHash: string }>().toMatchTypeOf<Prune>();
  expectTypeOf<{ dryRun: true }>().toMatchTypeOf<Prune>();
});
