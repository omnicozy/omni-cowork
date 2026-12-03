import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

describe("slice 1 meeting room onboarding", () => {
  it("starts directly in Meeting Room with Gaia's hardcoded greeting (no user prompt) and enforces Admin vs Member isolation", async () => {
    const t = convexTest(schema, modules);
    const adminId = await t.run(async (ctx) =>
      ctx.db.insert("users", { name: "Founder", email: "founder@omni.test" }),
    );
    const memberId = await t.run(async (ctx) =>
      ctx.db.insert("users", { name: "Staff", email: "staff@omni.test" }),
    );
    const asAdmin = t.withIdentity({ subject: adminId });
    const workspaceId = await asAdmin.mutation(api.workspaces.create, {
      name: "Polaris Demo",
      templateId: "agency",
    });
    await t.run(async (ctx) => {
      await ctx.db.insert("workspaceMembers", {
        workspaceId,
        userId: memberId,
        role: "member",
      });
    });
    const asMember = t.withIdentity({ subject: memberId });

    // Both fresh Admin and fresh Member should auto-start.
    const adminInitial = await asAdmin.query(api.onboarding.getState, { workspaceId });
    expect(adminInitial.isAdmin).toBe(true);
    expect(adminInitial.shouldAutoStart).toBe(true);

    const memberInitial = await asMember.query(api.onboarding.getState, { workspaceId });
    expect(memberInitial.isAdmin).toBe(false);
    expect(memberInitial.shouldAutoStart).toBe(true);

    // Admin starts -> Meeting Room has 1 agent greeting and 0 user messages.
    const { roomId } = await asAdmin.mutation(api.onboarding.startInMeetingRoom, { workspaceId });
    const messages = await t.run(async (ctx) =>
      ctx.db
        .query("roomMessages")
        .withIndex("by_room", (q) => q.eq("roomId", roomId))
        .collect(),
    );
    expect(messages).toHaveLength(1);
    expect(messages[0].sender.type).toBe("agent");
    expect(messages[0].content).toContain("Do you have a company website or brochure I can read?");

    // Admin draft patch + pushStarterAgent works even on 3-agent Free template company.
    await t.mutation(internal.onboarding.applyAgentDraftPatch, {
      workspaceId,
      userId: adminId,
      mode: "company_admin",
      patch: {
        companyGoal: "Faster client proposal turnaround",
        toneAndRules: "Warm, clear, never quote pricing without approval",
        recommendedAgentName: "Proposal Desk",
        recommendedAgentRole: "Drafts client proposals and answers training inquiries",
      },
    });
    await asAdmin.mutation(api.onboarding.pushCompanyRules, { workspaceId });
    const starter = await asAdmin.mutation(api.onboarding.pushStarterAgent, { workspaceId });
    expect(starter.name).toBe("Proposal Desk");

    // Non-admin draft patch ignores company fields and cannot call pushCompanyRules.
    await t.mutation(internal.onboarding.applyAgentDraftPatch, {
      workspaceId,
      userId: memberId,
      mode: "member_personal",
      patch: {
        companyGoal: "Hijack company goal",
        personalRole: "Account Coordinator",
        personalStyle: "Short bullets in English",
      },
    });
    const memberAfter = await asMember.query(api.onboarding.getState, { workspaceId });
    expect(memberAfter.draft.companyGoal).toBeUndefined();
    expect(memberAfter.draft.personalRole).toBe("Account Coordinator");
    await expect(
      asMember.mutation(api.onboarding.pushCompanyRules, { workspaceId }),
    ).rejects.toThrow();

    await asMember.mutation(api.onboarding.pushPersonalPreferences, { workspaceId });
    await asMember.mutation(api.onboarding.setStatus, { workspaceId, status: "completed" });
    const memberDone = await asMember.query(api.onboarding.getState, { workspaceId });
    expect(memberDone.status).toBe("completed");
    expect(memberDone.shouldAutoStart).toBe(false);

    // Guided App Tour navigation transitions from Meeting Room to Company Brain and Agents Roster.
    await t.mutation(internal.onboarding.navigateForTour, {
      workspaceId,
      userId: adminId,
      page: "company_brain",
      startTour: true,
      tourIntro: "Welcome to Company Brain! Ready for the next stop?",
    });
    const tourStarted = await asAdmin.query(api.onboarding.getState, { workspaceId });
    expect(tourStarted.status).toBe("completed");
    expect(tourStarted.tourActive).toBe(true);
    expect(tourStarted.tourRoute).toBe("/knowledge");
    expect(tourStarted.tourNavSeq).toBeTypeOf("number");

    const assistantMsgs = await t.run(async (ctx) =>
      ctx.db
        .query("assistantMessages")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", workspaceId).eq("userId", adminId),
        )
        .collect(),
    );
    expect(assistantMsgs.some((m) => m.content.includes("Welcome to Company Brain!"))).toBe(true);

    await t.mutation(internal.onboarding.navigateForTour, {
      workspaceId,
      userId: adminId,
      page: "agents_roster",
      finishTour: true,
    });
    const tourFinished = await asAdmin.query(api.onboarding.getState, { workspaceId });
    expect(tourFinished.tourActive).toBe(false);
    expect(tourFinished.tourRoute).toBe("");
  });
});
