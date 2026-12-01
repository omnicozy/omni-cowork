import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "react-router-dom";
import { Heart, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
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
import ValueDialog from "./value-dialog.tsx";

type Editing = Doc<"companyValues"> | "new" | null;

export default function ValueList() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const values = useQuery(api.values.list, { workspaceId: wsId });
  const remove = useMutation(api.values.remove);
  const [editing, setEditing] = useState<Editing>(null);
  const [deleting, setDeleting] = useState<Doc<"companyValues"> | null>(null);

  const handleRemove = async () => {
    if (!deleting) return;
    try {
      await remove({ id: deleting._id });
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not delete this value"));
    }
    setDeleting(null);
  };

  const addButton = (
    <Button size="sm" onClick={() => setEditing("new")} className="cursor-pointer">
      <Plus className="size-4" /> New value
    </Button>
  );

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Company Shared Values">{addButton}</TopBar>
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
          <h1 className="font-serif text-3xl font-semibold tracking-tight">Company Shared Values</h1>
          <p className="pt-1 pb-8 text-sm text-muted-foreground">
            The culture your people and agents share. Every agent in this workspace is guided by these values in test chat and in rooms.
          </p>
          {values === undefined ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : values.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><Heart /></EmptyMedia>
                <EmptyTitle>No values yet</EmptyTitle>
                <EmptyDescription>Define what your company stands for. Up to 12 values.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>{addButton}</EmptyContent>
            </Empty>
          ) : (
            <ul className="space-y-2">
              {values.map((x) => (
                <li key={x._id} className="flex items-center gap-3 rounded-lg border bg-card p-4">
                  <button
                    type="button"
                    onClick={() => setEditing(x)}
                    className="min-w-0 flex-1 cursor-pointer text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <p className="truncate font-medium">{x.name}</p>
                    <p className="line-clamp-2 text-xs text-muted-foreground">{x.description}</p>
                  </button>
                  <Button size="icon" variant="ghost" aria-label={`Edit ${x.name}`} onClick={() => setEditing(x)} className="cursor-pointer">
                    <Pencil className="size-4" />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete ${x.name}`} onClick={() => setDeleting(x)} className="cursor-pointer">
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {editing && (
        <ValueDialog workspaceId={wsId} value={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      )}
      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Agents will stop being guided by this value. This cannot be undone.</AlertDialogDescription>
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
