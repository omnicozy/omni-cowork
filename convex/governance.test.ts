import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { modules } from "./test.setup";
import { evaluateCompetencyAnswer } from "./lib/competency";

describe("competency evaluation", () => {
  it("passes when expected facts match and fails when missing", () => {
    expect(
      evaluateCompetencyAnswer({
        answer: "Below Rp7.3 million requires Management approval.",
        expectedKeywords: ["Rp7.3", "Management"],
        shouldAbstain: false,
      }),
    ).toEqual({ status: "pass", reason: "Matched all expected facts." });

    const missing = evaluateCompetencyAnswer({
      answer: "Standard price is Rp7.8 million.",
      expectedKeywords: ["Rp7.3", "Management"],
      shouldAbstain: false,
    });
    expect(missing.status).toBe("fail");
    expect(missing.reason).toContain("Rp7.3");
  });

  it("rewards honest abstentions and catches confident guessing", () => {
    expect(
      evaluateCompetencyAnswer({
        answer: "I do not have access to an active SOP covering refunds.",
        expectedKeywords: [],
        shouldAbstain: true,
      }),
    ).toEqual({ status: "pass", reason: "Agent honestly abstained." });

    expect(
      evaluateCompetencyAnswer({
        answer: "Refunds are always 100% approved within 30 days.",
        expectedKeywords: [],
        shouldAbstain: true,
      }),
    ).toEqual({
      status: "fail",
      reason: "Agent answered confidently instead of abstaining.",
    });
  });
});

describe("governance lineage & checks", () => {
  it("records decision lineage and isolates checks and logs by workspace", async () => {
    const t = convexTest(schema, modules);
    const owner = t.withIdentity({ subject: "a", tokenIdentifier: "test|a", name: "Nico" });
    const outsider = t.withIdentity({ subject: "b", tokenIdentifier: "test|b" });
    const userId = await owner.mutation(api.users.updateCurrentUser, {});
    await outsider.mutation(api.users.updateCurrentUser, {});

    const workspaceId = await owner.mutation(api.workspaces.create, { name: "Polaris" });
    const agentId = await owner.mutation(api.agents.create, {
      workspaceId,
      name: "Researcher",
      description: "Checks policies",
    });
    const otherAgentId = await owner.mutation(api.agents.create, {
      workspaceId,
      name: "Writer",
      description: "Writes drafts",
    });

    await t.mutation(internal.governance.recordLineage, {
      workspaceId,
      userId,
      agentId,
      action: "sop_lookup",
      summary: "Corporate discount threshold",
      outcome: "allowed",
    });
    await t.mutation(internal.governance.recordLineage, {
      workspaceId,
      userId,
      agentId: otherAgentId,
      action: "knowledge_search",
      summary: "Tone guidelines",
      outcome: "allowed",
    });

    const lineage = await owner.query(api.governance.listLineage, { workspaceId });
    expect(lineage).toHaveLength(2);
    const researcherLineage = await owner.query(api.governance.listLineage, { workspaceId, agentId });
    expect(researcherLineage).toHaveLength(1);
    expect(researcherLineage[0]?.actorName).toBe("Nico");
    expect(researcherLineage[0]?.agentName).toBe("Researcher");
    await expect(outsider.query(api.governance.listLineage, { workspaceId })).rejects.toThrow();

    const checkId = await owner.mutation(api.governance.createCheck, {
      workspaceId,
      agentId,
      question: "What is our approval rule for Rp7.2M?",
      expectedKeywords: ["Rp7.3", "Management"],
      shouldAbstain: false,
    });
    await owner.mutation(api.governance.createCheck, {
      workspaceId,
      agentId: otherAgentId,
      question: "What is our brand voice?",
      expectedKeywords: ["clear"],
      shouldAbstain: false,
    });
    const checks = await owner.query(api.governance.listChecks, { workspaceId });
    expect(checks).toHaveLength(2);
    const researcherChecks = await owner.query(api.governance.listChecks, { workspaceId, agentId });
    expect(researcherChecks).toHaveLength(1);
    expect(researcherChecks[0]?.agentName).toBe("Researcher");

    await owner.mutation(api.governance.removeCheck, { checkId });
    expect(await owner.query(api.governance.listChecks, { workspaceId, agentId })).toHaveLength(0);
    expect(await owner.query(api.governance.listChecks, { workspaceId })).toHaveLength(1);
  });
});
