import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "react-router-dom";
import { Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog.tsx";
import { getErrorMessage } from "@/lib/errors.ts";
import TopBar from "../../_components/top-bar.tsx";
import RuleDialog from "./rule-dialog.tsx";

type Editing = Doc<"companyRules"> | "new" | null;

export default function RuleList({ embedded = false }: { embedded?: boolean } = {}) {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const rules = useQuery(api.rules.list, { workspaceId: wsId });
  const setEnabled = useMutation(api.rules.setEnabled);
  const remove = useMutation(api.rules.remove);
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<Doc<"companyRules"> | null>(null);

  const handleToggle = async (rule: Doc<"companyRules">, enabled: boolean) => {
    try {
      await setEnabled({ id: rule._id, enabled });
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not update this rule"));
    }
  };

  const handleRemove = async () => {
    if (!deleting) return;
    try {
      await remove({ id: deleting._id });
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not delete this rule"));
    }
    setDeleting(null);
  };

  const addButton = (
    <Button size="sm" onClick={() => setEditing("new")} className="cursor-pointer">
      <Plus className="size-4" /> New rule
    </Button>
  );

  const listBody = (
    <>
      {embedded && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Company-wide rules and guardrails. Every enabled rule is automatically enforced across all AI agents in your company.
          </p>
          {addButton}
        </div>
      )}
      {rules === undefined ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : rules.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><ShieldCheck /></EmptyMedia>
                <EmptyTitle>No rules yet</EmptyTitle>
                <EmptyDescription>Add a company-wide guardrail, such as &ldquo;No legal advice&rdquo; or &ldquo;Never promise unapproved discounts&rdquo;.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>{addButton}</EmptyContent>
            </Empty>
          ) : (
            <ul className="space-y-2">
              {rules.map((r) => (
                <li key={r._id} className="flex items-center gap-3 rounded-lg border bg-card p-4">
                  <button
                    type="button"
                    onClick={() => setEditing(r)}
                    className="min-w-0 flex-1 cursor-pointer text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <p className="truncate font-medium">{r.title}</p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{r.text}</p>
                  </button>
                  <Switch
                    checked={r.enabled}
                    onCheckedChange={(c) => handleToggle(r, c)}
                    aria-label={`${r.enabled ? "Disable" : "Enable"} ${r.title}`}
                    className="cursor-pointer"
                  />
                  <Button size="icon" variant="ghost" aria-label={`Edit ${r.title}`} onClick={() => setEditing(r)} className="cursor-pointer">
                    <Pencil className="size-4" />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete ${r.title}`} onClick={() => setDeleting(r)} className="cursor-pointer">
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
    </>
  );

  return (
    <div className={embedded ? "" : "flex h-full flex-col"}>
      {!embedded && <TopBar title="Rules & Guardrails">{addButton}</TopBar>}
      {embedded ? (
        listBody
      ) : (
        <div className="flex-1 overflow-auto">
          <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
            <h1 className="font-serif text-3xl font-semibold tracking-tight">Rules & Guardrails</h1>
            <p className="pt-1 pb-8 text-sm text-muted-foreground">
              Company-wide rules and guardrails. Every enabled rule is automatically enforced across all AI agents in your company.
            </p>
            {listBody}
          </div>
        </div>
      )}
      {editing && (
        <RuleDialog workspaceId={wsId} rule={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      )}
      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.title}?</AlertDialogTitle>
            <AlertDialogDescription>Agents will stop following this rule. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRemove}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
