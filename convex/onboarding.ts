import { ConvexError, v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { ensureChiefOfStaffForWorkspace } from "./agents";
import { ensureMarketingStrategist } from "./marketing";
import { cleanConfig, DEFAULT_CONFIG } from "./lib/agent_config";
import { requireAdminRole, requireMember } from "./lib/auth";
import { assertWithinLimit } from "./lib/billing";
import { isChiefOfStaff, isSystemAgent } from "./lib/chief_of_staff";
import {
  buildAdminGreeting,
  buildMemberGreeting,
  TOUR_PAGE_ROUTES,
  type TourPageKey,
} from "./lib/onboarding_script";
import { cleanText } from "./lib/validation";
import { loadWorkspaceSettings } from "./lib/workspace_settings";

const STARTER_AGENT_COLORS = ["vermilion", "teal", "indigo", "amber", "rose", "olive"];

function isAdminRole(role: string): boolean {
  return role === "owner" || role === "admin";
}

async function loadProgressRow(
  ctx: Pick<QueryCtx, "db">,
  workspaceId: Id<"workspaces">,
  userId: Id<"users">,
) {
  return await ctx.db
    .query("onboardingProgress")
    .withIndex("by_workspace_and_user", (q) =>
      q.eq("workspaceId", workspaceId).eq("userId", userId),
    )
    .unique();
}

async function upsertProgress(
  ctx: MutationCtx,
  workspaceId: Id<"workspaces">,
  userId: Id<"users">,
  patch: Record<string, unknown>,
) {
  const existing = await loadProgressRow(ctx, workspaceId, userId);
  const now = new Date().toISOString();
  if (existing) {
    await ctx.db.patch("onboardingProgress", existing._id, {
      ...patch,
      updatedAt: now,
    });
    return existing._id;
  }
  return await ctx.db.insert("onboardingProgress", {
    workspaceId,
    userId,
    completedSteps: [],
    skippedSteps: [],
    ...patch,
    updatedAt: now,
  });
}

/**
 * Returns the caller's role-aware onboarding state and surfaced draft.
 */
export const getState = query({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user, membership } = await requireMember(ctx, args.workspaceId);
    const isAdmin = isAdminRole(membership.role);
    const mode: "company_admin" | "member_personal" = isAdmin
      ? "company_admin"
      : "member_personal";

    const [progress, docs, personalMemories] = await Promise.all([
      loadProgressRow(ctx, args.workspaceId, user._id),
      ctx.db
        .query("knowledgeDocs")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .take(5),
      ctx.db
        .query("userMemories")
        .withIndex("by_workspace_and_user", (q) =>
          q.eq("workspaceId", args.workspaceId).eq("userId", user._id),
        )
        .take(5),
    ]);

    const status = (progress?.guidedStatus as string | undefined) ?? "not_started";
    const draft = (progress?.guidedDraft as Record<string, unknown> | undefined) ?? {};
    const activePersonalMemories = personalMemories.filter((m) => !m.supersededAt);
    const shouldAutoStart =
      status === "not_started" &&
      (isAdmin ? docs.length === 0 : activePersonalMemories.length === 0);

    return {
      isAdmin,
      role: membership.role,
      status,
      mode: (progress?.guidedMode as "company_admin" | "member_personal" | undefined) ?? mode,
      draft,
      shouldAutoStart,
      tourActive: Boolean(draft.tourActive),
      tourRoute: typeof draft.tourRoute === "string" ? draft.tourRoute : undefined,
      tourNavSeq: typeof draft.tourNavSeq === "number" ? draft.tourNavSeq : undefined,
    };
  },
});

/**
 * Starts onboarding directly in the Meeting Room and inserts Gaia's hardcoded opening
 * greeting into the chat (no fake user prompt). Safe for both Admins and Members.
 */
export const startInMeetingRoom = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user, membership } = await requireMember(ctx, args.workspaceId);
    const workspace = await ctx.db.get("workspaces", args.workspaceId);
    const companyName = workspace?.name ?? "your company";
    const isAdmin = isAdminRole(membership.role);
    const mode: "company_admin" | "member_personal" = isAdmin
      ? "company_admin"
      : "member_personal";

    const cosAgentId = await ensureChiefOfStaffForWorkspace(ctx, args.workspaceId, user._id);
    await ensureMarketingStrategist(ctx, args.workspaceId);
    const cosAgent = await ctx.db.get("agents", cosAgentId);

    const rooms = await ctx.db
      .query("rooms")
      .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    let meetingRoom = rooms.find((r) => r.roomKind === "meeting");
    const nowIso = new Date().toISOString();

    if (!meetingRoom) {
      const roomId = await ctx.db.insert("rooms", {
        workspaceId: args.workspaceId,
        roomKind: "meeting",
        name: "Meeting Room",
        ownerType: "internal",
        facilitatorMode: false,
        participantAgentIds: [cosAgentId],
        participantUserIds: [user._id],
        createdBy: user._id,
        lastMessageAt: nowIso,
      });
      const boardId = await ctx.db.insert("projectCanvasItems", {
        roomId,
        workspaceId: args.workspaceId,
        kind: "board",
        title: "Interactive Screen",
        content: "",
        updatedAt: nowIso,
        updatedBy: "user",
      });
      await ctx.db.patch("rooms", roomId, { lastActiveCanvasItemId: boardId });
      meetingRoom = (await ctx.db.get("rooms", roomId))!;
    } else {
      const currentUsers = meetingRoom.participantUserIds ?? [];
      if (!currentUsers.includes(user._id)) {
        await ctx.db.patch("rooms", meetingRoom._id, {
          participantUserIds: [...currentUsers, user._id],
        });
      }
      if (!meetingRoom.participantAgentIds.includes(cosAgentId)) {
        await ctx.db.patch("rooms", meetingRoom._id, {
          participantAgentIds: [...meetingRoom.participantAgentIds, cosAgentId],
        });
      }
    }

    const existingMessages = await ctx.db
      .query("roomMessages")
      .withIndex("by_room", (q) => q.eq("roomId", meetingRoom._id))
      .take(1);

    if (existingMessages.length === 0) {
      const greeting = isAdmin
        ? buildAdminGreeting(companyName, cosAgent?.name)
        : buildMemberGreeting(companyName, cosAgent?.name);
      const activeThreads = await ctx.db
        .query("projectThreads")
        .withIndex("by_room_and_last_message", (q) => q.eq("roomId", meetingRoom._id))
        .order("desc")
        .take(20);
      const existingNewChat = activeThreads.find(
        (t) => t.status === "active" && t.title === "New chat",
      );
      const onboardingThreadId =
        existingNewChat?._id ??
        (await ctx.db.insert("projectThreads", {
          roomId: meetingRoom._id,
          workspaceId: args.workspaceId,
          title: "New chat",
          titleSource: "default",
          status: "active",
          pinned: false,
          createdBy: user._id,
          lastMessageAt: nowIso,
        }));
      await ctx.db.insert("roomMessages", {
        roomId: meetingRoom._id,
        threadId: onboardingThreadId,
        sender: { type: "agent", agentId: cosAgentId },
        content: greeting,
        mentionedAgentIds: [],
        status: "done",
        depth: 0,
      });
      await ctx.db.patch("rooms", meetingRoom._id, { lastMessageAt: nowIso });
    }

    await upsertProgress(ctx, args.workspaceId, user._id, {
      guidedStatus: "in_progress",
      guidedMode: mode,
    });

    return { roomId: meetingRoom._id, mode };
  },
});

/** Internal mutation called by Gaia's `update_onboarding_draft` tool. Enforces Admin-only company fields. */
export const applyAgentDraftPatch = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    mode: v.union(v.literal("company_admin"), v.literal("member_personal")),
    patch: v.record(v.string(), v.string()),
  },
  handler: async (ctx, args) => {
    const isAdmin = args.mode === "company_admin";
    const existing = await loadProgressRow(ctx, args.workspaceId, args.userId);
    const prev = (existing?.guidedDraft as Record<string, unknown> | undefined) ?? {};
    const next: Record<string, unknown> = { ...prev };

    const setField = (key: string, max: number, adminOnly: boolean) => {
      if (adminOnly && !isAdmin) return;
      const val = args.patch[key];
      if (typeof val === "string" && val.trim()) {
        next[key] = val.trim().slice(0, max);
      }
    };

    setField("personalRole", 200, false);
    setField("personalStyle", 500, false);
    setField("websiteUrl", 300, true);
    setField("companySummary", 3000, true);
    setField("companyGoal", 600, true);
    setField("toneAndRules", 1500, true);
    setField("recommendedAgentName", 60, true);
    setField("recommendedAgentRole", 300, true);
    setField("recommendedAgentInstructions", 4000, true);

    await upsertProgress(ctx, args.workspaceId, args.userId, {
      guidedStatus: existing?.guidedStatus ?? "in_progress",
      guidedMode: args.mode,
      guidedDraft: next,
    });
  },
});

/** Marks Company Knowledge as pushed in the onboarding draft (called after `knowledge.addDoc`). */
export const markKnowledgePushed = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireAdminRole(ctx, args.workspaceId);
    const existing = await loadProgressRow(ctx, args.workspaceId, user._id);
    const prev = (existing?.guidedDraft as Record<string, unknown> | undefined) ?? {};
    await upsertProgress(ctx, args.workspaceId, user._id, {
      guidedDraft: { ...prev, pushedCompanyKnowledge: true },
    });
  },
});

/** Admin-only: pushes surfaced Company Goal & Tone/Rules to Playbooks & Rules (`companyRules`). */
export const pushCompanyRules = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireAdminRole(ctx, args.workspaceId);
    const existing = await loadProgressRow(ctx, args.workspaceId, user._id);
    const draft = (existing?.guidedDraft as Record<string, unknown> | undefined) ?? {};
    const goal = typeof draft.companyGoal === "string" ? draft.companyGoal.trim() : "";
    const rulesText = typeof draft.toneAndRules === "string" ? draft.toneAndRules.trim() : "";
    if (!goal && !rulesText) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Tell Gaia your goal or brand voice & rules first.",
      });
    }

    const existingRules = await ctx.db
      .query("companyRules")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(50);

    let created = 0;
    if (goal && existingRules.length + created < 50) {
      await ctx.db.insert("companyRules", {
        workspaceId: args.workspaceId,
        title: "Primary Company Goal",
        text: cleanText(goal, "Company goal", { min: 1, max: 600 }),
        enabled: true,
      });
      created += 1;
    }
    if (rulesText && existingRules.length + created < 50) {
      await ctx.db.insert("companyRules", {
        workspaceId: args.workspaceId,
        title: "Brand Voice & Guardrails",
        text: cleanText(rulesText, "Brand voice & guardrails", { min: 1, max: 1500 }),
        enabled: true,
      });
      created += 1;
    }

    await upsertProgress(ctx, args.workspaceId, user._id, {
      guidedDraft: { ...draft, pushedCompanyRules: true },
    });
    return { created };
  },
});

/**
 * Admin-only: creates the proposed Starter AI Coworker with a 1-agent onboarding allowance
 * so companies seeded with a 3-agent starter template on Free plan can still deploy it.
 */
export const pushStarterAgent = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireAdminRole(ctx, args.workspaceId);
    const existing = await loadProgressRow(ctx, args.workspaceId, user._id);
    const draft = (existing?.guidedDraft as Record<string, unknown> | undefined) ?? {};
    const nameRaw =
      typeof draft.recommendedAgentName === "string" ? draft.recommendedAgentName.trim() : "";
    const roleRaw =
      typeof draft.recommendedAgentRole === "string" ? draft.recommendedAgentRole.trim() : "";
    if (!nameRaw && !roleRaw) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Tell Gaia which weekly task you want to hand off first.",
      });
    }

    const name = cleanText(nameRaw || "Starter Assistant", "Agent name", { min: 1, max: 60 });
    const description = cleanText(
      roleRaw || "Handles your prioritized weekly workflow using Company Brain and Rules.",
      "Agent role",
      { min: 1, max: 300 },
    );

    const existingAgents = await ctx.db
      .query("agents")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .take(200);
    const customCount = existingAgents.filter(
      (a) => !isSystemAgent(a) && a.scope !== "project",
    ).length;

    if (Boolean(draft.pushedStarterAgent) || customCount > 3) {
      await assertWithinLimit(ctx, args.workspaceId, "agents", customCount);
    }

    const settings = await loadWorkspaceSettings(ctx, args.workspaceId);
    const customInstructions =
      typeof draft.recommendedAgentInstructions === "string"
        ? draft.recommendedAgentInstructions.trim()
        : "";
    const config = cleanConfig({
      ...DEFAULT_CONFIG,
      useWorkspaceDefaults: true,
      model: settings.defaultModel,
      maxRunsPerDay: settings.defaultMaxRunsPerDay,
      maxStepsPerRun: settings.defaultMaxStepsPerRun,
      description,
      instructions:
        customInstructions ||
        `You are ${name}. ${description}\n\nAlways follow Company Brain knowledge and Playbooks & Rules.`,
      starterPrompts: [],
      tags: ["onboarding"],
    });
    const color =
      STARTER_AGENT_COLORS[customCount % STARTER_AGENT_COLORS.length] ?? "indigo";
    const agentId = await ctx.db.insert("agents", {
      workspaceId: args.workspaceId,
      name,
      color,
      scope: "workspace",
      ...config,
    });

    await upsertProgress(ctx, args.workspaceId, user._id, {
      guidedDraft: { ...draft, pushedStarterAgent: true },
    });
    return { agentId, name };
  },
});

/** Saves the caller's surfaced Personal Preferences into their scoped `userMemories`. */
export const pushPersonalPreferences = mutation({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    const existing = await loadProgressRow(ctx, args.workspaceId, user._id);
    const draft = (existing?.guidedDraft as Record<string, unknown> | undefined) ?? {};
    const role = typeof draft.personalRole === "string" ? draft.personalRole.trim() : "";
    const style = typeof draft.personalStyle === "string" ? draft.personalStyle.trim() : "";
    if (!role && !style) {
      throw new ConvexError({
        code: "BAD_REQUEST",
        message: "Share your role or communication preference with Gaia first.",
      });
    }

    const now = new Date().toISOString();
    if (role) {
      await ctx.db.insert("userMemories", {
        workspaceId: args.workspaceId,
        userId: user._id,
        text: cleanText(`My role: ${role}`, "Personal role", { min: 1, max: 240 }),
        kind: "preference",
        updatedAt: now,
      });
    }
    if (style) {
      await ctx.db.insert("userMemories", {
        workspaceId: args.workspaceId,
        userId: user._id,
        text: cleanText(`How I prefer AI updates: ${style}`, "Personal preference", {
          min: 1,
          max: 600,
        }),
        kind: "preference",
        updatedAt: now,
      });
    }

    await upsertProgress(ctx, args.workspaceId, user._id, {
      guidedDraft: { ...draft, pushedPersonal: true },
    });
  },
});

/** Marks onboarding completed or dismissed. */
export const setStatus = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    status: v.union(v.literal("completed"), v.literal("dismissed")),
  },
  handler: async (ctx, args) => {
    const { user } = await requireMember(ctx, args.workspaceId);
    await upsertProgress(ctx, args.workspaceId, user._id, {
      guidedStatus: args.status,
    });
  },
});

/**
 * Internal mutation called by Chief of Staff (`navigate_workspace`) to jump the user
 * across main workspace pages and continue the guided tour in the right-hand side panel.
 */
export const navigateForTour = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    userId: v.id("users"),
    page: v.string(),
    startTour: v.optional(v.boolean()),
    finishTour: v.optional(v.boolean()),
    tourIntro: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const route =
      args.page in TOUR_PAGE_ROUTES
        ? TOUR_PAGE_ROUTES[args.page as TourPageKey]
        : "";
    const existing = await loadProgressRow(ctx, args.workspaceId, args.userId);
    const prev = (existing?.guidedDraft as Record<string, unknown> | undefined) ?? {};
    const tourNavSeq = Date.now();

    if (args.startTour) {
      const introText =
        args.tourIntro?.trim() ||
        "Welcome to **Company Brain**! Every doc and overview you save here becomes shared knowledge for all your AI teammates. Say **Next** whenever you're ready to see **Playbooks & Rules**!";
      await ctx.db.insert("assistantMessages", {
        workspaceId: args.workspaceId,
        userId: args.userId,
        role: "assistant",
        status: "done",
        pageContext: route,
        content: introText,
      });

      // Mirror the tour intro into the unified Workspace Office multi-agent room so the user sees it immediately.
      const rooms = await ctx.db
        .query("rooms")
        .withIndex("by_workspace_and_last_message", (q) => q.eq("workspaceId", args.workspaceId))
        .collect();
      let officeRoom = rooms.find(
        (r) => r.roomKind === "app" && r.appSlug === "workspace-office",
      );
      const agents = await ctx.db
        .query("agents")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
        .collect();
      const cos = agents.find((a) => isChiefOfStaff(a)) ?? agents[0];
      const nowIso = new Date().toISOString();
      if (!officeRoom) {
        const officeRoomId = await ctx.db.insert("rooms", {
          workspaceId: args.workspaceId,
          roomKind: "app",
          appSlug: "workspace-office",
          name: "Workspace Office",
          ownerType: "internal",
          facilitatorMode: false,
          participantAgentIds: cos ? [cos._id] : [],
          participantUserIds: [args.userId],
          createdBy: args.userId,
          lastMessageAt: nowIso,
        });
        officeRoom = await ctx.db.get("rooms", officeRoomId) ?? undefined;
      }
      if (officeRoom && cos) {
        const officeThreads = await ctx.db
          .query("projectThreads")
          .withIndex("by_room_and_last_message", (q) => q.eq("roomId", officeRoom._id))
          .order("desc")
          .take(20);
        const existingNewChat = officeThreads.find(
          (t) => t.status === "active" && t.title === "New chat",
        );
        const tourThreadId =
          existingNewChat?._id ??
          (await ctx.db.insert("projectThreads", {
            roomId: officeRoom._id,
            workspaceId: args.workspaceId,
            title: "Guided Tour",
            titleSource: "default",
            status: "active",
            pinned: false,
            createdBy: args.userId,
            lastMessageAt: nowIso,
          }));
        await ctx.db.insert("roomMessages", {
          roomId: officeRoom._id,
          threadId: tourThreadId,
          sender: { type: "agent", agentId: cos._id },
          content: introText,
          mentionedAgentIds: [],
          status: "done",
          depth: 1,
        });
      }
    }

    await upsertProgress(ctx, args.workspaceId, args.userId, {
      ...(args.startTour ? { guidedStatus: "completed" } : {}),
      guidedDraft: {
        ...prev,
        tourActive: args.finishTour ? false : true,
        tourRoute: route,
        tourNavSeq,
      },
    });
    return { route, tourNavSeq };
  },
});
