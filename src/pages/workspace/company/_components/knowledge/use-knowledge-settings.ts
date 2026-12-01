import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import type { KnowledgeSettings } from "@/convex/lib/knowledge.ts";
import { getErrorMessage } from "@/lib/errors.ts";

/** Reads the workspace knowledge settings and saves a partial change straight away. */
export function useKnowledgeSettings(workspaceId: Id<"workspaces">) {
  const settings = useQuery(api.knowledge.getSettings, { workspaceId });
  const save = useMutation(api.knowledge.saveSettings);

  const update = async (change: Partial<KnowledgeSettings>) => {
    if (!settings) return;
    try {
      await save({ workspaceId, ...settings, ...change });
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save settings"));
    }
  };
  return { settings, update };
}
