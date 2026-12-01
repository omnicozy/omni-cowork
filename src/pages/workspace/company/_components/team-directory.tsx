import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "react-router-dom";
import { Pencil, Plus, Trash2, Users } from "lucide-react";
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
import { getErrorMessage } from "@/lib/errors.ts";
import TopBar from "../../_components/top-bar.tsx";
import PersonDialog from "./person-dialog.tsx";

type Editing = Doc<"teamMembers"> | "new" | null;

export default function TeamDirectory() {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const members = useQuery(api.team.list, { workspaceId: wsId });
  const remove = useMutation(api.team.remove);
  const [editing, setEditing] = useState<Editing>(null);

  const handleRemove = async (id: Id<"teamMembers">) => {
    try {
      await remove({ id });
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not remove this person"));
    }
  };

  return (
    <div className="flex h-full flex-col">
      <TopBar title="Human Team">
        <Button size="sm" onClick={() => setEditing("new")} className="cursor-pointer">
          <Plus className="size-4" /> Add person
        </Button>
      </TopBar>
      <div className="flex-1 overflow-auto">
        <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
          <h1 className="font-serif text-3xl font-semibold tracking-tight">Human Team</h1>
          <p className="pt-1 pb-8 text-sm text-muted-foreground">
            A directory of your people, with AI-written job descriptions.
          </p>
          {members === undefined ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : members.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><Users /></EmptyMedia>
                <EmptyTitle>No people yet</EmptyTitle>
                <EmptyDescription>Add your teammates and generate job descriptions with AI.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button size="sm" onClick={() => setEditing("new")} className="cursor-pointer">
                  <Plus className="size-4" /> Add person
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <ul className="space-y-2">
              {members.map((m) => (
                <li key={m._id} className="flex items-center gap-3 rounded-lg border bg-card p-4">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                    {m.name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{m.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {m.title}
                      {m.department ? ` · ${m.department}` : ""}
                      {m.jobDescription ? "" : " · no job description"}
                    </p>
                  </div>
                  <Button size="icon" variant="ghost" aria-label="Edit" onClick={() => setEditing(m)} className="cursor-pointer">
                    <Pencil className="size-4" />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label="Remove" onClick={() => handleRemove(m._id)} className="cursor-pointer">
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {editing && (
        <PersonDialog
          workspaceId={wsId}
          person={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
