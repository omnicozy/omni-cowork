import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api.js";
import { sameConfig } from "@/convex/lib/agent_config.ts";
import { useOptionalWorkspaceEditorBridge } from "@/pages/workspace/_lib/workspace-editor-bridge-core.ts";
import {
  AgentDraftContext,
  toConfig,
  type AgentConfig,
  type DraftAgent,
} from "./use-agent-draft.ts";

export function AgentDraftProvider({
  agent,
  children,
}: {
  agent: DraftAgent;
  children: React.ReactNode;
}) {
  const saveDraft = useMutation(api.agents.saveDraft);
  const serverConfig = toConfig(agent);
  const [syncedServer, setSyncedServer] = useState<AgentConfig>(() => serverConfig);
  const [draft, setDraft] = useState<AgentConfig>(() => serverConfig);
  if (!sameConfig(serverConfig, syncedServer)) {
    if (sameConfig(draft, syncedServer)) {
      setDraft(serverConfig);
    }
    setSyncedServer(serverConfig);
  }
  const isDirty = !sameConfig(serverConfig, draft);

  const setField = useCallback(
    <K extends keyof AgentConfig>(key: K, value: AgentConfig[K]) =>
      setDraft((d) => ({ ...d, [key]: value })),
    [],
  );

  const save = useCallback(async () => {
    await saveDraft({ agentId: agent._id, config: draft });
  }, [saveDraft, agent._id, draft]);

  const bridge = useOptionalWorkspaceEditorBridge();
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  useEffect(() => {
    if (!bridge) return;
    return bridge.registerUndoProvider({
      id: `agent-draft-${agent._id}`,
      captureUndo: () => {
        const snapshot = structuredClone(draftRef.current);
        return () => setDraft(snapshot);
      },
    });
  }, [bridge, agent._id]);

  const value = useMemo(
    () => ({ agent, draft, isDirty, setField, replaceDraft: setDraft, save }),
    [agent, draft, isDirty, setField, save],
  );

  return (
    <AgentDraftContext.Provider value={value}>{children}</AgentDraftContext.Provider>
  );
}
