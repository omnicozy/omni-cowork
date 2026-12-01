import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Check, Pencil, Plus, User, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Id } from "@/convex/_generated/dataModel.d.ts";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Skeleton } from "@/components/ui/skeleton.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { getErrorMessage } from "@/lib/errors.ts";

export default function MyPersonalMemoryCard({
  workspaceId,
}: {
  workspaceId: Id<"workspaces">;
}) {
  const myStyle = useQuery(api.knowledge.getMyAiStyle, {});
  const setAdapt = useMutation(api.knowledge.setAdaptToPersonalStyle);
  const userMemories = useQuery(api.knowledge.listUserMemories, { workspaceId });
  const addUserMemory = useMutation(api.knowledge.addUserMemory);
  const updateUserMemory = useMutation(api.knowledge.updateUserMemory);
  const removeUserMemory = useMutation(api.knowledge.removeUserMemory);
  const clearUserMemories = useMutation(api.knowledge.clearUserMemories);

  const [newNote, setNewNote] = useState("");
  const [editingId, setEditingId] = useState<Id<"userMemories"> | null>(null);
  const [editingText, setEditingText] = useState("");

  const run = async (action: () => Promise<unknown>, fallback: string) => {
    try {
      await action();
    } catch (error) {
      toast.error(getErrorMessage(error, fallback));
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNote.trim()) return;
    await run(async () => {
      await addUserMemory({ workspaceId, text: newNote });
      setNewNote("");
      toast.success("Personal preference saved");
    }, "Could not save personal preference");
  };

  const handleSaveEdit = async (memoryId: Id<"userMemories">) => {
    if (!editingText.trim()) return;
    await run(async () => {
      await updateUserMemory({ memoryId, text: editingText });
      setEditingId(null);
      setEditingText("");
      toast.success("Preference updated");
    }, "Could not update preference");
  };

  return (
    <section className="space-y-4 rounded-xl border bg-card p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 font-serif text-lg font-semibold">
            <User className="size-4 text-primary" />
            My Personal Memory &amp; AI Style
          </h2>
          <p className="pt-0.5 text-xs text-muted-foreground">
            Your private preferences across all agents and the Chrome Side Panel inside this company. Never shared with coworkers or external WhatsApp guests.
          </p>
        </div>
        <ConfirmDeleteButton
          size="sm"
          variant="ghost"
          className="cursor-pointer"
          disabled={!userMemories || userMemories.length === 0}
          title="Clear all personal memories?"
          description="This will permanently delete all your personal AI preferences and notes."
          confirmLabel="Clear all"
          onConfirm={() => run(() => clearUserMemories({ workspaceId }), "Could not clear personal memory")}
        >
          Clear all
        </ConfirmDeleteButton>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-lg border bg-background px-3.5 py-3">
        <div>
          <Label htmlFor="adapt-personal-style" className="text-sm font-medium">
            Adapt agent replies to my personal style
          </Label>
          <p className="text-xs text-muted-foreground">
            When on, agents follow your personal tone, language, and formatting preferences below.
          </p>
        </div>
        <Switch
          id="adapt-personal-style"
          checked={myStyle?.adaptToPersonalStyle ?? true}
          disabled={myStyle === undefined}
          onCheckedChange={(checked) =>
            void run(() => setAdapt({ adaptToPersonalStyle: checked }), "Could not update preference toggle")
          }
        />
      </div>

      <form onSubmit={handleAdd} className="flex gap-2">
        <Input
          maxLength={300}
          placeholder="e.g. Match my speaking style in English or Bahasa Indonesia"
          value={newNote}
          onChange={(e) => setNewNote(e.target.value)}
        />
        <Button type="submit" size="sm" disabled={!newNote.trim()} className="cursor-pointer">
          <Plus className="size-4" /> Add
        </Button>
      </form>

      {userMemories === undefined ? (
        <Skeleton className="h-12 w-full" />
      ) : userMemories.length === 0 ? (
        <p className="rounded-md border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
          No personal preferences saved yet. Add one above or ask any agent to remember how you prefer replies.
        </p>
      ) : (
        <ul className="space-y-2">
          {userMemories.map((m) => (
            <li key={m._id} className="flex items-center gap-2 rounded-lg border bg-background p-3">
              {editingId === m._id ? (
                <>
                  <Input
                    value={editingText}
                    maxLength={300}
                    onChange={(e) => setEditingText(e.target.value)}
                    className="h-8 flex-1 text-sm"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Save preference"
                    onClick={() => void handleSaveEdit(m._id)}
                    className="size-8 cursor-pointer text-emerald-600"
                  >
                    <Check className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Cancel edit"
                    onClick={() => setEditingId(null)}
                    className="size-8 cursor-pointer"
                  >
                    <X className="size-4" />
                  </Button>
                </>
              ) : (
                <>
                  <p className="min-w-0 flex-1 text-sm">{m.text}</p>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-8 cursor-pointer"
                    aria-label="Edit personal preference"
                    onClick={() => {
                      setEditingId(m._id);
                      setEditingText(m.text);
                    }}
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <ConfirmDeleteButton
                    itemName={m.text.slice(0, 60)}
                    itemType="personal preference"
                    ariaLabel="Forget personal preference"
                    className="size-8 cursor-pointer text-muted-foreground hover:text-destructive"
                    onConfirm={() =>
                      run(() => removeUserMemory({ memoryId: m._id }), "Could not delete personal note")
                    }
                  />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
