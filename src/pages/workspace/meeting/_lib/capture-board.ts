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

  // Case 1.5: Sandboxed HTML srcDoc iframe block (cards, mockups, photos, diagrams)
  const iframeEl = target.querySelector<HTMLIFrameElement>("iframe[srcdoc]");
  if (iframeEl?.srcdoc) {
    const rendered = await renderSrcDocSnapshot(iframeEl, svgEl);
    if (rendered) return rendered;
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

async function loadImageForCanvas(src: string): Promise<HTMLImageElement | null> {
  if (!src) return null;
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith("data:")) {
      img.crossOrigin = "anonymous";
    }
    const timer = window.setTimeout(() => resolve(null), 4000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

function getSvgDimensions(svg: SVGElement): { width: number; height: number } {
  const rawW = (svg.getAttribute("width") || "").trim();
  const rawH = (svg.getAttribute("height") || "").trim();
  const vb = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
    return { width: vb[2], height: vb[3] };
  }
  if (!rawW.endsWith("%") && !rawH.endsWith("%")) {
    const attrW = parseFloat(rawW);
    const attrH = parseFloat(rawH);
    if (attrW > 0 && attrH > 0) return { width: attrW, height: attrH };
  }
  return { width: 480, height: 320 };
}

async function loadInlineSvgForCanvas(svg: SVGElement): Promise<HTMLImageElement | null> {
  try {
    const clone = svg.cloneNode(true) as SVGElement;
    if (!clone.getAttribute("xmlns")) {
      clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    }
    const { width, height } = getSvgDimensions(clone);
    clone.setAttribute("width", String(width));
    clone.setAttribute("height", String(height));
    const xml = new XMLSerializer().serializeToString(clone);
    const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
    return await loadImageForCanvas(dataUrl);
  } catch {
    return null;
  }
}

const BLOCK_TAGS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "BR",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TR",
  "UL",
]);

const HEADING_TAGS = new Set(["H1", "H2", "H3", "H4"]);

type ExtractedLine = { text: string; isHeading: boolean };

/**
 * Walks a parsed HTML body and produces cleanly separated lines so adjacent
 * badges, spans, headings, and paragraphs never run together.
 */
function extractReadableLines(root: HTMLElement | null): ExtractedLine[] {
  if (!root) return [];
  const results: ExtractedLine[] = [];
  let buffer = "";
  let inHeading = false;

  const flush = () => {
    const cleaned = buffer.replace(/\s+/g, " ").trim();
    if (cleaned) {
      results.push({ text: cleaned, isHeading: inHeading });
    }
    buffer = "";
  };

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = (node.textContent || "").replace(/\s+/g, " ");
      if (val.trim()) {
        if (buffer && !buffer.endsWith(" ") && !val.startsWith(" ")) {
          buffer += " ";
        }
        buffer += val.trim();
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE" || tag === "SVG") {
      return;
    }
    if (tag === "BR" || tag === "HR") {
      flush();
      return;
    }

    const isBlock = BLOCK_TAGS.has(tag);
    const prevHeading = inHeading;
    if (isBlock) {
      flush();
      inHeading = HEADING_TAGS.has(tag);
    } else if (buffer && !buffer.endsWith(" ")) {
      // Ensure adjacent inline chips/badges/spans always have a space between them
      buffer += " ";
    }

    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }

    if (isBlock) {
      flush();
      inHeading = prevHeading;
    }
  };

  walk(root);
  flush();
  return results;
}

async function renderSrcDocSnapshot(
  iframeEl: HTMLIFrameElement,
  svgEl: SVGSVGElement | null,
): Promise<string | undefined> {
  try {
    const doc = new DOMParser().parseFromString(iframeEl.srcdoc, "text/html");
    const imgs = Array.from(doc.querySelectorAll("img"))
      .map((el) => ({
        src: (el.getAttribute("src") || "").trim(),
        alt: (el.getAttribute("alt") || "").trim(),
      }))
      .filter((item) => item.src.length > 0);

    // Find the most prominent inline <svg> (e.g., illustrations, portraits, charts, diagrams)
    const inlineSvgs = Array.from(doc.querySelectorAll("svg"))
      .map((el) => ({ el, ...getSvgDimensions(el) }))
      .filter((item) => item.width >= 48 && item.height >= 48)
      .sort((a, b) => b.width * b.height - a.width * a.height);

    const extracted = extractReadableLines(doc.body);
    const rawLines = extracted.map((l) => l.text);

    // Pre-load primary visual so we can size the canvas dynamically without clipping text
    let visualImg: HTMLImageElement | null = null;
    let isExternalImg = false;
    if (imgs.length > 0) {
      visualImg = await loadImageForCanvas(imgs[0].src);
      isExternalImg = Boolean(visualImg);
    }
    if (!visualImg && inlineSvgs.length > 0) {
      visualImg = await loadInlineSvgForCanvas(inlineSvgs[0].el);
    }

    const canvasW = 960;
    const padX = 28;
    const maxTextW = canvasW - padX * 2;

    // Measure wrapped text lines to compute required height cleanly
    const measureCanvas = document.createElement("canvas");
    const measureCtx = measureCanvas.getContext("2d");
    if (!measureCtx) return undefined;

    const wrappedBlocks: { lines: string[]; isHeading: boolean }[] = [];
    for (const item of extracted.slice(0, 40)) {
      measureCtx.font = item.isHeading
        ? "600 18px system-ui, -apple-system, sans-serif"
        : "16px system-ui, -apple-system, sans-serif";
      const lines = wrapCanvasText(measureCtx, item.text, maxTextW, 6);
      if (lines.length > 0) {
        wrappedBlocks.push({ lines, isHeading: item.isHeading });
      }
    }

    let visualDrawW = 0;
    let visualDrawH = 0;
    if (visualImg) {
      const maxVisW = canvasW - padX * 2;
      const maxVisH = wrappedBlocks.length > 0 ? 320 : 500;
      const scale = Math.min(maxVisW / visualImg.naturalWidth, maxVisH / visualImg.naturalHeight, 1);
      visualDrawW = Math.round(visualImg.naturalWidth * scale);
      visualDrawH = Math.round(visualImg.naturalHeight * scale);
    }

    const textBlockHeight = wrappedBlocks.reduce(
      (sum, blk) => sum + blk.lines.length * (blk.isHeading ? 26 : 24) + 10,
      0,
    );
    const fallbackBadgeH = !visualImg && imgs.length > 0 ? 62 : 0;
    const visualSectionH = visualImg ? visualDrawH + 28 : fallbackBadgeH;
    const neededHeight = 76 + visualSectionH + textBlockHeight + 28;
    const canvasH = Math.max(540, Math.min(1280, neededHeight));

    const out = document.createElement("canvas");
    out.width = canvasW;
    out.height = canvasH;
    const ctx = out.getContext("2d");
    if (!ctx) return undefined;

    ctx.fillStyle = "#18181b";
    ctx.fillRect(0, 0, out.width, out.height);

    // Header bar
    const title = iframeEl.title || "Interactive Screen";
    ctx.fillStyle = "#27272a";
    ctx.fillRect(0, 0, out.width, 48);
    ctx.fillStyle = "#fafafa";
    ctx.font = "600 18px system-ui, -apple-system, sans-serif";
    ctx.fillText(title.slice(0, 80), padX, 30);

    let y = 72;

    if (visualImg && visualDrawW > 0 && visualDrawH > 0) {
      const drawX = Math.round((out.width - visualDrawW) / 2);
      try {
        ctx.drawImage(visualImg, drawX, y, visualDrawW, visualDrawH);
        if (isExternalImg) {
          out.toDataURL("image/jpeg", 0.1);
        }
        y += visualDrawH + 28;
      } catch {
        return renderFallbackSrcDocText(title, imgs, rawLines, svgEl);
      }
    } else if (imgs.length > 0) {
      const primary = imgs[0];
      ctx.fillStyle = "#27272a";
      ctx.fillRect(padX, y, out.width - padX * 2, 44);
      ctx.fillStyle = "#a1a1aa";
      ctx.font = "15px system-ui, -apple-system, sans-serif";
      const label = primary.alt
        ? `[Image displayed: ${primary.alt}]`
        : `[Image displayed: ${primary.src.slice(0, 70)}]`;
      ctx.fillText(label, padX + 14, y + 27);
      y += 62;
    }

    // Render cleanly separated paragraphs and headings
    for (const blk of wrappedBlocks) {
      ctx.fillStyle = blk.isHeading ? "#ffffff" : "#e4e4e7";
      ctx.font = blk.isHeading
        ? "600 18px system-ui, -apple-system, sans-serif"
        : "16px system-ui, -apple-system, sans-serif";
      const lineStep = blk.isHeading ? 26 : 24;
      for (const wLine of blk.lines) {
        if (y > out.height - 20) break;
        ctx.fillText(wLine, padX, y);
        y += lineStep;
      }
      y += 8;
      if (y > out.height - 20) break;
    }

    await drawSvgOverlay(ctx, svgEl, out.width, out.height);
    return out.toDataURL("image/jpeg", 0.82);
  } catch {
    return undefined;
  }
}

async function renderFallbackSrcDocText(
  title: string,
  imgs: { src: string; alt: string }[],
  rawLines: string[],
  svgEl: SVGSVGElement | null,
): Promise<string | undefined> {
  const out = document.createElement("canvas");
  out.width = 960;
  out.height = 540;
  const ctx = out.getContext("2d");
  if (!ctx) return undefined;
  ctx.fillStyle = "#18181b";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.fillStyle = "#fafafa";
  ctx.font = "600 18px system-ui, -apple-system, sans-serif";
  ctx.fillText(title.slice(0, 80), 24, 38);
  let y = 72;
  ctx.fillStyle = "#a1a1aa";
  ctx.font = "15px system-ui, -apple-system, sans-serif";
  for (const img of imgs.slice(0, 3)) {
    ctx.fillText(
      img.alt ? `[Image displayed: ${img.alt}]` : `[Image displayed: ${img.src.slice(0, 75)}]`,
      24,
      y,
    );
    y += 24;
  }
  ctx.fillStyle = "#f4f4f5";
  ctx.font = "16px system-ui, -apple-system, sans-serif";
  for (const line of rawLines.slice(0, 18)) {
    if (y > out.height - 24) break;
    ctx.fillText(line.slice(0, 95), 24, y);
    y += 24;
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
