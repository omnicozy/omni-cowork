import { useEffect, useRef } from "react";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Quote,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { htmlElementToMarkdown, markdownToSafeHtml } from "@/lib/rich-markdown.ts";
import { cn } from "@/lib/utils.ts";

type RichMarkdownEditorProps = {
  value: string;
  disabled?: boolean;
  onChange: (nextMarkdown: string) => void;
};

export default function RichMarkdownEditor({
  value,
  disabled = false,
  onChange,
}: RichMarkdownEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string | null>(null);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    // Skip resetting innerHTML if this change just came from our own typing.
    if (lastEmittedRef.current === value) return;
    el.innerHTML = markdownToSafeHtml(value);
    lastEmittedRef.current = value;
  }, [value]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const md = htmlElementToMarkdown(el);
    lastEmittedRef.current = md;
    onChange(md);
  };

  const runCommand = (cmd: string, arg?: string) => {
    if (disabled) return;
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(cmd, false, arg);
    emitChange();
  };

  const applyInlineCode = () => {
    if (disabled) return;
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const text = sel.toString();
    if (!text) return;
    const code = document.createElement("code");
    code.textContent = text;
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(code);
    emitChange();
  };

  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col overflow-hidden rounded-xl border bg-card">
      {!disabled && (
        <div
          className="flex flex-wrap items-center gap-0.5 border-b bg-background/60 px-2 py-1.5"
          role="toolbar"
          aria-label="Rich text formatting"
        >
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 cursor-pointer"
            title="Heading 1"
            aria-label="Heading 1"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand("formatBlock", "H1");
            }}
          >
            <Heading1 className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 cursor-pointer"
            title="Heading 2"
            aria-label="Heading 2"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand("formatBlock", "H2");
            }}
          >
            <Heading2 className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 cursor-pointer"
            title="Heading 3"
            aria-label="Heading 3"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand("formatBlock", "H3");
            }}
          >
            <Heading3 className="size-3.5" />
          </Button>
          <span className="mx-1 h-4 w-px bg-border" />
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 cursor-pointer"
            title="Bold"
            aria-label="Bold"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand("bold");
            }}
          >
            <Bold className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 cursor-pointer"
            title="Italic"
            aria-label="Italic"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand("italic");
            }}
          >
            <Italic className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 cursor-pointer"
            title="Inline code"
            aria-label="Inline code"
            onMouseDown={(e) => {
              e.preventDefault();
              applyInlineCode();
            }}
          >
            <Code className="size-3.5" />
          </Button>
          <span className="mx-1 h-4 w-px bg-border" />
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 cursor-pointer"
            title="Bulleted list"
            aria-label="Bulleted list"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand("insertUnorderedList");
            }}
          >
            <List className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 cursor-pointer"
            title="Numbered list"
            aria-label="Numbered list"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand("insertOrderedList");
            }}
          >
            <ListOrdered className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            className="size-7 cursor-pointer"
            title="Quote"
            aria-label="Quote"
            onMouseDown={(e) => {
              e.preventDefault();
              runCommand("formatBlock", "BLOCKQUOTE");
            }}
          >
            <Quote className="size-3.5" />
          </Button>
        </div>
      )}

      <div
        ref={editorRef}
        contentEditable={!disabled}
        suppressContentEditableWarning
        onInput={emitChange}
        role="textbox"
        aria-multiline="true"
        aria-label="Rich text document editor"
        data-placeholder="Start writing..."
        className={cn(
          "prose prose-sm dark:prose-invert max-w-none flex-1 overflow-y-auto px-6 py-5 focus:outline-none",
          "prose-headings:font-serif prose-headings:font-semibold prose-p:leading-relaxed",
          disabled && "cursor-default opacity-80",
        )}
      />
    </div>
  );
}
