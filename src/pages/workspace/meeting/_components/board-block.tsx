import { useMemo, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { Check, Eraser, FilePlus2, Maximize2, Minimize2, Redo2, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/convex/_generated/api.js";
import type { Doc, Id } from "@/convex/_generated/dataModel.d.ts";
import { ConfirmDeleteButton } from "@/components/confirm-delete.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Spinner } from "@/components/ui/spinner.tsx";
import MarkdownContent from "@/components/markdown-content.tsx";
import NotionBlockEditor from "@/components/notion-block-editor.tsx";
import { cn } from "@/lib/utils.ts";
import PdfSlideViewer from "./pdf-slide-viewer.tsx";

export type BoardTool = "select" | "stamp" | "rect" | "circle" | "line" | "arrow" | "eraser";

export type BoardAnnotation =
  | {
      id: string;
      type: "rect" | "circle" | "line" | "arrow";
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      strokeColor: string;
      fillColor: string | null;
      strokeWidth: number;
    }
  | {
      id: string;
      type: "stamp";
      x: number;
      y: number;
      emoji: string;
    }
  | {
      // Legacy freehand stroke compatibility
      id: string;
      type?: undefined;
      color: string;
      width: number;
      mode?: "pen" | "highlighter";
      points: { x: number; y: number }[];
    };

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function buildArrowHead(x1: number, y1: number, x2: number, y2: number, headLen = 22): string {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const a1 = angle - Math.PI / 6;
  const a2 = angle + Math.PI / 6;
  const p1x = x2 - headLen * Math.cos(a1);
  const p1y = y2 - headLen * Math.sin(a1);
  const p2x = x2 - headLen * Math.cos(a2);
  const p2y = y2 - headLen * Math.sin(a2);
  return `M ${p1x.toFixed(1)} ${p1y.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${p2x.toFixed(1)} ${p2y.toFixed(1)}`;
}

export type GenericBoardBlock = {
  _id: string;
  presenter: Doc<"meetingBlocks">["presenter"];
  title: string;
  kind: Doc<"meetingBlocks">["kind"];
  content: string;
  imageDataUrl?: string;
  resolvedFileUrl?: string | null;
  fileMimeType?: string;
  annotationsJson?: string;
  createdAt: number;
};

export default function BoardBlock({
  block,
  activeTool,
  outlineColor,
  fillColor,
  strokeWidth,
  activeEmoji,
  boardFullWidth = false,
  onAnnotationAdded,
  onUpdateMarkings,
  onUpdateContent,
  onDelete,
  onActiveBlock,
  onRegisterApplyPush,
}: {
  block: GenericBoardBlock;
  index: number;
  activeTool: BoardTool;
  outlineColor: string;
  fillColor: string | null;
  strokeWidth: number;
  activeEmoji: string;
  boardFullWidth?: boolean;
  onAnnotationAdded?: (blockId: string, item: BoardAnnotation) => void;
  onUpdateMarkings?: (blockId: string, annotationsJson: string) => Promise<unknown>;
  onUpdateContent?: (blockId: string, patch: { title?: string; content?: string }) => Promise<unknown>;
  onDelete?: (blockId: string) => Promise<unknown>;
  onActiveBlock?: (blockId: string) => void;
  onRegisterApplyPush?: (blockId: string, fn: ((markdown: string) => () => void) | null) => void;
}) {
  const meetingUpdateMarkings = useMutation(api.meeting.updateBlockMarkings);
  const meetingUpdateContent = useMutation(api.meeting.updateBlockContent);
  const meetingDeleteBlock = useMutation(api.meeting.deleteBlock);

  const saveMarkings = (annotationsJson: string) =>
    onUpdateMarkings
      ? onUpdateMarkings(block._id, annotationsJson)
      : meetingUpdateMarkings({ blockId: block._id as Id<"meetingBlocks">, annotationsJson });

  const saveContent = (patch: { title?: string; content?: string }) =>
    onUpdateContent
      ? onUpdateContent(block._id, patch)
      : meetingUpdateContent({ blockId: block._id as Id<"meetingBlocks">, ...patch });

  const removeBlock = () =>
    onDelete
      ? onDelete(block._id)
      : meetingDeleteBlock({ blockId: block._id as Id<"meetingBlocks"> });

  const surfaceRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const isFullWidth = boardFullWidth || expanded;
  const [draftShape, setDraftShape] = useState<Extract<BoardAnnotation, { type: "rect" | "circle" | "line" | "arrow" }> | null>(null);
  const [docContent, setDocContent] = useState(block.content);
  const [docHistory, setDocHistory] = useState<{ stack: string[]; index: number }>({
    stack: [block.content],
    index: 0,
  });
  const [titleInput, setTitleInput] = useState(block.title);
  const [prevBlockContent, setPrevBlockContent] = useState(block.content);
  const [prevBlockTitle, setPrevBlockTitle] = useState(block.title);
  const [savingDoc, setSavingDoc] = useState(false);
  const saveTimerRef = useRef<number | null>(null);

  if (block.content !== prevBlockContent) {
    setPrevBlockContent(block.content);
    setDocContent(block.content);
    setDocHistory({ stack: [block.content], index: 0 });
  }

  if (block.title !== prevBlockTitle) {
    setPrevBlockTitle(block.title);
    setTitleInput(block.title);
  }

  const scheduleDocSave = (next: string) => {
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setSavingDoc(true);
    saveTimerRef.current = window.setTimeout(() => {
      void saveContent({ content: next }).finally(() => {
        setSavingDoc(false);
      });
    }, 500);
  };

  const handleDocChange = (next: string) => {
    setDocContent(next);
    setDocHistory((prev) => {
      if (prev.stack[prev.index] === next) return prev;
      const sliced = prev.stack.slice(0, prev.index + 1);
      return { stack: [...sliced, next].slice(-40), index: Math.min(39, sliced.length) };
    });
    scheduleDocSave(next);
  };

  const canUndoDoc = docHistory.index > 0;
  const canRedoDoc = docHistory.index < docHistory.stack.length - 1;

  const handleDocUndo = () => {
    if (!canUndoDoc) return;
    const nextIdx = docHistory.index - 1;
    const nextVal = docHistory.stack[nextIdx] ?? "";
    setDocHistory((prev) => ({ ...prev, index: nextIdx }));
    setDocContent(nextVal);
    scheduleDocSave(nextVal);
  };

  const handleDocRedo = () => {
    if (!canRedoDoc) return;
    const nextIdx = docHistory.index + 1;
    const nextVal = docHistory.stack[nextIdx] ?? "";
    setDocHistory((prev) => ({ ...prev, index: nextIdx }));
    setDocContent(nextVal);
    scheduleDocSave(nextVal);
  };

  const handleCopyDoc = async () => {
    try {
      await navigator.clipboard.writeText(docContent);
      toast.success("Document copied to clipboard");
    } catch {
      toast.error("Could not copy document");
    }
  };

  const savedAnnotations = useMemo<BoardAnnotation[]>(() => {
    if (!block.annotationsJson) return [];
    try {
      const parsed = JSON.parse(block.annotationsJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [block.annotationsJson]);

  const isShapeTool =
    activeTool === "rect" || activeTool === "circle" || activeTool === "line" || activeTool === "arrow";
  const isOverlayInteractive = activeTool !== "select";

  const getRelativePoint = (clientX: number, clientY: number) => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0.5, y: 0.5 };
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeTool === "select") return;

    if (activeTool === "stamp") {
      const pt = getRelativePoint(e.clientX, e.clientY);
      const stamp: BoardAnnotation = {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: "stamp",
        x: pt.x,
        y: pt.y,
        emoji: activeEmoji,
      };
      onAnnotationAdded?.(block._id, stamp);
      void saveMarkings(JSON.stringify([...savedAnnotations, stamp]));
      return;
    }

    if (isShapeTool) {
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = getRelativePoint(e.clientX, e.clientY);
      setDraftShape({
        id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: activeTool,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        strokeColor: outlineColor,
        fillColor: activeTool === "rect" || activeTool === "circle" ? fillColor : null,
        strokeWidth,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draftShape || !isShapeTool) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    setDraftShape((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
  };

  const handlePointerUp = () => {
    if (!draftShape) return;
    const finished = draftShape;
    setDraftShape(null);
    const dx = Math.abs(finished.x2 - finished.x1);
    const dy = Math.abs(finished.y2 - finished.y1);
    if (dx < 0.008 && dy < 0.008) return;
    onAnnotationAdded?.(block._id, finished);
    void saveMarkings(JSON.stringify([...savedAnnotations, finished]));
  };

  const handleRemoveAnnotation = (id: string) => {
    if (activeTool !== "eraser") return;
    void saveMarkings(JSON.stringify(savedAnnotations.filter((a) => a.id !== id)));
  };

  const handleClearMarkings = () => {
    void saveMarkings("[]");
  };

  const allAnnotations = draftShape ? [...savedAnnotations, draftShape] : savedAnnotations;
  const stamps = allAnnotations.filter((a): a is Extract<BoardAnnotation, { type: "stamp" }> => a.type === "stamp");
  const shapes = allAnnotations.filter((a) => a.type !== "stamp");
  const hasMarkings = savedAnnotations.length > 0;
  const presenterInitials = initialsFor(block.presenter.name);

  const topBanner = (
    <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/20 px-4 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Badge
          variant={block.presenter.type === "agent" ? "default" : "secondary"}
          title={block.presenter.name}
          className={cn(
            "h-5 shrink-0 rounded-full px-2 text-[11px] font-semibold",
            block.presenter.type === "agent"
              ? "bg-primary/15 text-primary hover:bg-primary/20"
              : "bg-secondary text-secondary-foreground",
          )}
        >
          {presenterInitials}
        </Badge>
        {block.kind === "markdown" ? (
          <input
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            onBlur={() => {
              if (titleInput.trim() !== block.title) {
                void saveContent({ title: titleInput });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            aria-label="Document title"
            className="min-w-0 flex-1 truncate bg-transparent text-xs font-medium text-foreground outline-none focus:underline"
          />
        ) : (
          <span className="truncate text-xs font-medium text-foreground">
            {block.title || block.presenter.name}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {block.kind === "markdown" && (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={!canUndoDoc}
              onClick={handleDocUndo}
              title="Undo"
              className="size-6 text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              <Undo2 className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={!canRedoDoc}
              onClick={handleDocRedo}
              title="Redo"
              className="size-6 text-muted-foreground hover:text-foreground disabled:opacity-40"
            >
              <Redo2 className="size-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => void handleCopyDoc()}
              title="Copy document"
              className="size-6 text-muted-foreground hover:text-foreground"
            >
              <FilePlus2 className="size-3.5" />
            </Button>
          </>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-6 text-muted-foreground hover:text-foreground"
          onClick={() => setExpanded((v) => !v)}
          title={isFullWidth ? "Restore width" : "Maximize width"}
        >
          {isFullWidth ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
        </Button>
        {hasMarkings && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-6 text-muted-foreground hover:text-foreground"
            onClick={handleClearMarkings}
            title="Clear markings"
          >
            <Eraser className="size-3.5" />
          </Button>
        )}
        <ConfirmDeleteButton
          itemName={block.title || "this block"}
          itemType="board block"
          ariaLabel="Delete board block"
          onConfirm={() => removeBlock()}
          className="size-6 cursor-pointer text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
        </ConfirmDeleteButton>
        {block.kind === "markdown" && (
          <span
            title={savingDoc ? "Saving..." : "Saved"}
            className="inline-flex size-6 items-center justify-center"
          >
            {savingDoc ? (
              <Spinner className="size-3 text-muted-foreground" />
            ) : (
              <Check className="size-3.5 text-emerald-500" />
            )}
          </span>
        )}
      </div>
    </div>
  );

  return (
    <div
      id={`board-block-${block._id}`}
      data-board-block
      data-quote-source={block.title || "Board"}
      className="group relative rounded-xl border border-border/70 bg-card/60 transition-colors hover:border-border"
    >
      {/* Surface + Interactive Annotation Overlay */}
      <div ref={surfaceRef} className="relative overflow-hidden rounded-xl">
        {block.kind === "markdown" ? (
          <NotionBlockEditor
            value={docContent}
            header={topBanner}
            quoteSourceLabel={block.title || "Board"}
            onSelectionActive={() => onActiveBlock?.(block._id)}
            onRegisterApplyPush={
              onRegisterApplyPush
                ? (fn) => onRegisterApplyPush(block._id, fn)
                : undefined
            }
            onChange={handleDocChange}
          />
        ) : (
          <>
            {topBanner}
            <div className="p-4">
              {block.kind === "html" &&
                (block.content.trim().startsWith("https://docs.google.com/presentation/") ? (
                  <div className="overflow-hidden rounded-lg border border-border bg-black">
                    <iframe
                      title={block.title || "Google Slides"}
                      src={block.content.trim()}
                      allowFullScreen
                      className="h-[420px] w-full border-0"
                    />
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-lg border border-border bg-white">
                    <iframe
                      title={block.title}
                      srcDoc={block.content}
                      sandbox="allow-scripts"
                      className="h-[360px] w-full border-0"
                    />
                  </div>
                ))}
              {block.kind === "image" && (
                <div className="space-y-2">
                  {(() => {
                    const fileSrc = block.resolvedFileUrl || block.imageDataUrl;
                    if (!fileSrc) return null;
                    const isPdf =
                      block.fileMimeType === "application/pdf" ||
                      fileSrc.startsWith("data:application/pdf") ||
                      block.title.toLowerCase().endsWith(".pdf");
                    return isPdf ? (
                      <PdfSlideViewer dataUrl={fileSrc} title={block.title} fullWidth={isFullWidth} />
                    ) : (
                      <img
                        src={fileSrc}
                        alt={block.title}
                        className={
                          isFullWidth
                            ? "h-auto w-full rounded-lg border border-border object-contain"
                            : "max-h-[420px] w-auto rounded-lg border border-border object-contain"
                        }
                      />
                    );
                  })()}
                  {block.content && <MarkdownContent text={block.content} />}
                </div>
              )}
            </div>
          </>
        )}

        {/* SVG Shapes Layer (non-transparent ink, bold vector lines) */}
        <svg
          data-annotation-overlay="true"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          className={cn(
            "pointer-events-none absolute inset-0 h-full w-full",
            activeTool === "eraser" && "pointer-events-auto",
          )}
        >
          {shapes.map((item) => {
            const eraserClass = activeTool === "eraser" ? "cursor-pointer hover:opacity-50" : undefined;

            if (item.type === "rect") {
              const x = Math.min(item.x1, item.x2) * 1000;
              const y = Math.min(item.y1, item.y2) * 1000;
              const w = Math.abs(item.x2 - item.x1) * 1000;
              const h = Math.abs(item.y2 - item.y1) * 1000;
              return (
                <rect
                  key={item.id}
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx={8}
                  fill={item.fillColor ?? "none"}
                  fillOpacity={1}
                  stroke={item.strokeColor}
                  strokeWidth={item.strokeWidth}
                  strokeOpacity={1}
                  vectorEffect="non-scaling-stroke"
                  className={eraserClass}
                  onClick={() => handleRemoveAnnotation(item.id)}
                />
              );
            }

            if (item.type === "circle") {
              const cx = ((item.x1 + item.x2) / 2) * 1000;
              const cy = ((item.y1 + item.y2) / 2) * 1000;
              const rx = (Math.abs(item.x2 - item.x1) / 2) * 1000;
              const ry = (Math.abs(item.y2 - item.y1) / 2) * 1000;
              return (
                <ellipse
                  key={item.id}
                  cx={cx}
                  cy={cy}
                  rx={rx}
                  ry={ry}
                  fill={item.fillColor ?? "none"}
                  fillOpacity={1}
                  stroke={item.strokeColor}
                  strokeWidth={item.strokeWidth}
                  strokeOpacity={1}
                  vectorEffect="non-scaling-stroke"
                  className={eraserClass}
                  onClick={() => handleRemoveAnnotation(item.id)}
                />
              );
            }

            if (item.type === "line") {
              return (
                <line
                  key={item.id}
                  x1={item.x1 * 1000}
                  y1={item.y1 * 1000}
                  x2={item.x2 * 1000}
                  y2={item.y2 * 1000}
                  stroke={item.strokeColor}
                  strokeWidth={item.strokeWidth}
                  strokeOpacity={1}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                  className={eraserClass}
                  onClick={() => handleRemoveAnnotation(item.id)}
                />
              );
            }

            if (item.type === "arrow") {
              const x1 = item.x1 * 1000;
              const y1 = item.y1 * 1000;
              const x2 = item.x2 * 1000;
              const y2 = item.y2 * 1000;
              return (
                <g key={item.id} className={eraserClass} onClick={() => handleRemoveAnnotation(item.id)}>
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={item.strokeColor}
                    strokeWidth={item.strokeWidth}
                    strokeOpacity={1}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d={buildArrowHead(x1, y1, x2, y2)}
                    fill="none"
                    stroke={item.strokeColor}
                    strokeWidth={item.strokeWidth}
                    strokeOpacity={1}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            }

            if ("points" in item && Array.isArray(item.points)) {
              const pts = item.points.map((p) => `${(p.x * 1000).toFixed(1)},${(p.y * 1000).toFixed(1)}`).join(" ");
              return (
                <polyline
                  key={item.id}
                  points={pts}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={item.width}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeOpacity={1}
                  vectorEffect="non-scaling-stroke"
                  className={eraserClass}
                  onClick={() => handleRemoveAnnotation(item.id)}
                />
              );
            }

            return null;
          })}
        </svg>

        {/* Emoji Stamps Layer */}
        {stamps.map((stamp) => (
          <div
            key={stamp.id}
            style={{
              left: `${Math.min(94, Math.max(2, stamp.x * 100))}%`,
              top: `${Math.min(90, Math.max(4, stamp.y * 100))}%`,
            }}
            onClick={() => handleRemoveAnnotation(stamp.id)}
            className={cn(
              "absolute z-10 -translate-x-1/2 -translate-y-1/2 select-none text-2xl drop-shadow",
              activeTool === "eraser" ? "pointer-events-auto cursor-pointer hover:scale-125" : "pointer-events-none",
            )}
          >
            {stamp.emoji}
          </div>
        ))}

        {/* Transparent Pointer Capture Layer when Annotating */}
        {isOverlayInteractive && activeTool !== "eraser" && (
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className={cn(
              "absolute inset-0 z-10 touch-none",
              activeTool === "stamp" ? "cursor-copy" : "cursor-crosshair",
            )}
          />
        )}
      </div>
    </div>
  );
}
