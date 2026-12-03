import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils.ts";
import {
  clampRightPaneWidth,
  DEFAULT_RIGHT_PANE_WIDTH,
  useRightPane,
} from "../_lib/use-right-pane.ts";

type ResizableRightPaneProps = {
  ariaLabel: string;
  children: React.ReactNode;
  className?: string;
};

export default function ResizableRightPane({
  ariaLabel,
  children,
  className,
}: ResizableRightPaneProps) {
  const rightPane = useRightPane();
  const [fallbackWidth, setFallbackWidth] = useState(DEFAULT_RIGHT_PANE_WIDTH);
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(DEFAULT_RIGHT_PANE_WIDTH);

  const width = rightPane?.width ?? fallbackWidth;
  const setRightPaneWidth = rightPane?.setWidth;
  const setWidth = useCallback(
    (n: number) => {
      if (setRightPaneWidth) {
        setRightPaneWidth(n);
      } else {
        setFallbackWidth(clampRightPaneWidth(n));
      }
    },
    [setRightPaneWidth],
  );
  const resetWidth = rightPane?.resetWidth ?? (() => setFallbackWidth(DEFAULT_RIGHT_PANE_WIDTH));

  useEffect(() => {
    if (!dragging) return;
    const handleMove = (e: PointerEvent) => {
      const delta = startXRef.current - e.clientX;
      setWidth(startWidthRef.current + delta);
    };
    const handleUp = () => setDragging(false);

    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
    return () => {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
    };
  }, [dragging, setWidth]);

  return (
    <aside
      data-right-pane
      style={{ width }}
      className={cn("relative flex h-full shrink-0 flex-col border-l bg-sidebar", className)}
      aria-label={ariaLabel}
    >
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="vertical"
        aria-label="Resize right pane"
        aria-valuenow={width}
        title="Drag to resize · Double-click to reset"
        onPointerDown={(e) => {
          e.preventDefault();
          startXRef.current = e.clientX;
          startWidthRef.current = width;
          setDragging(true);
        }}
        onDoubleClick={resetWidth}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            setWidth(width + 24);
          } else if (e.key === "ArrowRight") {
            e.preventDefault();
            setWidth(width - 24);
          }
        }}
        className="group absolute inset-y-0 -left-1.5 z-20 flex w-3 cursor-col-resize items-center justify-center focus-visible:outline-none"
      >
        <span
          className={cn(
            "h-full transition-all duration-150",
            dragging
              ? "w-1 bg-primary shadow-[0_0_8px_rgba(59,130,246,0.45)]"
              : "w-px bg-transparent group-hover:w-[3px] group-hover:bg-primary/80 group-focus-visible:w-[3px] group-focus-visible:bg-primary/80",
          )}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
    </aside>
  );
}
