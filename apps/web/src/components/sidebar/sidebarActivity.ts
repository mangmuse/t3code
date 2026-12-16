import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  resolveThreadActivityTimestamp,
  toSortableTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import * as DateTime from "effect/DateTime";

export const activityFilters = ["all", "input", "working", "completed", "failed"] as const;
export type ActivityFilter = (typeof activityFilters)[number];
export type ActivityDay = "today" | "yesterday" | "earlier";
type Thread = EnvironmentThreadShell;

function activityStatus(thread: Thread): Exclude<ActivityFilter, "all"> | null {
  switch (resolveThreadListStatus(thread)) {
    case "approval":
    case "input":
    case "request":
      return "input";
    case "preparing":
    case "working":
    case "waiting":
      return "working";
    case "failed":
    case "limited":
      return "failed";
    case "ready":
      if (thread.latestRun?.status === "failed") return "failed";
      return thread.latestRun?.status === "completed" ? "completed" : null;
    default:
      return null;
  }
}

function activityAt(thread: Thread, observedReturn?: number) {
  // updatedAt also advances on output chunks and metadata edits. An untouched row
  // belongs at its creation time until there is a message, a run or a request.
  const runOrMessage = resolveThreadActivityTimestamp({
    latestUserMessageAt: thread.latestUserMessageAt,
    latestRun: thread.latestRun,
    updatedAt: thread.createdAt,
  });
  const request = thread.source.pendingRuntimeRequest;
  return Math.max(
    toSortableTimestamp(thread.createdAt) ?? 0,
    toSortableTimestamp(runOrMessage ?? undefined) ?? 0,
    toSortableTimestamp(thread.pendingUserInputAt ?? undefined) ?? 0,
    request && request.kind !== "auth_refresh" ? DateTime.toEpochMillis(request.createdAt) : 0,
    thread.pendingSubagentRequest != null ||
      thread.remoteWorking ||
      (thread.pendingGuestMessageCount ?? 0) > 0
      ? (observedReturn ?? 0)
      : 0,
  );
}

export function buildSidebarActivity(
  candidates: readonly Thread[],
  filter: ActivityFilter,
  now: Date,
  returnedAt?: (thread: Thread) => number | undefined,
) {
  const counts: Record<ActivityFilter, number> = {
    all: candidates.length,
    input: 0,
    working: 0,
    completed: 0,
    failed: 0,
  };
  const entries = [];
  for (const thread of candidates) {
    const status = activityStatus(thread);
    if (status) counts[status]++;
    if (filter === "all" || filter === status) {
      entries.push({ thread, at: activityAt(thread, returnedAt?.(thread)) });
    }
  }
  entries.sort(
    (a, b) =>
      b.at - a.at ||
      a.thread.environmentId.localeCompare(b.thread.environmentId) ||
      a.thread.id.localeCompare(b.thread.id),
  );

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  const details = new Map<Thread, { timestamp: string; heading: ActivityDay | undefined }>();
  let previous: ActivityDay | undefined;
  const threads = entries.map(({ thread, at }) => {
    const day = at >= today ? "today" : at >= yesterday ? "yesterday" : "earlier";
    details.set(thread, {
      timestamp: new Date(at).toISOString(),
      heading: previous === day ? undefined : day,
    });
    previous = day;
    return thread;
  });
  return { threads, counts, details };
}
