import assert from "node:assert/strict";
import test from "node:test";

import {
  AGENT_ROLES,
  handoffPolicies,
  routeAgentTask,
  STATIC_AGENT_ROUTES,
} from "../lib/agency";

test("supervisor has named specialists with distinct jobs and static routing", () => {
  assert.deepEqual(Object.keys(AGENT_ROLES).sort(), [
    "correspondent",
    "logbook",
    "supervisor",
  ]);
  assert.equal(routeAgentTask("journal.update"), "logbook");
  assert.equal(routeAgentTask("journal.query"), "logbook");
  assert.equal(routeAgentTask("content.make_post"), "correspondent");
  assert.equal(routeAgentTask("content.asset_resume"), "correspondent");
  assert.equal(routeAgentTask("content.approve_publish"), "correspondent");
  assert.equal(Object.keys(STATIC_AGENT_ROUTES).length, 5);
  assert.notEqual(AGENT_ROLES.logbook.job, AGENT_ROLES.correspondent.job);
});

test("handoffs carry explicit business-policy references", () => {
  assert.ok(handoffPolicies("journal.update").includes("tenant/workspace-boundary"));
  assert.ok(
    handoffPolicies("content.make_post").includes(
      "publication/exact-artifact-approval",
    ),
  );
});

