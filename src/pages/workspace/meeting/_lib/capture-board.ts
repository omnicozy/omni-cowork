export async function captureWorkspaceSnapshot(stageId = "workspace-main-stage"): Promise<string | undefined> {
  const stage = document.getElementById(stageId);
  if (!stage) return undefined;

  const stageRect = stage.getBoundingClientRect();
  const visibleLines: string[] = [];
  const candidates = Array.from(
    stage.querySelectorAll<HTMLElement>("h1, h2, h3, h4, p, li, label, button, [role='tab'], td, th"),
  );
  for (const el of candidates) {
    // Skip nested duplicates if a parent heading/paragraph already covers it
    if (el.closest(".sr-only") || el.classList.contains("sr-only")) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.bottom <= stageRect.top + 8 || r.top >= stageRect.bottom - 8) continue;
    const text = (el.innerText || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (visibleLines[visibleLines.length - 1] !== text) {
      visibleLines.push(text);
    }
    if (visibleLines.length >= 24) break;
  }

  const lines =
    visibleLines.length > 0
      ? visibleLines.slice(0, 18)
      : (stage.innerText || "").trim().split(/\r?\n/).slice(0, 18);

  const out = document.createElement("canvas");
  out.width = 960;
  out.height = 540;
  const ctx = out.getContext("2d");
  if (!ctx) return undefined;

  ctx.fillStyle = "#18181b";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.fillStyle = "#f4f4f5";
  ctx.font = "18px system-ui, -apple-system, sans-serif";
  let y = 42;
  for (const line of lines) {
    ctx.fillText(line.slice(0, 95), 32, y);
    y += 26;
    if (y > out.height - 32) break;
  }
  return out.toDataURL("image/jpeg", 0.82);
}

/**
 * Captures a visual snapshot of the currently visible center Meeting Board block
 * (including PDF slide canvases, images, text cards, and SVG annotations).
 */
export async function captureBoardSnapshot(stageId = "meeting-board-stage"): Promise<string | undefined> {
  const stage = document.getElementById(stageId);
  if (!stage) return undefined;

  const stageRect = stage.getBoundingClientRect();
  const blocks = Array.from(stage.querySelectorAll<HTMLElement>("[id^='board-block-']"));
  let target: HTMLElement = stage;
  if (blocks.length > 0) {
    let bestBlock: HTMLElement | null = null;
    let bestOverlap = -1;
    for (const el of blocks) {
      const r = el.getBoundingClientRect();
      const top = Math.max(r.top, stageRect.top);
      const bottom = Math.min(r.bottom, stageRect.bottom);
      const overlap = Math.max(0, bottom - top);
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestBlock = el;
      }
    }
    target = bestBlock ?? blocks[blocks.length - 1];
  }

  const canvasEl = Array.from(target.querySelectorAll("canvas")).find(
    (el) => el.width >= 100 && el.height >= 80,
  ) ?? null;
  const imgEl = Array.from(target.querySelectorAll("img")).find(
    (el) => el.complete && el.naturalWidth >= 120 && el.naturalHeight >= 80,
  ) ?? null;
  const svgEl = target.id.startsWith("board-block-")
    ? target.querySelector<SVGSVGElement>("svg[data-annotation-overlay='true']")
    : null;

  const out = document.createElement("canvas");
  const targetWidth = 1024;

  // Case 1: Visible PDF slide canvas or Image
  if (canvasEl && canvasEl.width > 0 && canvasEl.height > 0) {
    const scale = Math.min(1, targetWidth / canvasEl.width);
    out.width = Math.round(canvasEl.width * scale);
    out.height = Math.round(canvasEl.height * scale);
    const ctx = out.getContext("2d");
    if (!ctx) return undefined;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvasEl, 0, 0, out.width, out.height);
    await drawSvgOverlay(ctx, svgEl, out.width, out.height);
    return out.toDataURL("image/jpeg", 0.82);
  }

  if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
    const scale = Math.min(1, targetWidth / imgEl.naturalWidth);
    out.width = Math.round(imgEl.naturalWidth * scale);
    out.height = Math.round(imgEl.naturalHeight * scale);
    const ctx = out.getContext("2d");
    if (!ctx) return undefined;
    ctx.fillStyle = "#111111";
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(imgEl, 0, 0, out.width, out.height);
    await drawSvgOverlay(ctx, svgEl, out.width, out.height);
    return out.toDataURL("image/jpeg", 0.82);
  }

  // Case 2: Text / Markdown block — render a clean visual card snapshot
  out.width = 960;
  out.height = 540;
  const ctx = out.getContext("2d");
  if (!ctx) return undefined;
  ctx.fillStyle = "#18181b";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.fillStyle = "#f4f4f5";
  ctx.font = "18px system-ui, -apple-system, sans-serif";
  const text = (target.innerText || "").trim();
  const lines = text.split(/\r?\n/).slice(0, 18);
  let y = 42;
  for (const line of lines) {
    ctx.fillText(line.slice(0, 95), 32, y);
    y += 26;
    if (y > out.height - 32) break;
  }
  await drawSvgOverlay(ctx, svgEl, out.width, out.height);
  return out.toDataURL("image/jpeg", 0.82);
}

async function drawSvgOverlay(
  ctx: CanvasRenderingContext2D,
  svgEl: SVGSVGElement | null,
  width: number,
  height: number,
) {
  if (!svgEl || svgEl.children.length === 0 || svgEl.getAttribute("data-annotation-overlay") !== "true") {
    return;
  }
  try {
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("width", String(width));
    clone.setAttribute("height", String(height));
    const xml = new XMLSerializer().serializeToString(clone);
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("svg load failed"));
      img.src = url;
    });
    ctx.drawImage(img, 0, 0, width, height);
  } catch {
    // Non-fatal if SVG overlay fails to rasterize
  }
}
