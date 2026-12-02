import { useState } from "react";
import { useMutation } from "convex/react";
import { Archive, Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";

export default function MeetingVaultSheet({
  open,
  onOpenChange,
  vault,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  vault: Doc<"meetingVault">[];
}) {
  const deleteVaultEntry = useMutation(api.meeting.deleteVaultEntry);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (entry: Doc<"meetingVault">) => {
    const text = [
      `# ${entry.title} (${new Date(entry.archivedAt).toLocaleString()})`,
      entry.groundingPrompt ? `Grounding: ${entry.groundingPrompt}` : "",
      entry.notesMarkdown ? `## Notes\n${entry.notesMarkdown}` : "",
      entry.excerptSummary ? `## Excerpt\n${entry.excerptSummary}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(entry._id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      toast.error("Could not copy vault entry");
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Archive className="size-4 text-primary" />
            Meeting Room Vault
          </SheetTitle>
          <SheetDescription>
            Past meeting notes and board excerpts saved automatically whenever the Meeting Room is cleared.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-5 space-y-4">
          {vault.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              No archived meetings yet. When you click <strong>Clear / Reset</strong>, your notes and meeting excerpt are saved here automatically.
            </div>
          ) : (
            vault.map((entry) => (
              <div key={entry._id} className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-foreground">{entry.title}</h4>
                    <p className="text-[11px] text-muted-foreground">
                      {new Date(entry.archivedAt).toLocaleString()} · {entry.blockCount} board blocks · {entry.messageCount} messages
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-7"
                      onClick={() => void handleCopy(entry)}
                      title="Copy notes & excerpt"
                    >
                      {copiedId === entry._id ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
                    </Button>
                    <ConfirmDeleteButton
                      itemName={entry.title || "vault entry"}
                      itemType="vault entry"
                      ariaLabel="Delete from Vault"
                      onConfirm={() => deleteVaultEntry({ vaultId: entry._id })}
                      className="size-7 cursor-pointer text-muted-foreground hover:text-destructive"
                    />
                  </div>
                </div>

                {entry.participantNames.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {entry.participantNames.map((name) => (
                      <Badge key={name} variant="secondary" className="text-[10px] font-normal">
                        {name}
                      </Badge>
                    ))}
                  </div>
                )}

                {entry.groundingPrompt && (
                  <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">Grounding:</span> {entry.groundingPrompt}
                  </div>
                )}

                {entry.notesMarkdown && (
                  <div className="rounded-lg border border-border/70 bg-background p-3">
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Meeting Notes
                    </p>
                    <MarkdownContent text={entry.notesMarkdown} compact />
                  </div>
                )}

                {entry.excerptSummary && (
                  <div className="rounded-lg bg-muted/25 p-3">
                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      Board & Chat Excerpt
                    </p>
                    <pre className="whitespace-pre-wrap font-sans text-xs text-muted-foreground">
                      {entry.excerptSummary}
                    </pre>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
