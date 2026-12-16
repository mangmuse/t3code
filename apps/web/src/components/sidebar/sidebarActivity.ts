import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  resolveThreadWorkingStartedAt,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { asksParent, resolveListedAncestorThreadRef } from "@t3tools/client-runtime/state/threads";
import { sortNewestFirst } from "@t3tools/client-runtime/state/thread-inbox";
import {
  resolveThreadActivityTimestamp,
  toSortableTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import * as DateTime from "effect/DateTime";

export const activityFilters = ["all", "input", "working", "completed", "failed"] as const;
export type ActivityFilter = (typeof activityFilters)[number];
export type ActivityDay = "today" | "yesterday" | "earlier";

function activityStatus(thread: EnvironmentThreadShell): Exclude<ActivityFilter, "all"> | null {
  switch (resolveThreadListStatus(thread)) {
    case "approval":
    case "action":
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

function requestAt(thread: EnvironmentThreadShell) {
  const request = thread.source.pendingRuntimeRequest;
  return Math.max(
    toSortableTimestamp(thread.pendingUserInputAt ?? undefined) ?? 0,
    thread.hasPendingApprovals && request ? DateTime.toEpochMillis(request.createdAt) : 0,
  );
}

function runAt(thread: EnvironmentThreadShell) {
  // Old servers omit completion times. Their shells substitute updatedAt, which also
  // advances on a rename or a streaming tick.
  const run = thread.latestRun;
  const runOrMessage = resolveThreadActivityTimestamp({
    latestUserMessageAt: thread.latestUserMessageAt,
    latestRun:
      run && thread.source.latestRunCompletedAt === undefined ? { ...run, completedAt: null } : run,
    updatedAt: thread.createdAt,
  });
  return Math.max(
    toSortableTimestamp(thread.createdAt) ?? 0,
    toSortableTimestamp(runOrMessage ?? undefined) ?? 0,
    toSortableTimestamp(resolveThreadWorkingStartedAt(thread) ?? undefined) ?? 0,
  );
}

type ActivityEvent = {
  thread: EnvironmentThreadShell;
  guestAt: number;
  requestAt: number;
  remoteAt: number;
};

export type SidebarActivityEvents = ReadonlyMap<string, ActivityEvent>;

// The server sends a guest count and sometimes only a flag for a linked thread.
// Record a change we actually saw, never the time we first loaded the list.
export function observeSidebarActivity(
  threads: readonly EnvironmentThreadShell[],
  previous: SidebarActivityEvents | undefined,
  now: number,
): SidebarActivityEvents {
  const events = new Map<string, ActivityEvent>();
  for (const thread of threads) {
    const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
    const last = previous?.get(key);
    const guestCount = thread.pendingGuestMessageCount ?? 0;
    events.set(key, {
      thread,
      guestAt:
        last && guestCount > (last.thread.pendingGuestMessageCount ?? 0)
          ? now
          : (last?.guestAt ?? 0),
      requestAt: 0,
      remoteAt: 0,
    });
  }

  // Reuse the route's ancestor lookup, indexed once for all children. A delegated
  // task's completion still matters after the parent stops showing it as running.
  for (const child of threads) {
    if (child.archivedAt !== null) continue;
    const request = asksParent(child.source) ? requestAt(child) : 0;
    if (!request && !child.delegatedFrom) continue;
    const ref = scopeThreadRef(child.environmentId, child.id);
    const ancestor = resolveListedAncestorThreadRef(
      ref,
      (target) => events.get(scopedThreadKey(target))?.thread,
    );
    const parent = events.get(scopedThreadKey(ancestor));
    if (!parent || parent.thread === child) continue;
    if (parent.thread.pendingSubagentRequest != null)
      parent.requestAt = Math.max(parent.requestAt, request);
    if (child.delegatedFrom) parent.remoteAt = Math.max(parent.remoteAt, runAt(child));
  }

  for (const [key, event] of events) {
    const last = previous?.get(key);
    if (!last) continue;
    const { thread } = event;
    if (!event.requestAt && thread.pendingSubagentRequest != null) {
      event.requestAt =
        thread.pendingSubagentRequest !== last.thread.pendingSubagentRequest ? now : last.requestAt;
    }
    if (!event.remoteAt && thread.remoteWorking) {
      event.remoteAt = last.thread.remoteWorking ? last.remoteAt : now;
    }
  }
  return events;
}

export function buildSidebarActivity(
  candidates: readonly EnvironmentThreadShell[],
  filter: ActivityFilter,
  now: Date,
  events?: SidebarActivityEvents,
) {
  const counts: Record<ActivityFilter, number> = {
    all: candidates.length,
    input: 0,
    working: 0,
    completed: 0,
    failed: 0,
  };
  const timestamps = new Map<EnvironmentThreadShell, number>();
  for (const thread of candidates) {
    const status = activityStatus(thread);
    if (status) counts[status]++;
    if (filter === "all" || filter === status) {
      const event = events?.get(scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)));
      timestamps.set(
        thread,
        Math.max(
          runAt(thread),
          requestAt(thread),
          event?.guestAt ?? 0,
          event?.requestAt ?? 0,
          event?.remoteAt ?? 0,
        ),
      );
    }
  }
  const threads = sortNewestFirst(timestamps.keys(), timestamps);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  const details = new Map<
    EnvironmentThreadShell,
    { timestamp: string; heading: ActivityDay | undefined }
  >();
  let previous: ActivityDay | undefined;
  for (const thread of threads) {
    const at = timestamps.get(thread)!;
    const day = at >= today ? "today" : at >= yesterday ? "yesterday" : "earlier";
    details.set(thread, {
      timestamp: new Date(at).toISOString(),
      heading: previous === day ? undefined : day,
    });
    previous = day;
  }
  return { threads, counts, details };
}
