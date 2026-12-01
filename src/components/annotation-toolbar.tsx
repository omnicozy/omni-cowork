import { useState } from "react";
import {
  ArrowUpLeft,
  Ban,
  ChevronDown,
  Circle,
  Eraser,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  Redo2,
  Smile,
  Square,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { cn } from "@/lib/utils.ts";
import type { BoardAnnotation, BoardTool } from "@/pages/workspace/meeting/_components/board-block.tsx";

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

export function AnnotationOverlay({
  surfaceRef,
  activeTool,
  outlineColor,
  fillColor,
  strokeWidth,
  activeEmoji,
  annotations,
  onAddAnnotation,
  onRemoveAnnotation,
}: {
  surfaceRef: React.RefObject<HTMLDivElement | null>;
  activeTool: BoardTool;
  outlineColor: string;
  fillColor: string | null;
  strokeWidth: number;
  activeEmoji: string;
  annotations: BoardAnnotation[];
  onAddAnnotation: (item: BoardAnnotation) => void;
  onRemoveAnnotation: (id: string) => void;
}) {
  const [draftShape, setDraftShape] = useState<Extract<BoardAnnotation, { type: "rect" | "circle" | "line" | "arrow" }> | null>(null);
  const isShapeTool = activeTool === "rect" || activeTool === "circle" || activeTool === "line" || activeTool === "arrow";
  const isOverlayInteractive = activeTool !== "select";

  const getRel = (clientX: number, clientY: number) => {
    const rect = surfaceRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0.5, y: 0.5 };
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const all = draftShape ? [...annotations, draftShape] : annotations;
  const stamps = all.filter((a): a is Extract<BoardAnnotation, { type: "stamp" }> => a.type === "stamp");
  const shapes = all.filter((a) => a.type !== "stamp");

  return (
    <>
      <svg
        data-annotation-overlay="true"
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className={cn(
          "pointer-events-none absolute inset-0 z-10 h-full w-full",
          activeTool === "eraser" && "pointer-events-auto",
        )}
      >
        {shapes.map((item) => {
          const eraserClass = activeTool === "eraser" ? "cursor-pointer hover:opacity-50" : undefined;
          if (item.type === "rect") {
            return (
              <rect
                key={item.id}
                x={Math.min(item.x1, item.x2) * 1000}
                y={Math.min(item.y1, item.y2) * 1000}
                width={Math.abs(item.x2 - item.x1) * 1000}
                height={Math.abs(item.y2 - item.y1) * 1000}
                rx={8}
                fill={item.fillColor ?? "none"}
                fillOpacity={1}
                stroke={item.strokeColor}
                strokeWidth={item.strokeWidth}
                strokeOpacity={1}
                vectorEffect="non-scaling-stroke"
                className={eraserClass}
                onClick={() => activeTool === "eraser" && onRemoveAnnotation(item.id)}
              />
            );
          }
          if (item.type === "circle") {
            return (
              <ellipse
                key={item.id}
                cx={((item.x1 + item.x2) / 2) * 1000}
                cy={((item.y1 + item.y2) / 2) * 1000}
                rx={(Math.abs(item.x2 - item.x1) / 2) * 1000}
                ry={(Math.abs(item.y2 - item.y1) / 2) * 1000}
                fill={item.fillColor ?? "none"}
                fillOpacity={1}
                stroke={item.strokeColor}
                strokeWidth={item.strokeWidth}
                strokeOpacity={1}
                vectorEffect="non-scaling-stroke"
                className={eraserClass}
                onClick={() => activeTool === "eraser" && onRemoveAnnotation(item.id)}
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
                onClick={() => activeTool === "eraser" && onRemoveAnnotation(item.id)}
              />
            );
          }
          if (item.type === "arrow") {
            const x1 = item.x1 * 1000;
            const y1 = item.y1 * 1000;
            const x2 = item.x2 * 1000;
            const y2 = item.y2 * 1000;
            return (
              <g key={item.id} className={eraserClass} onClick={() => activeTool === "eraser" && onRemoveAnnotation(item.id)}>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={item.strokeColor} strokeWidth={item.strokeWidth} strokeOpacity={1} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                <path d={buildArrowHead(x1, y1, x2, y2)} fill="none" stroke={item.strokeColor} strokeWidth={item.strokeWidth} strokeOpacity={1} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </g>
            );
          }
          return null;
        })}
      </svg>

      {stamps.map((s) => (
        <div
          key={s.id}
          style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%` }}
          onClick={() => activeTool === "eraser" && onRemoveAnnotation(s.id)}
          className={cn(
            "absolute z-20 -translate-x-1/2 -translate-y-1/2 select-none text-2xl drop-shadow",
            activeTool === "eraser" ? "pointer-events-auto cursor-pointer hover:scale-125" : "pointer-events-none",
          )}
        >
          {s.emoji}
        </div>
      ))}

      {isOverlayInteractive && activeTool !== "eraser" && (
        <div
          onPointerDown={(e) => {
            if (activeTool === "stamp") {
              const pt = getRel(e.clientX, e.clientY);
              onAddAnnotation({ id: `st_${Date.now()}`, type: "stamp", x: pt.x, y: pt.y, emoji: activeEmoji });
              return;
            }
            if (isShapeTool) {
              e.currentTarget.setPointerCapture(e.pointerId);
              const pt = getRel(e.clientX, e.clientY);
              setDraftShape({
                id: `sh_${Date.now()}`,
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
          }}
          onPointerMove={(e) => {
            if (!draftShape) return;
            const pt = getRel(e.clientX, e.clientY);
            setDraftShape((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
          }}
          onPointerUp={() => {
            if (!draftShape) return;
            const finished = draftShape;
            setDraftShape(null);
            if (Math.abs(finished.x2 - finished.x1) < 0.008 && Math.abs(finished.y2 - finished.y1) < 0.008) return;
            onAddAnnotation(finished);
          }}
          className={cn(
            "absolute inset-0 z-20 touch-none",
            activeTool === "stamp" ? "cursor-copy" : "cursor-crosshair",
          )}
        />
      )}
    </>
  );
}

const PALETTE_COLORS = [
  "#000000", "#ffffff", "#d4d4d4", "#a3a3a3", "#737373", "#525252",
  "#be185d", "#ef4444", "#f97316", "#f59e0b", "#eab308", "#facc15",
  "#84cc16", "#22c55e", "#10b981", "#06b6d4", "#3b82f6", "#4f46e5",
  "#7c3aed", "#6b21a8", "#fed7aa", "#c29b61", "#92400e", "#5c3a21",
  "#f472b6", "#fdba74", "#fef08a", "#86efac", "#7dd3fc", "#c4b5fd",
];

const STAMP_EMOJIS = ["👍", "❤️", "🔥", "⭐", "✅", "💡", "🚀", "👀"];

export default function AnnotationToolbar({
  activeTool,
  onSelectTool,
  outlineColor,
  onOutlineColorChange,
  fillColor,
  onFillColorChange,
  strokeWidth,
  onStrokeWidthChange,
  activeEmoji,
  onSelectEmoji,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  fullWidth,
  onToggleFullWidth,
  rightContent,
}: {
  activeTool: BoardTool;
  onSelectTool: (tool: BoardTool) => void;
  outlineColor: string;
  onOutlineColorChange: (color: string) => void;
  fillColor: string | null;
  onFillColorChange: (color: string | null) => void;
  strokeWidth: number;
  onStrokeWidthChange: (width: number) => void;
  activeEmoji: string;
  onSelectEmoji: (emoji: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  fullWidth?: boolean;
  onToggleFullWidth?: () => void;
  rightContent?: React.ReactNode;
}) {
  const [stampPopoverOpen, setStampPopoverOpen] = useState(false);
  const [fillPopoverOpen, setFillPopoverOpen] = useState(false);
  const [outlinePopoverOpen, setOutlinePopoverOpen] = useState(false);

  return (
    <div className="flex items-center justify-between gap-1.5 border-b border-border/70 bg-muted/20 px-3 py-1.5 overflow-x-auto">
      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          title="Select & Scroll"
          onClick={() => onSelectTool("select")}
          className={cn(
            "size-7 rounded-md",
            activeTool === "select" && "border border-sky-500/80 bg-muted text-foreground",
          )}
        >
          <MousePointer2 className="size-3.5" />
        </Button>

        <div className="mx-0.5 h-4 w-px bg-border" />

        <Popover open={stampPopoverOpen} onOpenChange={setStampPopoverOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              title="Stamp Emoji"
              onClick={(e) => {
                if (activeTool !== "stamp") {
                  e.preventDefault();
                  onSelectTool("stamp");
                }
              }}
              className={cn(
                "size-7 rounded-md",
                activeTool === "stamp" && "border border-sky-500/80 bg-muted text-foreground",
              )}
            >
              {activeTool === "stamp" ? <span className="text-xs">{activeEmoji}</span> : <Smile className="size-3.5" />}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-48 border-border bg-white p-2 text-neutral-900 shadow-2xl dark:bg-neutral-900 dark:text-neutral-100">
            <div className="grid grid-cols-4 gap-1">
              {STAMP_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onSelectEmoji(emoji);
                    onSelectTool("stamp");
                    setStampPopoverOpen(false);
                  }}
                  className={cn(
                    "rounded-md py-1.5 text-lg hover:bg-muted",
                    activeEmoji === emoji && "bg-muted ring-1 ring-primary",
                  )}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>

        <div className="mx-0.5 h-4 w-px bg-border" />

        <Button
          type="button"
          size="icon"
          variant="ghost"
          title="Rectangle"
          onClick={() => onSelectTool("rect")}
          className={cn(
            "size-7 rounded-md",
            activeTool === "rect" && "border border-sky-500/80 bg-muted text-foreground",
          )}
        >
          <Square className="size-3.5" />
        </Button>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          title="Circle / Oval"
          onClick={() => onSelectTool("circle")}
          className={cn(
            "size-7 rounded-md",
            activeTool === "circle" && "border border-sky-500/80 bg-muted text-foreground",
          )}
        >
          <Circle className="size-3.5" />
        </Button>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          title="Line"
          onClick={() => onSelectTool("line")}
          className={cn(
            "size-7 rounded-md",
            activeTool === "line" && "border border-sky-500/80 bg-muted text-foreground",
          )}
        >
          <Minus className="size-3.5 rotate-45" />
        </Button>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          title="Arrow"
          onClick={() => onSelectTool("arrow")}
          className={cn(
            "size-7 rounded-md",
            activeTool === "arrow" && "border border-sky-500/80 bg-muted text-foreground",
          )}
        >
          <ArrowUpLeft className="size-3.5" />
        </Button>

        <div className="mx-0.5 h-4 w-px bg-border" />

        <Popover open={fillPopoverOpen} onOpenChange={setFillPopoverOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 rounded-md px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {fillColor ? (
                <span style={{ backgroundColor: fillColor }} className="size-3.5 rounded-full border border-border" />
              ) : (
                <Ban className="size-3.5" />
              )}
              <span>Fill</span>
              <ChevronDown className="size-3 opacity-70" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 border-border bg-white p-3.5 text-neutral-900 shadow-2xl dark:bg-neutral-900 dark:text-neutral-100">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold">Fill Colour</p>
                <button
                  type="button"
                  onClick={() => {
                    onFillColorChange(null);
                    setFillPopoverOpen(false);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] hover:bg-muted",
                    fillColor === null && "bg-muted font-semibold",
                  )}
                >
                  <Ban className="size-3" />
                  No Fill
                </button>
              </div>
              <div className="grid grid-cols-6 gap-2">
                {PALETTE_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => {
                      onFillColorChange(color);
                      setFillPopoverOpen(false);
                    }}
                    style={{ backgroundColor: color }}
                    className={cn(
                      "size-7 rounded-full border border-border/60 transition",
                      fillColor === color ? "scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-background" : "hover:scale-105",
                    )}
                  />
                ))}
              </div>
            </div>
          </PopoverContent>
        </Popover>

        <Popover open={outlinePopoverOpen} onOpenChange={setOutlinePopoverOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 rounded-md px-1.5 text-[11px] text-foreground"
            >
              <span
                style={{ borderColor: outlineColor }}
                className="size-3.5 rounded-full border-[3px]"
              />
              <span>Outline</span>
              <ChevronDown className="size-3 opacity-70" />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 border-border bg-white p-3.5 text-neutral-900 shadow-2xl dark:bg-neutral-900 dark:text-neutral-100">
            <div className="space-y-3">
              <div>
                <p className="mb-2 text-xs font-semibold">Outline Colours</p>
                <div className="grid grid-cols-6 gap-2">
                  {PALETTE_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => onOutlineColorChange(color)}
                      style={{ backgroundColor: color }}
                      className={cn(
                        "size-7 rounded-full border border-border/60 transition",
                        outlineColor === color ? "scale-110 ring-2 ring-foreground ring-offset-2 ring-offset-background" : "hover:scale-105",
                      )}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-2 border-t border-border pt-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold">Line Weight</p>
                  <span className="text-[11px] text-muted-foreground">{strokeWidth}px</span>
                </div>
                <svg viewBox="0 0 200 32" className="h-8 w-full">
                  <line
                    x1="12"
                    y1="16"
                    x2="188"
                    y2="16"
                    stroke={outlineColor}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                  />
                </svg>
                <input
                  type="range"
                  min={2}
                  max={14}
                  value={strokeWidth}
                  onChange={(e) => onStrokeWidthChange(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>
            </div>
          </PopoverContent>
        </Popover>

        <div className="mx-0.5 h-4 w-px bg-border" />

        <Button
          type="button"
          size="icon"
          variant="ghost"
          title="Erase Annotation"
          onClick={() => onSelectTool("eraser")}
          className={cn(
            "size-7 rounded-md",
            activeTool === "eraser" && "border border-sky-500/80 bg-muted text-foreground",
          )}
        >
          <Eraser className="size-3.5" />
        </Button>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          title="Undo"
          disabled={!canUndo}
          onClick={onUndo}
          className="size-7 rounded-md"
        >
          <Undo2 className="size-3.5" />
        </Button>

        <Button
          type="button"
          size="icon"
          variant="ghost"
          title="Redo"
          disabled={!canRedo}
          onClick={onRedo}
          className="size-7 rounded-md"
        >
          <Redo2 className="size-3.5" />
        </Button>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {rightContent}
        {onToggleFullWidth && (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            title={fullWidth ? "Standard width" : "Maximize width"}
            onClick={onToggleFullWidth}
            className={cn(
              "size-7 rounded-md",
              fullWidth && "border border-sky-500/80 bg-muted text-foreground",
            )}
          >
            {fullWidth ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
          </Button>
        )}
      </div>
    </div>
  );
}
