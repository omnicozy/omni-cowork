import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";

export default function PdfSlideViewer({
  dataUrl,
  title,
  fullWidth = false,
}: {
  dataUrl: string;
  title?: string;
  fullWidth?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pageCount, setPageCount] = useState(0);
  const [pageNum, setPageNum] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [prevDataUrl, setPrevDataUrl] = useState(dataUrl);
  const pdfDocRef = useRef<{ numPages: number; getPage: (n: number) => Promise<unknown> } | null>(null);

  if (dataUrl !== prevDataUrl) {
    setPrevDataUrl(dataUrl);
    setLoading(true);
    setError(null);
    setPageNum(1);
  }

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const pdfjsLib = await import("pdfjs-dist");
        pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();

        const res = await fetch(dataUrl);
        const buffer = await res.arrayBuffer();
        const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
        if (cancelled) return;
        pdfDocRef.current = doc;
        setPageCount(doc.numPages);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load PDF");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [dataUrl]);

  useEffect(() => {
    const doc = pdfDocRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || pageCount === 0) return;

    let cancelled = false;
    (async () => {
      try {
        const page = (await doc.getPage(pageNum)) as {
          getViewport: (opts: { scale: number }) => { width: number; height: number };
          render: (opts: { canvasContext: CanvasRenderingContext2D; viewport: unknown }) => { promise: Promise<void> };
        };
        if (cancelled) return;
        const viewport = page.getViewport({ scale: 1.75 });
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: ctx, viewport }).promise;
      } catch {
        // Ignore render cancellation errors when flipping slides rapidly.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pageNum, pageCount]);

  if (error) {
    return (
      <iframe
        title={title || "PDF Preview"}
        src={dataUrl}
        className="h-[420px] w-full rounded-lg border border-border bg-white"
      />
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative flex min-h-[240px] items-center justify-center overflow-hidden rounded-lg border border-border bg-neutral-950/90">
        {loading && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading slides...
          </div>
        )}
        <canvas
          ref={canvasRef}
          className={
            loading
              ? "hidden"
              : fullWidth
                ? "h-auto w-full object-contain"
                : "max-h-[460px] w-auto max-w-full object-contain"
          }
        />
      </div>

      {pageCount > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pageNum <= 1}
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            <ChevronLeft className="size-3.5" />
            Prev
          </Button>
          <span className="text-xs font-medium text-muted-foreground">
            Slide {pageNum} of {pageCount}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pageNum >= pageCount}
            onClick={() => setPageNum((p) => Math.min(pageCount, p + 1))}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            Next
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      )}
    </div>
  );
}
