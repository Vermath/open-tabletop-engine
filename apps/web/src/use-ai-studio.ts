import { aiMemoryFactStatus, type AiMemoryFact, type Proposal } from "@open-tabletop/core";
import { useRef, useState, type RefObject } from "react";
import type { AiSignIn } from "./ai-sign-in.js";
import { ApiError, apiPost, type EncounterPlanInfo, type Snapshot } from "./api.js";
import { browserUuid } from "./browser-uuid.js";
import { t } from "./i18n.js";
import type { WorkspaceBoundRequest } from "./workspace-bound-action.js";

export type AiStudioTask = "encounter" | "map" | "token" | "sound" | "recap" | "memory";
export type AiStudioStepState = "waiting" | "active" | "done" | "failed" | "stopped";
export type AiEncounterDifficulty = "easy" | "standard" | "hard" | "deadly";

export interface AiStudioStep {
  id: string;
  label: string;
  state: AiStudioStepState;
  detail?: string;
}

export interface AiStudioEncounter {
  name: string;
  summary: string;
  sceneId: string;
  sceneName: string;
  monsters: Array<{ name: string; count: number }>;
  objectives: string[];
  trial?: EncounterTrial;
  /** The server changed how many monsters there are after trying the fight. */
  adjusted?: boolean;
  difficulty?: string;
}

/** One thing the GM asked for: what is happening now, and what came out of it. */
export interface AiStudioRun {
  id: string;
  task: AiStudioTask;
  /** Retrying uses the original sound source even if the draft has changed. */
  soundRenderer?: AiStudioDraft["soundRenderer"];
  title: string;
  startedAt: number;
  finishedAt?: number;
  autoApprove: boolean;
  status: "running" | "waiting" | "done" | "failed" | "stopped";
  unconfirmed?: boolean;
  steps: AiStudioStep[];
  error?: string;
  /** Oldest first. Later drafts build on earlier ones, so they are undone in reverse. */
  proposalIds: string[];
  memoryIds: string[];
  encounter?: AiStudioEncounter;
}

export interface AiEncounterRequest {
  prompt: string;
  difficulty: AiEncounterDifficulty;
  partyActorIds: string[];
  withMap: boolean;
  /** Paint one portrait for each kind of monster. */
  withArt: boolean;
}

interface Submission {
  key: string;
  payload: Record<string, unknown>;
}
type StudioRequest = WorkspaceBoundRequest & { autoApprove: boolean; submissions: Map<string, Submission> };

interface JobTools {
  request: StudioRequest;
  isCurrent(): boolean;
  step(id: string, state: AiStudioStepState, detail?: string): void;
  update(patch: Partial<Pick<AiStudioRun, "encounter" | "title" | "error">>): void;
  addResults(results: { proposalId?: string; memoryId?: string }): void;
}

interface Job {
  /** Retry only the original work, with at most the approval granted when it began. */
  autoApprove?: boolean;
  submissions?: Map<string, Submission>;
  task: AiStudioTask;
  soundRenderer?: AiStudioDraft["soundRenderer"];
  title: string;
  steps: Array<Pick<AiStudioStep, "id" | "label">>;
  /** Resolves to the sentence announced when the job is finished. A retry runs it again, so it skips what it already has. */
  work(tools: JobTools): Promise<string>;
}

/** What happened when the server played a drafted fight against the party, many times over. */
export interface EncounterTrial {
  fights: number;
  winRate: number;
  someoneFellRate: number;
  averageRounds: number;
  withoutAttacks: number;
}

interface EncounterDraft {
  proposal: Proposal;
  scene: { id: string; name: string };
  encounter: { name: string; summary: string };
  design: {
    mapPrompt: string; objectives: string[]; monsters: Array<{ id: string; count: number }>;
    /** How the fight went when the server played it against the party, and what the monsters were before that changed them. */
    rehearsal?: { simulation: EncounterTrial }; monstersBefore?: Array<{ id: string; count: number }>;
  };
  plan?: EncounterPlanInfo;
  memory?: AiMemoryFact;
}

interface ArtResult { proposalId?: string; proposalStatus?: Proposal["status"]; sceneId?: string }

export interface AiStudioDraft {
  task: AiStudioTask;
  recapTarget?: { id: string; title: string };
  encounter: string;
  difficulty: AiEncounterDifficulty;
  withParty: boolean;
  withMap: boolean;
  withArt: boolean;
  map: string;
  token: string;
  sound: string;
  soundName: string;
  soundKind: "sfx" | "ambient";
  soundSeconds: string;
  soundRenderer: "synth" | "codex-sound";
  memory: string;
}

const emptyDraft: AiStudioDraft = { task: "encounter", encounter: "", difficulty: "standard", withParty: true, withMap: true, withArt: true, map: "", token: "", sound: "", soundName: "", soundKind: "sfx", soundSeconds: "3", soundRenderer: "synth", memory: "" };
const runsKept = 8;
/** Drops the oldest results, but never a job that is still going or waiting for a sign-in. */
const recentRuns = (runs: AiStudioRun[]) => runs.filter((run, index) => index < runsKept || run.status === "running" || run.status === "waiting");

/** Keeps what was already made and paid for, so trying again after a failed refresh only refreshes. */
function once<T>(make: (request: StudioRequest) => Promise<T>) {
  let made: { result: T } | undefined;
  return async (request: StudioRequest) => (made ??= { result: await make(request) }).result;
}
const mapArt = { size: "1536x1024", quality: "low", outputFormat: "png" };
const tokenArt = { size: "1024x1024", quality: "low", outputFormat: "png" };

export interface AiStudioContext {
  autoApprove: boolean;
  snapshotRef: RefObject<Snapshot>;
  aiSignIn: Pick<AiSignIn, "handle">;
  begin(): WorkspaceBoundRequest;
  finish(request: WorkspaceBoundRequest): void;
  isCurrent(request: WorkspaceBoundRequest): boolean;
  /** Loads the campaign again without moving the table to another scene. */
  reload(campaignId: string): Promise<unknown>;
  approveAndApply(proposal: Proposal): Promise<unknown>;
  announce(message: string): void;
  setQuietStatus(message: string): void;
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

/** Runs AI Studio jobs. They carry on while the GM works elsewhere, and end with the campaign or seat they started in. */
export function useAiStudio(context: AiStudioContext) {
  const [runs, setRuns] = useState<AiStudioRun[]>([]);
  const [draft, setDraft] = useState(emptyDraft);
  const soundProgress = useRef<HTMLSpanElement>(null);
  const latest = useRef(context);
  latest.current = context;
  const locks = useRef(new Set<AiStudioTask>());
  const controllers = useRef(new Map<string, AbortController>());
  const jobs = useRef(new Map<string, Job>());
  const history = useRef<AiStudioRun[]>([]);

  // Steps can settle in parallel before the next render. Keep the retry registry
  // aligned with the published history without side effects in a React updater.
  function publish(update: (current: AiStudioRun[]) => AiStudioRun[]) {
    const next = update(history.current);
    history.current = next;
    for (const id of jobs.current.keys()) {
      if (!next.some(run => run.id === id && run.status !== "done")) jobs.current.delete(id);
    }
    setRuns(next);
  }

  const change = (id: string, patch: (run: AiStudioRun) => AiStudioRun) => publish((current) => current.map((run) => run.id === id ? patch(run) : run));
  const settle = (id: string, status: AiStudioRun["status"], error?: string) => change(id, (run) => ({
    ...run, status, error, unconfirmed: status === "failed" && Boolean(jobs.current.get(id)?.submissions?.size), finishedAt: Date.now(),
    steps: run.steps.map((step) => step.state === "active" ? { ...step, state: status === "failed" ? "failed" : status === "done" ? "done" : "stopped" } : step),
  }));

  async function start(job: Job, id: string = browserUuid()): Promise<void> {
    // Held until the work ends, so a second click can't pay for the same thing twice.
    if (locks.current.has(job.task)) return;
    locks.current.add(job.task);
    const { begin, finish, isCurrent } = latest.current;
    job.autoApprove ??= latest.current.autoApprove;
    const autoApprove = job.autoApprove && latest.current.autoApprove;
    const request = begin();
    jobs.current.set(id, job);
    controllers.current.set(id, request.controller);
    publish((current) => {
      const before = current.find((run) => run.id === id);
      const run: AiStudioRun = {
        proposalIds: [], memoryIds: [], title: job.title, ...before, id, task: job.task, autoApprove, status: "running", startedAt: Date.now(), finishedAt: undefined, error: undefined,
        soundRenderer: job.soundRenderer,
        steps: job.steps.map((step) => before?.steps.find((item) => item.id === step.id && item.state === "done") ?? { ...step, state: "waiting" }),
      };
      return recentRuns([run, ...current.filter((item) => item.id !== id)]);
    });
    const tools: JobTools = {
      request: { ...request, autoApprove, submissions: job.submissions ??= new Map() },
      isCurrent: () => isCurrent(request),
      step: (stepId, state, detail) => change(id, (run) => ({ ...run, steps: run.steps.map((step) => step.id === stepId ? { ...step, state, detail } : step) })),
      update: (patch) => change(id, (run) => ({ ...run, ...patch })),
      addResults: ({ proposalId, memoryId }) => change(id, (run) => ({
        ...run,
        proposalIds: proposalId && !run.proposalIds.includes(proposalId) ? [...run.proposalIds, proposalId] : run.proposalIds,
        memoryIds: memoryId && !run.memoryIds.includes(memoryId) ? [...run.memoryIds, memoryId] : run.memoryIds,
      })),
    };
    try {
      const done = await job.work(tools);
      if (!isCurrent(request)) return;
      settle(id, "done");
      // Only one sound can be in progress. Its visible status already announces
      // completion. Keep the toast for anyone who left the card to work elsewhere.
      const progress = job.task === "sound" ? soundProgress.current : null;
      const box = progress?.getBoundingClientRect();
      const inline = box && progress?.contains(progress.ownerDocument.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      if (inline) latest.current.setQuietStatus(done);
      else latest.current.announce(done);
    } catch (error) {
      if (!isCurrent(request)) return;
      if (latest.current.aiSignIn.handle(error, () => retry(id))) {
        settle(id, "waiting");
        latest.current.announce(t("Sign in to OpenAI to continue"));
      } else {
        settle(id, "failed", messageOf(error));
        latest.current.announce(job.submissions?.size ? t("Completion uncertain") : t("{0} didn't finish", job.title));
      }
    } finally {
      finish(request);
      if (controllers.current.get(id) === request.controller) {
        controllers.current.delete(id);
        locks.current.delete(job.task);
      }
    }
  }

  function stop(id: string) {
    const controller = controllers.current.get(id);
    if (!controller) return;
    controller.abort();
    settle(id, "stopped");
  }

  function retry(id: string) {
    const job = jobs.current.get(id);
    if (job) void start(job, id);
  }

  function dismiss(id: string) {
    publish((current) => current.filter((run) => run.id !== id || run.status === "running"));
  }

  /** The workspace already aborted the requests. Their results belong to another campaign or seat. */
  function reset() {
    locks.current.clear();
    controllers.current.clear();
    publish(() => []);
    setDraft(emptyDraft);
  }

  async function post<T>(request: StudioRequest, action: string, body: Record<string, unknown>): Promise<T> {
    // Portraits in a batch run concurrently. Each target owns its own receipt,
    // independent of subsequent revision, language or approval changes.
    const step = JSON.stringify([action, body.proposalId, body.tokenId, body.threatId]);
    const previous = request.submissions.get(step);
    const submission = previous ?? {
      key: `ai-${action}:${browserUuid()}`,
      payload: structuredClone({
        ...body,
        approvalMode: body.approvalMode ?? (request.autoApprove && latest.current.autoApprove ? "auto" : "manual"),
        expectedUpdatedAt: latest.current.snapshotRef.current.campaigns.find(campaign => campaign.id === request.campaignId)?.updatedAt ?? request.campaignUpdatedAt,
      }),
    };
    request.submissions.set(step, submission);
    let checking = Boolean(previous);
    try {
      const result = await apiPost<T>(`/api/v1/campaigns/${request.campaignId}/ai/${action}`, submission.payload, {
        signal: request.controller.signal, idempotencyKey: submission.key, generation: true, replayOnly: checking,
        onAccepted: () => { checking = true; },
      });
      request.submissions.delete(step);
      return result;
    } catch (error) {
      const code = error instanceof ApiError ? (error.body as { error?: unknown } | undefined)?.error : undefined;
      const uncertain = request.controller.signal.aborted || error instanceof TypeError || error instanceof SyntaxError ||
        (error instanceof ApiError && ((checking && !error.replayed) || error.status === 408 ||
          (error.status >= 500 && !["ai_provider_failed", "ai_provider_error", "tool_failed"].includes(String(code)))));
      if (!uncertain) {
        request.submissions.delete(step);
        throw error;
      }
      if (code === "generation_unconfirmed") throw error;
      throw new Error(t("Completion is uncertain. Try again to check this request without starting another generation."));
    }
  }

  function draftEncounter(input: AiEncounterRequest) {
    let drafted: EncounterDraft | undefined;
    let painted = !input.withMap;
    let needsAssembly = input.withMap || input.withArt;
    const portraits = new Map<string, string>();
    const separateArt = new Set<string>();
    return start({
      task: "encounter",
      title: t("Encounter"),
      steps: [
        { id: "design", label: input.partyActorIds.length ? t("Designing the encounter and testing it against the party") : t("Designing the encounter and choosing monsters") },
        ...(input.withMap ? [{ id: "map", label: t("Painting the map and finding safe ground") }] : []),
        ...(input.withArt ? [{ id: "art", label: t("Painting the monsters") }] : []),
      ],
      async work({ request, isCurrent, step, update, addResults }) {
        const { autoApprove } = request;
        if (!drafted) {
          step("design", "active");
          drafted = await post<EncounterDraft>(request, "encounter-design", {
            prompt: input.prompt, difficulty: input.difficulty, partyActorIds: input.partyActorIds,
            // Everything is applied together at the end, so one undo takes it all back.
            approvalMode: autoApprove && !input.withMap && !input.withArt ? "auto" : "manual",
          });
          const creatures = drafted.design.monsters.reduce((total, monster) => total + monster.count, 0);
          step("design", "done", creatures === 1 ? t("1 enemy placed") : creatures ? t("{0} enemies placed", creatures) : t("No enemies to place"));
          if (input.withArt) for (const { id } of drafted.design.monsters) portraits.set(id, drafted.plan?.threats.find((threat) => threat.id === id)?.name ?? id);
          update({
            title: drafted.encounter.name,
            encounter: {
              name: drafted.encounter.name, summary: drafted.encounter.summary, sceneId: drafted.scene.id, sceneName: drafted.scene.name,
              monsters: (drafted.plan?.threats ?? []).map(({ name, count }) => ({ name, count })), objectives: drafted.design.objectives, difficulty: drafted.plan?.difficulty,
              trial: drafted.design.rehearsal?.simulation, adjusted: Boolean(drafted.design.monstersBefore),
            },
          });
          addResults({ proposalId: drafted.proposal.id, memoryId: drafted.memory?.id });
        }
        const { proposal, scene, design } = drafted;
        const status = (id = proposal.id) => latest.current.snapshotRef.current.proposals.find((item) => item.id === id)?.status;
        const saveArt = (art: ArtResult) => {
          // If another GM already approved the draft, its art arrives as
          // separate proposals. Remember only the results of this job.
          if (art.proposalId && art.proposalId !== proposal.id) separateArt.add(art.proposalId);
          addResults(art);
        };
        const failures: unknown[] = [];
        if (input.withArt && !portraits.size) step("art", "done");
        if (!painted || portraits.size) {
          await latest.current.reload(request.campaignId);
          if (!isCurrent()) return "";
          // Until the draft is applied, art joins it. Afterwards it goes straight to the table.
          const approvalMode = status() === "applied" ? undefined : "manual";
          const paintMap = async () => {
            step("map", "active");
            saveArt(await post<ArtResult>(request, "generate-map-asset", { ...mapArt, approvalMode, prompt: design.mapPrompt, name: t("{0} map", scene.name).slice(0, 160), proposalId: proposal.id }));
            painted = true;
            step("map", "done");
          };
          const kinds = design.monsters.length;
          const progress = () => step("art", portraits.size ? "active" : "done", kinds > 1 ? t("{0} of {1}", kinds - portraits.size, kinds) : undefined);
          const paintMonster = async (threatId: string, name: string) => {
            saveArt(await post<ArtResult>(request, "generate-token-asset", { ...tokenArt, approvalMode, name: t("{0} token", name).slice(0, 160), proposalId: proposal.id, threatId }));
            portraits.delete(threatId);
            progress();
          };
          if (input.withArt) progress();
          const failed = (id: string) => (error: unknown) => { failures.push(error); step(id, "failed"); };
          await Promise.all([
            ...(painted ? [] : [paintMap().catch(failed("map"))]),
            ...[...portraits].map(([threatId, name]) => paintMonster(threatId, name).catch(failed("art"))),
          ]);
          if (portraits.size) step("art", "failed");
        }
        // Refresh and finish even on a retry where all the artwork is already paid for.
        await latest.current.reload(request.campaignId);
        if (needsAssembly && autoApprove && latest.current.autoApprove && isCurrent()) {
          // The encounter is usable even without some of its art. Its plot hook
          // can only become canon once the encounter is actually on the table.
          await applyDraft(proposal.id);
          const mayFinish = () => isCurrent() && latest.current.autoApprove && status() === "applied";
          for (const id of separateArt) {
            if (!mayFinish()) break;
            await applyDraft(id);
          }
          if (mayFinish()) await keepMemory(request, drafted.memory);
          needsAssembly = false;
          if (isCurrent()) await latest.current.reload(request.campaignId);
        }
        // Trying again paints only what is missing.
        if (failures.length) throw failures[0];
        if ([proposal.id, ...separateArt].some((id) => status(id) === "pending" || status(id) === "approved")) {
          return t("{0} is ready to review", drafted.encounter.name);
        }
        if (status() === "applied") return t("{0} is ready on its own scene", drafted.encounter.name);
        return status() === "reverted" ? t("Undone") : t("Discarded");
      },
    });
  }

  async function applyDraft(proposalId: string) {
    const proposal = latest.current.snapshotRef.current.proposals.find((item) => item.id === proposalId);
    if (proposal?.status === "pending" || proposal?.status === "approved") await latest.current.approveAndApply(proposal).catch(() => undefined);
  }

  /** Only the plot hook created with this encounter is eligible. A failure leaves it in Memory. */
  async function keepMemory(request: WorkspaceBoundRequest, memory: EncounterDraft["memory"]) {
    if (!memory || aiMemoryFactStatus(memory) !== "candidate") return;
    const current = latest.current.snapshotRef.current.memory.find((fact) => fact.id === memory.id);
    if (current && aiMemoryFactStatus(current) !== "candidate") return;
    await apiPost(`/api/v1/ai/memory/${memory.id}/approve`, { expectedUpdatedAt: memory.updatedAt }, {
      signal: request.controller.signal, idempotencyKey: `ai-memory-approve:${memory.id}`,
    }).catch(() => undefined);
  }

  const finished = (result: ArtResult | undefined, applied: string, waiting: string) => result?.proposalStatus === "applied" ? applied : waiting;

  function generateSound(input: { prompt: string; name?: string; kind: AiStudioDraft["soundKind"]; renderer: AiStudioDraft["soundRenderer"]; durationSeconds: number }) {
    const make = once((request) => post<ArtResult>(request, "generate-audio-asset", { ...input }));
    return start({
      task: "sound",
      soundRenderer: input.renderer,
      title: input.name || t("Sound for the table"),
      steps: [{ id: "sound", label: t("Making the sound") }],
      async work({ request, step, addResults }) {
        step("sound", "active");
        const result = await make(request);
        addResults(result);
        await latest.current.reload(request.campaignId);
        return finished(result, t("Saved to your library"), t("The sound is ready to review"));
      },
    });
  }

  function paintMap(input: { prompt: string; scene: { id: string; name: string } }) {
    const { prompt, scene } = input;
    const paint = once((request) => post<ArtResult>(request, "generate-map-asset", { ...mapArt, prompt: prompt || `A top-down battle map for the scene "${scene.name}" with clear tactical lanes and cover.`, name: t("{0} map", scene.name).slice(0, 160), sceneId: scene.id }));
    return start({
      task: "map",
      title: t("Map for {0}", scene.name),
      steps: [{ id: "paint", label: t("Painting the map") }],
      async work({ request, step, addResults }) {
        step("paint", "active");
        const map = await paint(request);
        addResults(map);
        await latest.current.reload(request.campaignId);
        return finished(map, t("The new map is on {0}", scene.name), t("The map for {0} is ready to review", scene.name));
      },
    });
  }

  function paintTokens(input: { prompt: string; sceneName?: string; tokens: Array<{ id: string; name: string; disposition?: string; notes?: string }> }) {
    const remaining = new Map(input.tokens.map((token) => [token.id, token]));
    let last: ArtResult | undefined;
    return start({
      task: "token",
      title: input.tokens.length === 1 ? t("Token art for {0}", input.tokens[0]!.name) : t("Token art for {0} tokens", input.tokens.length),
      steps: [{ id: "paint", label: t("Painting token art") }],
      async work({ request, step, addResults }) {
        const total = input.tokens.length;
        const progress = () => step("paint", "active", total > 1 ? t("{0} of {1}", total - remaining.size, total) : undefined);
        progress();
        const failures: unknown[] = [];
        await Promise.all([...remaining.values()].map(async (token) => {
          const details = [`Create distinct token art for ${token.name} with a clean silhouette, readable equipment and no text.`, ...(input.sceneName ? [`Scene: ${input.sceneName}.`] : []), ...(token.disposition ? [`Disposition: ${token.disposition}.`] : []), ...(token.notes ? [`Token notes: ${token.notes.slice(0, 240)}`] : [])];
          try {
            last = await post<ArtResult>(request, "generate-token-asset", { ...tokenArt, prompt: [...details, input.prompt].filter(Boolean).join("\n"), name: t("{0} token", token.name).slice(0, 160), tokenId: token.id });
            remaining.delete(token.id);
            addResults(last);
            progress();
          } catch (error) { failures.push(error); }
        }));
        await latest.current.reload(request.campaignId);
        // One failure must not hide the art that did arrive. Trying again paints only what is missing.
        if (failures.length) throw failures[0];
        return finished(last, t("The new token art is on the table"), t("Token art is ready to review"));
      },
    });
  }

  function recapSession(sessionId?: string) {
    const write = once((request) => post<{ proposal: Proposal; memories?: Array<{ id: string }> }>(request, "session-recap", sessionId ? { sessionId } : {}));
    return start({
      task: "recap",
      title: t("Session recap"),
      steps: [{ id: "write", label: t("Reading the session and writing the recap") }],
      async work({ request, step, addResults }) {
        step("write", "active");
        const recap = await write(request);
        addResults({ proposalId: recap.proposal.id });
        for (const memory of recap.memories ?? []) addResults({ memoryId: memory.id });
        await latest.current.reload(request.campaignId);
        return finished({ proposalStatus: recap.proposal.status }, t("The recap is in the journal"), t("The recap is ready to review"));
      },
    });
  }

  function extractMemory(sourceText: string) {
    const read = once((request) => post<{ memory: AiMemoryFact }>(request, "memory/extract", { sourceText: sourceText.trim() || undefined }));
    return start({
      task: "memory",
      title: t("Campaign memory"),
      steps: [{ id: "read", label: t("Finding what is worth remembering") }],
      async work({ request, step, addResults }) {
        step("read", "active");
        const { memory } = await read(request);
        addResults({ memoryId: memory.id });
        await latest.current.reload(request.campaignId);
        return aiMemoryFactStatus(memory) === "approved" ? t("Saved to campaign memory") : t("A new memory is ready to review");
      },
    });
  }

  const editDraft = (patch: Partial<AiStudioDraft>) => setDraft((current) => ({ ...current, ...patch }));

  return { runs, soundProgress, draft, editDraft, stop, retry, dismiss, reset, draftEncounter, paintMap, paintTokens, generateSound, recapSession, extractMemory };
}

export type AiStudio = ReturnType<typeof useAiStudio>;
