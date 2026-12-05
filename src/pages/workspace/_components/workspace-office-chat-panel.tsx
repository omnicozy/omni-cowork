import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useLocation, useParams } from "react-router-dom";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { findSection } from "@/lib/agent-nav.ts";
import { ALL_SECTIONS } from "@/lib/company-nav.ts";
import { useOptionalAgentDraft } from "../agent/_lib/use-agent-draft.ts";
import { useFreshRoomThread } from "../_lib/use-fresh-room-thread.ts";
import ProjectChatPanel from "../rooms/_components/project-chat-panel.tsx";

function extractAgentTabSlug(pathname: string): string | undefined {
  const parts = pathname.split("/").filter(Boolean);
  const idx = parts.indexOf("agents");
  if (idx >= 0 && parts.length > idx + 2) {
    return parts[idx + 2];
  }
  return undefined;
}

function describeWorkspacePage(pathname: string, agentName?: string): {
  title: string;
  details: string;
} {
  if (agentName) {
    const tabSlug = extractAgentTabSlug(pathname);
    const section = findSection(tabSlug);
    const tabLabel = section?.label ?? "Instructions";
    return {
      title: `${agentName} · ${tabLabel}`,
      details: `Editing AI agent "${agentName}" on tab "${tabLabel}".`,
    };
  }
  if (pathname.endsWith("/sops")) {
    return {
      title: "Playbooks & Rules",
      details: "Viewing Company SOPs and Workspace Rules.",
    };
  }
  if (pathname.endsWith("/knowledge")) {
    return {
      title: "Knowledge Base",
      details: "Viewing Company Documents, Memory, and Knowledge Graph.",
    };
  }
  if (pathname.endsWith("/governance")) {
    return {
      title: "Activity & Audits",
      details: "Viewing Decision Lineage audit trail and SOP accuracy checks.",
    };
  }
  if (pathname.endsWith("/account")) {
    return {
      title: "Personal Settings",
      details: "Viewing My Personal Memory, Style preferences, and WhatsApp clearance.",
    };
  }
  if (pathname.endsWith("/settings")) {
    return {
      title: "Connections & Defaults",
      details: "Viewing company-wide agent defaults and channel connections.",
    };
  }
  if (pathname.endsWith("/members")) {
    return {
      title: "Team & Permissions",
      details: "Viewing company members and workspace roles.",
    };
  }
  if (pathname.endsWith("/billing")) {
    return {
      title: "Billing & Plan",
      details: "Viewing company subscription plan, credits wallet, and invoices.",
    };
  }
  const matched = ALL_SECTIONS.find((s) => pathname.endsWith(`/${s.slug}`));
  if (matched) {
    return {
      title: matched.label,
      details: matched.description,
    };
  }
  return {
    title: "Agents Roster",
    details: "Viewing the company's AI Agents Roster.",
  };
}

export default function WorkspaceOfficeChatPanel({
  agentId,
  agentName,
}: {
  agentId?: Id<"agents">;
  agentName?: string;
}) {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const { pathname } = useLocation();
  const draftCtx = useOptionalAgentDraft();

  const ensureAppRoom = useMutation(api.rooms.ensureAppRoom);

  const ensuredRef = useRef<string | null>(null);
  const [officeRoomId, setOfficeRoomId] = useState<Id<"rooms"> | null>(null);

  useEffect(() => {
    if (!wsId || ensuredRef.current === wsId) return;
    ensuredRef.current = wsId;
    void ensureAppRoom({
      workspaceId: wsId,
      appSlug: "workspace-office",
      name: "Workspace Office",
    })
      .then((id) => setOfficeRoomId(id))
      .catch(() => {
        ensuredRef.current = null;
      });
  }, [wsId, ensureAppRoom]);

  const room = useQuery(api.rooms.get, officeRoomId ? { roomId: officeRoomId } : "skip");
  const { threadId, selectThread: handleSelectThread } = useFreshRoomThread(officeRoomId);

  const page = describeWorkspacePage(pathname, agentName);
  const pageContext = useMemo(() => {
    const url = typeof window !== "undefined" ? window.location.href : pathname;
    let draftSummary = "";
    if (agentId && draftCtx) {
      const fullInstructions = draftCtx.draft.instructions ?? "";
      const maxInstrChars = 8_000;
      const liveInstructions = fullInstructions.slice(0, maxInstrChars);
      const headerJson = JSON.stringify({
        openAgentId: draftCtx.agent._id,
        openAgentName: draftCtx.agent.name,
        hasUnsavedDraftEdits: draftCtx.isDirty,
        liveDescription: draftCtx.draft.description,
        traits: draftCtx.draft.traits,
        skillsCount: draftCtx.draft.skills?.length ?? 0,
        guardrailsCount: draftCtx.draft.guardrails?.length ?? 0,
        liveInstructionsLength: fullInstructions.length,
        liveInstructionsTruncated: fullInstructions.length > maxInstrChars,
      });
      draftSummary = [
        `\nOpen Agent Live Config (${draftCtx.agent.name}): ${headerJson}`,
        `### Current Open Agent Live Instructions (${draftCtx.isDirty ? "unsaved draft + saved" : "current"})`,
        liveInstructions.trim()
          ? liveInstructions
          : "(Instructions are currently empty on this open agent page.)",
        ...(fullInstructions.length > maxInstrChars
          ? [`[NOTE: Full instructions are ${fullInstructions.length} characters and were truncated at ${maxInstrChars} characters.]`]
          : []),
      ].join("\n");
    }
    return {
      title: page.title,
      url,
      text: `${page.details}${draftSummary}`.slice(0, 11_500),
    };
  }, [page.title, page.details, pathname, agentId, draftCtx]);

  if (!officeRoomId || !room) {
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  return (
    <ProjectChatPanel
      workspaceId={wsId}
      roomId={officeRoomId}
      roomName={room.name}
      activeThreadId={threadId}
      onSelectThread={handleSelectThread}
      participants={room.participants}
      participantUserIds={room.participantUserIds}
      currentPresenter={room.currentPresenter}
      isArchived={room.status === "archived"}
      archiving={false}
      onToggleArchive={() => {}}
      isApp
      pageContext={pageContext}
    />
  );
}
