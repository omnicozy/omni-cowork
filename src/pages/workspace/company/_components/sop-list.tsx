import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useParams } from "react-router-dom";
import { FileText, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { Badge } from "@/components/ui/badge.tsx";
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
import { VisibilityToggle } from "@/components/visibility-toggle.tsx";
import { ACCEPTED_DOCUMENT_EXTENSIONS, parseDocumentFile } from "@/lib/document-parser.ts";
import { getErrorMessage } from "@/lib/errors.ts";
import TopBar from "../../_components/top-bar.tsx";
import SopDialog from "./sop-dialog.tsx";

type Editing = Doc<"sops"> | "new" | null;

export default function SopList({ embedded = false }: { embedded?: boolean } = {}) {
  const { workspaceId } = useParams();
  const wsId = workspaceId as Id<"workspaces">;
  const sops = useQuery(api.sops.list, { workspaceId: wsId });
  const remove = useMutation(api.sops.remove);
  const setVisibility = useMutation(api.sops.setVisibility);
  const fileRef = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [importedDraft, setImportedDraft] = useState<{ title: string; body: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<Doc<"sops"> | null>(null);

  const handleImportSopFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const parsed = await parseDocumentFile(file);
      if (parsed.body.length > 20000) {
        toast.info("SOP procedure was trimmed to the 20,000-character limit.");
      }
      setImportedDraft({
        title: parsed.title.slice(0, 120),
        body: parsed.body.slice(0, 20000),
      });
      setEditing("new");
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not read SOP file"));
    } finally {
      setImporting(false);
    }
  };

  const handleRemove = async () => {
    if (!deleting) return;
    try {
      await remove({ id: deleting._id });
    } catch (e) {
      toast.error(getErrorMessage(e, "Could not delete this SOP"));
    }
    setDeleting(null);
  };

  const addButton = (
    <div className="flex items-center gap-2">
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPTED_DOCUMENT_EXTENSIONS}
        className="hidden"
        onChange={(e) => void handleImportSopFile(e)}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={importing}
        onClick={() => fileRef.current?.click()}
        className="cursor-pointer gap-1.5"
      >
        <Upload className="size-4" />
        {importing ? "Importing..." : "Import SOP"}
      </Button>
      <Button
        size="sm"
        onClick={() => {
          setImportedDraft(null);
          setEditing("new");
        }}
        className="cursor-pointer"
      >
        <Plus className="size-4" /> New SOP
      </Button>
    </div>
  );

  const listBody = (
    <>
      {embedded && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">
            Standard operating procedures your team and agents follow.
          </p>
          {addButton}
        </div>
      )}
      {sops === undefined ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : sops.length === 0 ? (
            <Empty className="border">
              <EmptyHeader>
                <EmptyMedia variant="icon"><FileText /></EmptyMedia>
                <EmptyTitle>No SOPs yet</EmptyTitle>
                <EmptyDescription>Write a procedure yourself or let AI draft one from a title.</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>{addButton}</EmptyContent>
            </Empty>
          ) : (
            <ul className="space-y-2">
              {sops.map((s) => (
                <li key={s._id} className="flex items-center gap-3 rounded-lg border bg-card p-4">
                  <button
                    type="button"
                    onClick={() => setEditing(s)}
                    className="min-w-0 flex-1 cursor-pointer text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <p className="truncate font-medium">{s.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {s.department ?? "No department"} · {s.body ? `${s.body.length.toLocaleString()} characters` : "empty"}
                    </p>
                  </button>
                  <VisibilityToggle
                    value={s.visibility ?? "internal"}
                    onChange={(visibility) => {
                      void setVisibility({ id: s._id, visibility })
                        .then(() =>
                          toast.success(
                            visibility === "external"
                              ? `"${s.title}" is now Client-Safe`
                              : `"${s.title}" is now Internal Only`,
                          ),
                        )
                        .catch((err) => toast.error(getErrorMessage(err, "Could not update visibility")));
                    }}
                  />
                  <Badge variant={s.status === "active" ? "default" : "secondary"}>
                    {s.status === "active" ? "Active" : "Draft"}
                  </Badge>
                  <Button size="icon" variant="ghost" aria-label={`Edit ${s.title}`} onClick={() => setEditing(s)} className="cursor-pointer">
                    <Pencil className="size-4" />
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete ${s.title}`} onClick={() => setDeleting(s)} className="cursor-pointer">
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
      {!embedded && <TopBar title="Playbooks & SOPs">{addButton}</TopBar>}
      {embedded ? (
        listBody
      ) : (
        <div className="flex-1 overflow-auto">
          <div className="mx-auto max-w-3xl px-4 py-8 md:px-8">
            <h1 className="font-serif text-3xl font-semibold tracking-tight">Playbooks & SOPs</h1>
            <p className="pt-1 pb-8 text-sm text-muted-foreground">
              Standard operating procedures your team and agents follow.
            </p>
            {listBody}
          </div>
        </div>
      )}
      {editing && (
        <SopDialog
          workspaceId={wsId}
          sop={editing === "new" ? null : editing}
          initialDraft={editing === "new" ? importedDraft : null}
          onClose={() => {
            setEditing(null);
            setImportedDraft(null);
          }}
        />
      )}
      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleting?.title}?</AlertDialogTitle>
            <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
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
