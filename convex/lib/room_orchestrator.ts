import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import { pickConfig, resolveEffectiveSettings } from "./agent_config";
import { loadWorkspaceSettings } from "./workspace_settings";
import { MODEL_IDS } from "./gateway";
import { buildPageContextBlock, type CleanedPageContext } from "./page_context";
import { buildProjectContextBlock, CANVAS_LIMITS, PROJECT_LIMITS } from "./project_context";
import { buildSystemPrompt } from "./prompt";
import { loadCompanyContextForRun } from "./company_context";
import { loadCompanyRules } from "./company_rules";
import { loadKnowledgeForRun } from "./knowledge_store";
import { ROOM_LIMITS } from "./room_limits";
import { buildRoomBlock } from "./room_prompt";
import { buildMatchedAppSkillsBlock, toSkillBodies } from "./skills";
import { hasWeb } from "./integrations";
import { tryConsumeRun } from "./run_limits";
import { tryConsumeMessage } from "./billing";

/** Posts a platform notice into the room (e.g. a safeguard stopped a chain). */
export async function addNotice(
  ctx: MutationCtx,
  roomId: Id<"rooms">,
  content: string,
  depth: number,
  threadId?: Id<"projectThreads">,
): Promise<void> {
  await ctx.db.insert("roomMessages", {
    roomId,
    threadId,
    sender: { type: "system" },
    content,
    mentionedAgentIds: [],
    status: "done",
    depth,
  });
}

/**
 * Starts one run per target agent, enforcing every safeguard BEFORE any model call:
 * chain depth, per-room runs-per-minute, no self-trigger, enabled agents, and each agent's daily limit.
 */
export async function dispatchRuns(
  ctx: MutationCtx,
  {
    room,
    parent,
    targetAgentIds,
    pageContext,
    activeCanvasItemId,
    userEditedCanvas,
    imageDataUrl,
    ambientLounge,
    loungeLocale,
    canPushToCenterPane: canPushParam,
    buildTargetTab: buildTabParam,
    hasPresentationBoard: hasBoardParam,
    canAct: canActParam,
  }: {
    room: Doc<"rooms">;
    parent: Doc<"roomMessages">;
    targetAgentIds: Id<"agents">[];
    pageContext?: CleanedPageContext;
    activeCanvasItemId?: Id<"projectCanvasItems">;
    userEditedCanvas?: boolean;
    imageDataUrl?: string;
    ambientLounge?: boolean;
    loungeLocale?: string;
    canPushToCenterPane?: boolean;
    buildTargetTab?: string;
    hasPresentationBoard?: boolean;
    canAct?: boolean;
  },
): Promise<void> {
  const canPushToCenterPane = canPushParam ?? parent.canPushToCenterPane;
  const buildTargetTab = buildTabParam ?? parent.buildTargetTab;
  const hasPresentationBoard = hasBoardParam ?? parent.hasPresentationBoard;
  const canAct = canActParam ?? parent.canAct;
  const selfId = parent.sender.type === "agent" ? parent.sender.agentId : null;
  const targets = [...new Set(targetAgentIds)].filter(
    (id) => id !== selfId && room.participantAgentIds.includes(id),
  );
  if (targets.length === 0) return;

  const depth = parent.depth + 1;
  if (depth > ROOM_LIMITS.maxChainDepth) {
    await addNotice(
      ctx,
      room._id,
      `Hand-off chain stopped after ${ROOM_LIMITS.maxChainDepth} steps to prevent a loop. Send a message to continue.`,
      parent.depth,
    );
    return;
  }

  const participants = (
    await Promise.all(room.participantAgentIds.map((id) => ctx.db.get("agents", id)))
  ).filter((a): a is Doc<"agents"> => a !== null);
  const since = new Date(Date.now() - 60_000).toISOString();
  const recent = await ctx.db
    .query("roomRuns")
    .withIndex("by_room_and_created", (q) => q.eq("roomId", room._id).gte("createdAt", since))
    .take(ROOM_LIMITS.runsPerMinute);
  let used = recent.length;
  const companyRules = await loadCompanyRules(ctx, room.workspaceId);
  const workspaceDefaults = await loadWorkspaceSettings(ctx, room.workspaceId);
  const actingUserId =
    parent.sender.type === "user" ? parent.sender.userId : parent.trace?.company?.userId;
  const companyCtx = actingUserId
    ? await loadCompanyContextForRun(ctx, room.workspaceId, actingUserId)
    : undefined;
  const canEditShared = companyCtx?.trace.canEditSharedMemory ?? true;
  const isInternal = room.ownerType === "internal";
  const [projectDocs, projectMemories, sopRows, canvasItems, companyMemories] = await Promise.all([
    ctx.db
      .query("projectDocs")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(PROJECT_LIMITS.maxDocs),
    ctx.db
      .query("projectMemories")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .order("desc")
      .take(PROJECT_LIMITS.maxMemories),
    Promise.all((room.linkedSopIds ?? []).map((id) => ctx.db.get("sops", id))),
    ctx.db
      .query("projectCanvasItems")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .take(CANVAS_LIMITS.maxItems),
    isInternal
      ? ctx.db
          .query("companyMemories")
          .withIndex("by_workspace", (q) => q.eq("workspaceId", room.workspaceId))
          .order("desc")
          .take(30)
      : Promise.resolve([]),
  ]);
  const activeLinkedSops = sopRows
    .filter((s): s is Doc<"sops"> => s !== null && s.status === "active")
    .map((s) => ({ title: s.title, department: s.department, body: s.body }));
  const activeMemories = [...projectMemories]
    .reverse()
    .filter((m) => !m.supersededAt)
    .map((m) => ({ text: m.text, kind: m.kind }));
  const hasNonCanvasScreen = Boolean(pageContext && !activeCanvasItemId);
  let instructionAgentId: Id<"agents"> | undefined;
  const instrMatch = pageContext?.url?.match(/\/agents\/([^/?#]+)(?:\/([^/?#]+))?(?:[?#]|$)/);
  if (instrMatch?.[1]) {
    const candidateId = instrMatch[1] as Id<"agents">;
    const targetAgent = await ctx.db.get("agents", candidateId).catch(() => null);
    if (targetAgent && targetAgent.workspaceId === room.workspaceId) {
      instructionAgentId = targetAgent._id;
    }
  }
  const resolvedActiveId = hasNonCanvasScreen
    ? undefined
    : activeCanvasItemId ?? parent.trace?.project?.activeCanvasItemId;
  const activeCanvasItem = hasNonCanvasScreen
    ? undefined
    : (resolvedActiveId ? canvasItems.find((ci) => ci._id === resolvedActiveId) : undefined) ??
      canvasItems[0];
  const canEditCanvas = canEditShared && room.status !== "archived";
  const projectBlock = buildProjectContextBlock({
    brief: room.description,
    entities: {
      ownerType: room.ownerType ?? "client",
      department: room.department,
      clientName: room.clientName,
      primaryContact: room.primaryContact,
      stage: room.stage,
      linkedSops: activeLinkedSops,
    },
    docTitles: projectDocs.map((d) => d.title),
    memories: activeMemories,
    hasDocs: projectDocs.length > 0,
    memory: canEditShared,
    canvas: {
      items: canvasItems.map((ci) => ({ id: ci._id, kind: ci.kind, title: ci.title })),
      activeItem: activeCanvasItem
        ? {
            id: activeCanvasItem._id,
            kind: activeCanvasItem.kind,
            title: activeCanvasItem.title,
            content: activeCanvasItem.content,
            url: activeCanvasItem.url,
          }
        : undefined,
      canEdit: canEditCanvas,
      userEditedCanvas,
    },
  });

  let loungeDelayOffset = 0;
  for (const agentId of targets) {
    const agent = participants.find((p) => p._id === agentId);
    if (!agent?.enabled) continue;
    if (used >= ROOM_LIMITS.runsPerMinute) {
      await addNotice(
        ctx,
        room._id,
        "This room is running too many agent replies per minute. Wait a moment and try again.",
        parent.depth,
      );
      return;
    }
    const config = pickConfig(agent);
    const effective = resolveEffectiveSettings(config, workspaceDefaults);
    if (!(await tryConsumeRun(ctx, agent._id, effective.maxRunsPerDay))) {
      await addNotice(ctx, room._id, `${agent.name} reached its daily run limit and was skipped.`, parent.depth);
      continue;
    }
    if (!(await tryConsumeMessage(ctx, room.workspaceId))) {
      await addNotice(
        ctx,
        room._id,
        "This workspace has used its monthly AI replies, or is suspended. Upgrade the plan to continue.",
        parent.depth,
      );
      return;
    }
    used += 1;
    const knowledge = isInternal
      ? await loadKnowledgeForRun(ctx, room.workspaceId, agent._id)
      : { prompt: undefined, trace: undefined };
    if (knowledge.prompt && companyMemories.length > 0) {
      const inherited = [...companyMemories]
        .reverse()
        .map((m) => `[Company Memory${m.kind ? ` - ${m.kind}` : ""}] ${m.text}`);
      knowledge.prompt = {
        ...knowledge.prompt,
        memory: true,
        memories: [...inherited, ...knowledge.prompt.memories],
      };
    } else if (isInternal && companyMemories.length > 0 && !knowledge.prompt) {
      knowledge.prompt = {
        search: false,
        memory: true,
        memories: [...companyMemories]
          .reverse()
          .map((m) => `[Company Memory${m.kind ? ` - ${m.kind}` : ""}] ${m.text}`),
      };
    }
    if ((!canEditShared || room.roomKind === "lounge") && knowledge.prompt && knowledge.trace) {
      knowledge.prompt = { ...knowledge.prompt, memory: false };
      knowledge.trace = { ...knowledge.trace, memory: false };
    }
    const pageBlock = buildPageContextBlock(pageContext);
    const appSkillsBlock = buildMatchedAppSkillsBlock(config.skills, pageContext?.url);
    const noBlockFallbackNote =
      buildTargetTab === "personality"
        ? [
            "## Active Middle Pane: Agent Personality Tab",
            "- There is NO Presentation Board or text Document open right now. NEVER claim you placed anything on a Presentation Board.",
            "- To modify Tone sliders (`formality`, `assertiveness`, `empathy`), Cadence tags (`addCadenceTags` / `removeCadenceTags` / `cadenceTags`), `memory` (Custom memory), or `knowledgeBoundaries` (Knowledge boundaries), YOU MUST CALL `edit_active_build`.",
            "- `edit_active_build` updates the live draft controls directly WITHOUT saving, publishing, or pushing to client.",
            "- Preserve unrelated settings, ask before ambiguous/destructive changes, and confirm ONLY what actually changed after `edit_active_build` succeeds.",
          ].join("\n")
        : buildTargetTab === "crm-forms"
          ? [
              "## Active Middle Pane: Omni-Growth CRM Forms & Quote Widgets Studio",
              "- The user is designing a live interactive Lead Form or Price/Quote Calculator in the center pane.",
              "- Inspect the open form spec in pageContext, any uploaded screenshot/reference or attached visual capture, plus Company Brain knowledge/SOPs, then call `design_crm_form`.",
              "- CRITICAL RULE FOR FIELDS: When adding new fields or modifying a couple fields on an open form WITHOUT wanting to discard existing Package Tiers / Sliders / Full Name / Phone fields, pass `addFields` (appends/updates by id while preserving all existing fields) or `removeFieldIds`! ONLY pass `fields` when building a brand-new form from scratch OR intentionally replacing every field on the form (in which case include Full Name `mapTo: \"name\"` and Phone `mapTo: \"phone\"`).",
              "- After calling `design_crm_form`, give a brief plain-English summary and remind the user they can test the interactive widget right in the center pane and click **Save Form** (or **Undo** anytime).",
            ].join("\n")
          : canPushToCenterPane === false || hasPresentationBoard === false
            ? "## Active Middle Pane Status\nThere is currently NO Presentation Board, Document, or editable text-block open in the center pane on this tab. Present any suggestions, drafts, or recommended edits cleanly right inside your chat reply in Markdown. NEVER say you placed, filled in, updated, or pushed anything on a Presentation Board or canvas."
            : "";
    const actModeNote =
      room.roomKind !== "lounge"
        ? canAct === false
          ? "## Act & Follow-Me Mode: PAUSED\nThe user toggled Act OFF for advisory-only chat. Do NOT claim you switched their screen, edited controls, or updated boards. You may still read/inspect CRM data or stage optional navigation/approval cards."
          : "## Act & Follow-Me Mode: ON\nFollow-Me and live Center-Pane Actions are enabled. Use `navigate_workspace` to guide the user between main workspace pages when helpful, `propose_agent` / `propose_sop` / `propose_rule` / `propose_agent_skill` / `propose_agent_update` for 1-click creation cards, and `remember_user_preference` to save personal style notes."
        : "";
    const systemPrompt = [
      buildSystemPrompt({
        agentName: agent.name,
        config,
        companyRules,
        companyContext: companyCtx?.promptBlock,
        knowledge: knowledge.prompt,
      }),
      buildRoomBlock({
        roomName: room.name,
        selfName: agent.name,
        agents: participants.map((p) => ({ name: p.name, description: p.description })),
        roomKind: room.roomKind,
        ambientLounge,
        loungeLocale,
      }),
      ...(projectBlock ? [projectBlock] : []),
      ...(appSkillsBlock ? [appSkillsBlock] : []),
      ...(pageBlock ? [pageBlock] : []),
      ...(noBlockFallbackNote ? [noBlockFallbackNote] : []),
      ...(actModeNote ? [actModeNote] : []),
    ].join("\n\n");
    const messageId = await ctx.db.insert("roomMessages", {
      roomId: room._id,
      threadId: parent.threadId,
      sender: { type: "agent", agentId: agent._id },
      content: "",
      mentionedAgentIds: [],
      status: "pending",
      depth,
      ...(canPushToCenterPane !== undefined ? { canPushToCenterPane } : {}),
      ...(buildTargetTab ? { buildTargetTab } : {}),
      ...(hasPresentationBoard !== undefined ? { hasPresentationBoard } : {}),
      ...(canAct !== undefined ? { canAct } : {}),
      trace: {
        model: MODEL_IDS[effective.model],
        systemPrompt,
        contextMessages: 0,
        skills: toSkillBodies(config.skills),
        webEnabled: hasWeb(config.integrations),
        knowledge: knowledge.trace,
        company: companyCtx?.trace,
        project: {
          roomId: room._id,
          workspaceId: room.workspaceId,
          agentName: agent.name,
          hasDocs: projectDocs.length > 0,
          memory: canEditShared,
          canvas: canEditCanvas,
          activeCanvasItemId: activeCanvasItem?._id,
          instructionAgentId,
        },
      },
    });
    await ctx.db.insert("roomRuns", {
      roomId: room._id,
      agentId: agent._id,
      messageId,
      ...(parent._id ? { parentMessageId: parent._id } : {}),
      depth,
      createdAt: new Date().toISOString(),
    });
    const delayMs =
      room.roomKind === "lounge"
        ? 2_500 + loungeDelayOffset * 1_800 + Math.floor(Math.random() * 1_500)
        : 0;
    loungeDelayOffset += 1;
    await ctx.scheduler.runAfter(delayMs, internal.room_runs.run, {
      messageId,
      imageDataUrl: imageDataUrl ?? pageContext?.screenshotDataUrl,
    });
  }
}
