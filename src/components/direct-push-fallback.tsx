import MarkdownContent from "@/components/markdown-content.tsx";

export default function DirectPushFallback({ content }: { content: string }) {
  return (
    <div className="space-y-1.5 pt-1">
      <p className="text-[11px] italic text-muted-foreground">
        No editable block open — shown here instead
      </p>
      <MarkdownContent text={content} />
    </div>
  );
}
