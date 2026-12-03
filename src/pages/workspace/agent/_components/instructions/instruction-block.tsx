import { useRef } from "react";
import { Bold, ChevronDown, ChevronUp, Code, Eye, Heading2, Italic, List, Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import MarkdownView from "@/components/markdown-view.tsx";
import { cn } from "@/lib/utils.ts";

type Props = {
  text: string;
  editing: boolean;
  maxLength: number;
  isFirst: boolean;
  isLast: boolean;
  onChange: (text: string) => void;
  onToggleEdit: () => void;
  onMove: (direction: -1 | 1) => void;
  onDelete: () => void;
  onSelectionChange?: (start: number, end: number) => void;
};

type Format = { before: string; after: string; placeholder: string; linePrefix?: boolean };

const FORMATS = {
  bold: { before: "**", after: "**", placeholder: "bold text" },
  italic: { before: "*", after: "*", placeholder: "italic text" },
  heading: { before: "## ", after: "", placeholder: "HEADING", linePrefix: true },
  list: { before: "- ", after: "", placeholder: "item", linePrefix: true },
} satisfies Record<string, Format>;

export default function InstructionBlock({
  text,
  editing,
  maxLength,
  isFirst,
  isLast,
  onChange,
  onToggleEdit,
  onMove,
  onDelete,
  onSelectionChange,
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const reportSelection = (el: HTMLTextAreaElement) => {
    onSelectionChange?.(el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length);
  };

  const apply = (f: Format) => {
    const el = ref.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const selected = text.slice(s, e) || f.placeholder;
    // Line formats must start on their own line.
    const lead = f.linePrefix && s > 0 && text[s - 1] !== "\n" ? "\n" : "";
    const next = text.slice(0, s) + lead + f.before + selected + f.after + text.slice(e);
    if (next.length > maxLength) return;
    onChange(next);
    const start = s + lead.length + f.before.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start, start + selected.length);
    });
  };

  return (
    <div
      data-instruction-block
      data-quote-source="Instructions"
      className="group relative rounded-xl border bg-card transition-colors hover:border-primary/40"
    >
      <div
        className={cn(
          "absolute top-2 right-2 z-10 flex items-center gap-0.5 rounded-lg border bg-popover p-0.5 shadow-sm transition-opacity",
          editing ? "opacity-100" : "opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100",
        )}
      >
        {editing && (
          <>
            <ToolButton label="Bold" onClick={() => apply(FORMATS.bold)} icon={Bold} />
            <ToolButton label="Italic" onClick={() => apply(FORMATS.italic)} icon={Italic} />
            <ToolButton label="Heading" onClick={() => apply(FORMATS.heading)} icon={Heading2} />
            <ToolButton label="Bulleted list" onClick={() => apply(FORMATS.list)} icon={List} />
            <span className="mx-0.5 h-4 w-px bg-border" />
          </>
        )}
        <ToolButton
          label={editing ? "Show formatted" : "Edit markdown"}
          onClick={onToggleEdit}
          icon={editing ? Eye : Code}
        />
        <ToolButton label="Move up" onClick={() => onMove(-1)} icon={ChevronUp} disabled={isFirst} />
        <ToolButton label="Move down" onClick={() => onMove(1)} icon={ChevronDown} disabled={isLast} />
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Delete block"
              title="Delete block"
              className="size-7 cursor-pointer"
            >
              <Trash2 className="size-3.5" />
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this instruction block?</AlertDialogTitle>
              <AlertDialogDescription>
                This will remove the block from your current draft.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel className="cursor-pointer">Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={onDelete} className="cursor-pointer">
                Delete block
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>

      {editing ? (
        <Textarea
          ref={ref}
          autoFocus
          aria-label="Block content (markdown)"
          value={text}
          maxLength={maxLength}
          placeholder="# HEADING&#10;Write the section here. Markdown is supported."
          onFocus={(e) => reportSelection(e.currentTarget)}
          onSelect={(e) => reportSelection(e.currentTarget)}
          onKeyUp={(e) => reportSelection(e.currentTarget)}
          onClick={(e) => reportSelection(e.currentTarget)}
          onChange={(e) => {
            onChange(e.target.value);
            reportSelection(e.currentTarget);
          }}
          className="field-sizing-content min-h-32 resize-none border-0 bg-transparent p-5 pt-12 font-mono text-[13px] leading-relaxed shadow-none focus-visible:ring-0"
        />
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={(e) => {
            if (e.shiftKey || e.ctrlKey || e.metaKey) return;
            const selected = window.getSelection()?.toString().trim();
            if (selected) return;
            onToggleEdit();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onToggleEdit();
            }
          }}
          aria-label="Edit block"
          className="block w-full cursor-text select-text p-5 pr-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {text.trim() ? (
            <MarkdownView markdown={text} />
          ) : (
            <span className="text-sm text-muted-foreground">Empty block. Click to write.</span>
          )}
        </div>
      )}
    </div>
  );
}

function ToolButton({
  label,
  icon: Icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: typeof Bold;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-7 cursor-pointer"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon className="size-4" />
    </Button>
  );
}
