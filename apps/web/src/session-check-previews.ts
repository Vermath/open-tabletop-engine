import type { Scene } from "@open-tabletop/core";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiGet, getSessionTransportEpoch } from "./api.js";
import { validatePlayerPreview, type PlayerPreviewContext, type PlayerPreviewResponse, type PlayerPreviewSnapshot } from "./player-preview.js";
import { checkSeat, type CheckSeat, type SeatResult } from "./session-check.js";
import type { SessionCheckContext } from "./session-check-navigation.js";

interface SeatReport {
  result?: SeatResult;
  error?: string;
}

type CheckBoard = PlayerPreviewSnapshot & { playerId: string; scene: Scene };

/** A live heartbeat changes the roster badges without invalidating every preview. */
export function checkRevision(context: SessionCheckContext, scene: Scene, seats: CheckSeat[]) {
  const { source } = context;
  return JSON.stringify([
    getSessionTransportEpoch(), context.viewerId, scene.campaignId, scene.id, scene.updatedAt,
    seats.map(({ member }) => [member.id, member.userId, member.role, member.updatedAt, member.permissions]),
    source.scenes.filter((row) => row.active || row.levels).map((row) => [row.id, row.updatedAt]),
    source.tokens.filter((token) => scene.levels || token.sceneId === scene.id).map((token) => [token.id, token.updatedAt]),
    source.actors.map((actor) => [actor.id, actor.ownerUserId, actor.updatedAt]),
    source.assets.map((asset) => [asset.id, asset.updatedAt]),
  ]);
}

export function validatedBoard(context: PlayerPreviewContext, data: PlayerPreviewResponse): CheckBoard {
  validatePlayerPreview(context, data, "activation");
  const board = data.snapshot;
  const scene = board.scenes[0];
  if (board.scenes.length !== 1 || !scene?.active || scene.campaignId !== context.campaignId
    || board.vision?.userId !== context.userId || board.vision.sceneId !== scene.id
    || board.tokens.some((item) => item.sceneId !== scene.id || item.hidden || item.layer === "gm")
    || board.actors.some((item) => item.campaignId !== context.campaignId)
    || board.assets.some((item) => item.campaignId !== context.campaignId)
    || board.chat.length || board.handouts.length || board.combats.length) {
    throw new Error("The returned board does not match this seat.");
  }
  return { ...board, scene, playerId: context.userId };
}

async function requestBoard(context: PlayerPreviewContext, signal: AbortSignal): Promise<CheckBoard> {
  const path = "/api/v1/scenes/" + encodeURIComponent(context.sceneId) + "/player-preview?userId=" +
    encodeURIComponent(context.userId) + "&projection=activation";
  if (getSessionTransportEpoch() !== context.sessionEpoch) throw new Error("Session changed.");
  const response = await apiGet<PlayerPreviewResponse>(path, { signal });
  if (signal.aborted || getSessionTransportEpoch() !== context.sessionEpoch) throw new Error("Session changed.");
  return validatedBoard(context, response);
}

/** Limit concurrent server work and never render a partial response for another seat. */
export async function runSeatChecks(
  seats: CheckSeat[], signal: AbortSignal, check: (seat: CheckSeat) => Promise<void>,
) {
  let index = 0;
  async function worker() {
    while (!signal.aborted && index < seats.length) {
      await check(seats[index++]!);
    }
  }
  await Promise.all([worker(), worker()]);
}

/** The parent keys this hook's component by checkRevision. Keep only the selected
 * seat's map in memory and retain inexpensive counts and findings for the others. */
export function useSessionChecks(scene: Scene, seats: CheckSeat[], viewerId: string, preferredUserId: string) {
  const [userId, setUserId] = useState(() => seats.find((row) => row.member.userId === preferredUserId)?.member.userId
    ?? seats[0]?.member.userId ?? "");
  const [reports, setReports] = useState<Map<string, SeatReport>>(new Map());
  const [board, setBoard] = useState<CheckBoard>();
  const selected = useRef(userId);
  const [review] = useState(() => ({
    seats, scene, campaignId: scene.campaignId, sceneId: scene.id, viewerId, sessionEpoch: getSessionTransportEpoch(),
  }));

  async function check(seat: CheckSeat, signal: AbortSignal) {
    const id = seat.member.userId;
    let report: SeatReport;
    try {
      const next = await requestBoard({ ...review, userId: id }, signal);
      if (signal.aborted) return;
      report = { result: checkSeat(seat, review.scene, next) };
      if (selected.current === id) setBoard(next);
    } catch (failure) {
      if (signal.aborted) return;
      report = {
        error: failure instanceof ApiError && failure.status === 404
          ? "This seat can’t open the scene. Check membership or linked floor access."
          : "Preview unavailable. Check your connection and access, then run the checks again.",
      };
    }
    setReports((current) => new Map(current).set(id, report));
  }

  useEffect(() => {
    const controller = new AbortController();
    // Coalesce a burst of scene edits before asking for fresh boards.
    const timer = window.setTimeout(() => {
      void runSeatChecks(review.seats, controller.signal, (seat) => check(seat, controller.signal));
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [review]);

  const report = reports.get(userId);
  useEffect(() => {
    if (!report?.result || board?.playerId === userId) return;
    const seat = review.seats.find((row) => row.member.userId === userId);
    if (!seat) return;
    const controller = new AbortController();
    void check(seat, controller.signal);
    return () => controller.abort();
  }, [review, userId, report, board?.playerId]);

  function select(id: string) {
    if (id === selected.current) return;
    selected.current = id;
    setUserId(id);
    setBoard(undefined);
  }

  return { userId, select, reports, report, board: board?.playerId === userId ? board : undefined };
}
