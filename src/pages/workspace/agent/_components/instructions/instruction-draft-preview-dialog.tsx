import { useMemo, useState } from "react";
import { AlertTriangle, Check, FilePlus2, Layers, Replace } from "lucide-react";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { cn } from "@/lib/utils.ts";
import { CONFIG_UI_LIMITS } from "../../_lib/limits.ts";
import {
  applyInstructionDraft,
  type InstructionDraftMode,
} from "../../_lib/instruction-blocks.ts";

type InstructionDraftPreviewDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  existingMarkdown: string;
  draftMarkdown: string;
  onConfirm: (nextMarkdown: string, mode: InstructionDraftMode) => void | Promise<void>;
};

export default function InstructionDraftPreviewDialog({
  open,
  onOpenChange,
  title = "Add draft to instruction blocks",
  existingMarkdown,
  draftMarkdown,
  onConfirm,
}: InstructionDraftPreviewDialogProps) {
  const hasExisting = existingMarkdown.trim().length > 0;
  const [mode, setMode] = useState<InstructionDraftMode>(() => (hasExisting ? "append" : "replace"));
  const [submitting, setSubmitting] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  const preview = useMemo(
    () =>
      applyInstructionDraft(
        existingMarkdown,
        draftMarkdown,
        mode,
        CONFIG_UI_LIMITS.instructions,
      ),
    [existingMarkdown, draftMarkdown, mode],
  );

  const handleConfirm = async () => {
    if (!preview.ok || submitting) return;
    setSubmitting(true);
    setApplyError(null);
    try {
      await onConfirm(preview.nextMarkdown, mode);
      onOpenChange(false);
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : "Could not update instruction blocks.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col gap-4 overflow-hidden bg-background">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Layers className="size-4 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>
            Review how the draft splits into instruction blocks (`#` / `##` headings). Applying updates your editable draft only — it will not save, publish, or push to the client.
          </DialogDescription>
        </DialogHeader>

        {/* Append vs Replace Selector */}
        <div
          role="radiogroup"
          aria-label="How to apply draft blocks"
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
        >
          <button
            type="button"
            role="radio"
            aria-checked={mode === "append"}
            onClick={() => setMode("append")}
            className={cn(
              "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-left transition",
              mode === "append"
                ? "border-primary bg-primary/10 text-foreground"
                : "border-border bg-card hover:bg-muted/40",
            )}
          >
            <FilePlus2 className="mt-0.5 size-4 shrink-0 text-primary" />
            <div className="min-w-0">
              <p className="text-xs font-semibold">Append to existing blocks</p>
              <p className="text-[11px] text-muted-foreground">
                Keep your {preview.existingBlocks.length} existing{" "}
                {preview.existingBlocks.length === 1 ? "block" : "blocks"} and add{" "}
                {preview.incomingBlocks.length} new{" "}
                {preview.incomingBlocks.length === 1 ? "block" : "blocks"} below.
              </p>
            </div>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={mode === "replace"}
            onClick={() => setMode("replace")}
            className={cn(
              "flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-left transition",
              mode === "replace"
                ? "border-amber-500/70 bg-amber-500/10 text-foreground"
                : "border-border bg-card hover:bg-muted/40",
            )}
          >
            <Replace className="mt-0.5 size-4 shrink-0 text-amber-500" />
            <div className="min-w-0">
              <p className="text-xs font-semibold">Replace existing blocks</p>
              <p className="text-[11px] text-muted-foreground">
                {hasExisting
                  ? `Replace all ${preview.existingBlocks.length} existing block(s) with ${preview.incomingBlocks.length} new block(s).`
                  : `Set ${preview.incomingBlocks.length} new block(s) as your draft.`}
              </p>
            </div>
          </button>
        </div>

        {mode === "replace" && hasExisting && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
          >
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Replace mode will overwrite your {preview.existingBlocks.length} existing{" "}
              {preview.existingBlocks.length === 1 ? "block" : "blocks"} in the draft editor. You can still review or undo before clicking Save.
            </span>
          </div>
        )}

        {/* Block Preview List */}
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto rounded-lg border bg-muted/20 p-3">
          {preview.existingBlocks.map((b, idx) => (
            <div
              key={b.id}
              className={cn(
                "rounded-md border px-3 py-2 text-xs",
                mode === "replace"
                  ? "border-destructive/30 bg-destructive/5 opacity-75"
                  : "border-border bg-card/80",
              )}
            >
              <div className="flex items-center justify-between gap-2 pb-1">
                <span className="truncate font-medium text-foreground">
                  {idx + 1}. {b.displayTitle}
                </span>
                <Badge
                  variant={mode === "replace" ? "destructive" : "secondary"}
                  className="shrink-0 text-[10px]"
                >
                  {mode === "replace" ? "Will be replaced" : "Existing (kept)"}
                </Badge>
              </div>
              <p className="line-clamp-2 whitespace-pre-wrap text-[11px] text-muted-foreground">
                {b.text}
              </p>
            </div>
          ))}

          {preview.incomingBlocks.map((b, idx) => (
            <div
              key={b.id}
              className="rounded-md border border-emerald-500/35 bg-emerald-500/5 px-3 py-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2 pb-1">
                <span className="truncate font-medium text-foreground">
                  {mode === "append" ? preview.existingBlocks.length + idx + 1 : idx + 1}.{" "}
                  {b.displayTitle}
                </span>
                <Badge className="shrink-0 bg-emerald-600 text-[10px] text-white hover:bg-emerald-600">
                  Will be added
                </Badge>
              </div>
              <p className="line-clamp-4 whitespace-pre-wrap text-[11px] text-muted-foreground">
                {b.text}
              </p>
            </div>
          ))}

          {preview.incomingBlocks.length === 0 && (
            <p className="py-6 text-center text-xs text-muted-foreground">
              No non-empty instruction blocks were found in this draft.
            </p>
          )}
        </div>

        {(!preview.ok || applyError) && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {applyError ?? (!preview.ok ? preview.error : "")}
          </p>
        )}

        <DialogFooter className="flex-wrap items-center justify-between gap-2 sm:justify-between">
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {preview.ok
              ? `${preview.nextMarkdown.length.toLocaleString()} / ${CONFIG_UI_LIMITS.instructions.toLocaleString()} characters`
              : `${preview.nextLength.toLocaleString()} / ${CONFIG_UI_LIMITS.instructions.toLocaleString()} characters`}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={() => onOpenChange(false)}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!preview.ok || submitting}
              onClick={() => void handleConfirm()}
              className="cursor-pointer gap-1.5"
            >
              <Check className="size-3.5" />
              {submitting
                ? "Applying..."
                : mode === "replace"
                  ? "Replace instruction blocks"
                  : "Add draft to instruction blocks"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
