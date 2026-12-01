import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { formatDistanceToNow } from "date-fns";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import { useAgentDraft } from "../_lib/use-agent-draft.ts";

export default function DraftActions() {
  const { agent, isDirty, save, replaceDraft } = useAgentDraft();
  const publish = useMutation(api.agents.publish);
  const restore = useMutation(api.agents.restoreVersion);
  const versions = useQuery(api.agents.listVersions, { agentId: agent._id });
  const [busy, setBusy] = useState<"save" | "publish" | null>(null);

  const run = async (kind: "save" | "publish") => {
    setBusy(kind);
    try {
      if (isDirty) await save();
      if (kind === "publish") {
        const version = await publish({ agentId: agent._id });
        toast.success(`Published v${version}`);
      } else {
        toast.success("Draft saved");
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not save changes"));
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = async (version: number) => {
    try {
      const config = await restore({ agentId: agent._id, version });
      replaceDraft(config);
      toast.success(`Loaded v${version} into your draft`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Could not load that version"));
    }
  };

  const canPublish = isDirty || agent.hasUnpublishedChanges;

  return (
    <div className="flex items-center gap-1.5">
      {isDirty && (
        <span className="hidden text-xs text-muted-foreground sm:inline">
          Unsaved changes
        </span>
      )}
      <Button
        size="sm"
        variant="ghost"
        disabled={!isDirty || busy !== null}
        onClick={() => run("save")}
      >
        {busy === "save" && <Spinner />}
        Save
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="secondary" className="gap-1 font-mono">
            {agent.latestVersion ? `v${agent.latestVersion}` : "draft"}
            <ChevronDown className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-xs text-muted-foreground">
            Published versions
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {versions === undefined ? (
            <div className="flex justify-center p-2">
              <Spinner />
            </div>
          ) : versions.length === 0 ? (
            <p className="px-2 py-1.5 text-xs text-muted-foreground">
              Nothing published yet.
            </p>
          ) : (
            versions.map((v) => (
              <DropdownMenuItem
                key={v._id}
                className="cursor-pointer"
                onSelect={() => handleRestore(v.version)}
              >
                <span className="font-mono text-xs">v{v.version}</span>
                <span className="ml-auto text-xs text-muted-foreground">
                  {formatDistanceToNow(new Date(v.publishedAt), {
                    addSuffix: true,
                  })}
                </span>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        size="sm"
        disabled={!canPublish || busy !== null}
        onClick={() => run("publish")}
      >
        {busy === "publish" && <Spinner />}
        Publish
      </Button>
    </div>
  );
}
