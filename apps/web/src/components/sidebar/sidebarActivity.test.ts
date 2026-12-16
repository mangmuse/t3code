import { presentThreadShell } from "@t3tools/client-runtime/state/models";
import { ProjectId, RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { expect, it } from "vite-plus/test";
import { makeThreadFixture } from "../../test-fixtures";
import { buildSidebarActivity } from "./sidebarActivity";

const date = (day: number, hour: number) => new Date(2026, 11, day, hour);
const now = date(16, 18);
const at = (hour: number) => DateTime.makeUnsafe(date(16, hour));
const source = makeThreadFixture().source;
const env = makeThreadFixture().environmentId;
const running = {
  ...source,
  id: ThreadId.make("running"),
  projectId: ProjectId.make("project-b"),
  latestRunId: RunId.make("run"),
  latestRunRequestedAt: at(8),
  latestRunStartedAt: at(10),
  status: "running" as const,
  updatedAt: at(17),
};

it("orders by user-visible events across projects, ignoring streams, saved order and visits", () => {
  const started = presentThreadShell(env, running);
  const finished = presentThreadShell(env, {
    ...running,
    id: ThreadId.make("done"),
    projectId: ProjectId.make("project-a"),
    status: "completed",
    latestRunCompletedAt: at(12),
    lastVisitedAt: at(16),
  });
  const request = { id: RuntimeRequestId.make("ask"), createdAt: at(14) };
  const input = presentThreadShell(env, {
    ...running,
    id: ThreadId.make("question"),
    pendingRuntimeRequest: { ...request, kind: "user_input" },
  });
  const approval = presentThreadShell(env, {
    ...running,
    id: ThreadId.make("approval"),
    pendingRuntimeRequest: { ...request, kind: "command", createdAt: at(13) },
  });
  const older = makeThreadFixture({
    pinnedAt: date(16, 15).toISOString(),
    latestUserMessageAt: date(15, 23).toISOString(),
    updatedAt: date(16, 17).toISOString(),
  });
  const rows = [older, started, approval, finished, input];
  const view = buildSidebarActivity(rows, "all", now);
  expect(view.threads).toEqual([input, approval, finished, started, older]);
  expect(view.counts).toEqual({ all: 5, input: 2, working: 1, completed: 1, failed: 0 });
  expect(view.details.get(input)?.heading).toBe("today");
  expect(view.details.get(approval)?.heading).toBeUndefined();
  expect(view.details.get(older)?.heading).toBe("yesterday");
  expect(buildSidebarActivity(rows, "input", now).threads).toEqual([input, approval]);
  expect(buildSidebarActivity(rows, "working", now).threads).toEqual([started]);
  expect(buildSidebarActivity(rows, "completed", now).threads).toEqual([finished]);
});

it("keeps terminal failures separate from completions and rolls over at local midnight", () => {
  const failure = presentThreadShell(env, {
    ...running,
    status: "failed",
    latestRunCompletedAt: at(13),
    lastVisitedAt: at(17),
  });
  const interrupted = presentThreadShell(env, {
    ...running,
    id: ThreadId.make("interrupted"),
    status: "interrupted",
    latestRunCompletedAt: at(12),
  });
  const rows = [interrupted, failure];
  const result = buildSidebarActivity(rows, "failed", date(17, 0));
  expect(result.threads).toEqual([failure]);
  expect(result.counts.completed).toBe(0);
  expect(result.details.get(failure)?.heading).toBe("yesterday");
  expect(buildSidebarActivity(rows, "all", date(18, 0)).details.get(failure)?.heading).toBe(
    "earlier",
  );
});
