import { useMutation } from "convex/react";
import { Bot, User, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import AgentAvatar from "@/components/agent-avatar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import type { NodeInfo } from "../_lib/org.ts";

const NO_MANAGER = "none";

type Props = {
  info: NodeInfo;
  options: NodeInfo[];
  descendants: Set<Id<"orgPlacements">>;
};

export default function OrgNode({ info, options, descendants }: Props) {
  const setParent = useMutation(api.org.setParent);
  const setPermission = useMutation(api.org.setPermission);
  const remove = useMutation(api.org.remove);
  const { placement } = info;
  const isAgent = Boolean(placement.agentId);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not update the chart"));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3">
      {isAgent ? (
        <AgentAvatar name={info.name} color={info.color ?? ""} size="lg" />
      ) : (
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary/10 font-serif text-sm font-semibold text-primary">
          {info.name.charAt(0).toUpperCase()}
        </span>
      )}
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate text-sm font-medium">{info.name}</p>
        <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
          {isAgent ? <Bot className="size-3 shrink-0" /> : <User className="size-3 shrink-0" />}
          <span className="truncate">{info.subtitle}</span>
        </p>
      </div>
      <Select
        value={placement.parentId ?? NO_MANAGER}
        onValueChange={(v) =>
          run(() => setParent({ id: placement._id, parentId: v === NO_MANAGER ? undefined : (v as Id<"orgPlacements">) }))
        }
      >
        <SelectTrigger className="h-8 w-36 cursor-pointer text-xs" aria-label="Reports to">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_MANAGER}>Top level</SelectItem>
          {options
            .filter((o) => o.placement._id !== placement._id && !descendants.has(o.placement._id))
            .map((o) => (
              <SelectItem key={o.placement._id} value={o.placement._id}>
                Reports to {o.name}
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
      <Select
        value={placement.permission}
        onValueChange={(v) => run(() => setPermission({ id: placement._id, permission: v as Doc<"orgPlacements">["permission"] }))}
      >
        <SelectTrigger className="h-8 w-28 cursor-pointer text-xs" aria-label="Permission">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="admin">Admin</SelectItem>
          <SelectItem value="editor">Editor</SelectItem>
          <SelectItem value="viewer">Viewer</SelectItem>
        </SelectContent>
      </Select>
      <Button size="icon" variant="ghost" aria-label="Remove from chart" className="size-8 cursor-pointer" onClick={() => run(() => remove({ id: placement._id }))}>
        <X className="size-4" />
      </Button>
    </div>
  );
}
