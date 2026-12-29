import { fonts, loadFont } from '../../shared/fonts';
import type { Design } from '../../shared/storage';

const SHEET_WIDTH = 800;
const SHEET_HEIGHT = 500;
const INSET = 40;
const CONTENT_WIDTH = SHEET_WIDTH - INSET * 2;
const CONTENT_HEIGHT = SHEET_HEIGHT - INSET * 2;

const PAPER = '#f6f5ef';
const INK = '#151513';
const ACCENT = '#ff5325';
const RULE = '#c9c8c0';

type MeasuredLine = {
  text: string;
  width: number;
  x: number;
  y: number;
};

type SheetLayout = {
  lines: MeasuredLine[];
  ascent: number;
  descent: number;
  xHeight: number;
  overflow: boolean;
};

const paintTokens = new WeakMap<HTMLCanvasElement, number>();

function validateDesignBounds(d: Design): void {
  if (typeof d.text !== 'string' || d.text.length > 10_000) {
    throw new RangeError('Design text must be 10,000 characters or fewer.');
  }
  if (!Number.isFinite(d.size) || d.size < 12 || d.size > 180) {
    throw new RangeError('Type size must be between 12 and 180 px.');
  }
  if (!Number.isFinite(d.tracking) || d.tracking < -4 || d.tracking > 24) {
    throw new RangeError('Tracking must be between -4 and 24 px.');
  }
  if (!Number.isFinite(d.leading) || d.leading < 0.8 || d.leading > 2) {
    throw new RangeError('Leading must be between 0.8 and 2.');
  }
  if (!Number.isFinite(d.weight) || d.weight < 100 || d.weight > 900) {
    throw new RangeError('Font weight must be between 100 and 900.');
  }
}

function getResolvedWeight(fontId: string, requestedWeight: number): number {
  const entry = fonts.find((f) => f.id === fontId);
  if (!entry || entry.weights.length === 0) return requestedWeight;
  if (entry.weights.includes(requestedWeight)) return requestedWeight;
  let best = entry.weights[0];
  let bestDiff = Math.abs(best - requestedWeight);
  for (const w of entry.weights) {
    const diff = Math.abs(w - requestedWeight);
    if (diff < bestDiff) {
      best = w;
      bestDiff = diff;
    }
  }
  return best;
}

function applyCasing(text: string, casing: Design['casing']): string {
  if (casing === 'uppercase') return text.toUpperCase();
  if (casing === 'lowercase') return text.toLowerCase();
  return text;
}

function measureTrackedWidth(ctx: CanvasRenderingContext2D, text: string, tracking: number): number {
  if (!text) return 0;
  const chars = Array.from(text);
  return ctx.measureText(text).width + Math.max(0, chars.length - 1) * tracking;
}

function breakLongWord(
  ctx: CanvasRenderingContext2D,
  word: string,
  tracking: number,
  maxWidth: number,
): string[] {
  const chars = Array.from(word);
  const parts: string[] = [];
  let current = '';

  for (const ch of chars) {
    const candidate = current + ch;
    if (current.length > 0 && measureTrackedWidth(ctx, candidate, tracking) > maxWidth) {
      parts.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }

  if (current) {
    parts.push(current);
  }
  return parts;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  tracking: number,
  maxWidth: number,
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (para === '') {
      lines.push('');
      continue;
    }

    const words = para.split(' ');
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureTrackedWidth(ctx, candidate, tracking) <= maxWidth) {
        current = candidate;
        continue;
      }

      if (current) {
        lines.push(current);
        current = '';
      }

      if (measureTrackedWidth(ctx, word, tracking) <= maxWidth) {
        current = word;
      } else {
        const broken = breakLongWord(ctx, word, tracking, maxWidth);
        for (let i = 0; i < broken.length - 1; i += 1) {
          lines.push(broken[i]);
        }
        current = broken[broken.length - 1] ?? '';
      }
    }

    if (current) {
      lines.push(current);
    }
  }

  return lines;
}

function layoutSheet(
  ctx: CanvasRenderingContext2D,
  d: Design,
  family: string,
  resolvedWeight: number,
): SheetLayout {
  ctx.font = `${resolvedWeight} ${d.size}px "${family}"`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  const transformed = applyCasing(d.text, d.casing);
  const rawLines = wrapLines(ctx, transformed, d.tracking, CONTENT_WIDTH);

  const sampleMetrics = ctx.measureText('Hg');
  const xMetrics = ctx.measureText('x');
  const ascent = sampleMetrics.actualBoundingBoxAscent > 0
    ? sampleMetrics.actualBoundingBoxAscent
    : d.size * 0.72;
  const descent = sampleMetrics.actualBoundingBoxDescent > 0
    ? sampleMetrics.actualBoundingBoxDescent
    : d.size * 0.22;
  const xHeight = xMetrics.actualBoundingBoxAscent > 0
    ? xMetrics.actualBoundingBoxAscent
    : d.size * 0.52;

  const lineHeight = d.size * d.leading;
  const firstBaselineY = INSET + ascent;

  const lines: MeasuredLine[] = rawLines.map((lineText, index) => {
    const width = measureTrackedWidth(ctx, lineText, d.tracking);
    let x = INSET;
    if (d.align === 'center') {
      x = INSET + (CONTENT_WIDTH - width) / 2;
    } else if (d.align === 'right') {
      x = INSET + CONTENT_WIDTH - width;
    }
    const y = firstBaselineY + index * lineHeight;
    return { text: lineText, width, x, y };
  });

  const lastLine = lines[lines.length - 1];
  const verticalOverflow = Boolean(lastLine && lastLine.y + descent > SHEET_HEIGHT - INSET + 0.5);
  const horizontalOverflow = lines.some((line) => line.width > CONTENT_WIDTH + 0.5);

  return {
    lines,
    ascent,
    descent,
    xHeight,
    overflow: verticalOverflow || horizontalOverflow,
  };
}

function drawGuides(
  ctx: CanvasRenderingContext2D,
  d: Design,
  layout: SheetLayout,
): void {
  ctx.save();
  ctx.lineWidth = 1;

  // Inset margin box
  ctx.strokeStyle = RULE;
  ctx.strokeRect(INSET + 0.5, INSET + 0.5, CONTENT_WIDTH - 1, CONTENT_HEIGHT - 1);

  // Alignment anchor line
  const alignX = d.align === 'center'
    ? SHEET_WIDTH / 2
    : d.align === 'right'
      ? SHEET_WIDTH - INSET
      : INSET;
  ctx.strokeStyle = 'rgba(255, 83, 37, 0.35)';
  ctx.beginPath();
  ctx.moveTo(alignX + 0.5, INSET);
  ctx.lineTo(alignX + 0.5, SHEET_HEIGHT - INSET);
  ctx.stroke();

  const guideLines = layout.lines.length > 0
    ? layout.lines
    : [{ text: '', width: 0, x: alignX, y: INSET + layout.ascent }];

  for (const line of guideLines) {
    if (line.y - layout.ascent > SHEET_HEIGHT - INSET) break;

    // Ascender & descender rules
    ctx.strokeStyle = RULE;
    ctx.beginPath();
    ctx.moveTo(INSET, line.y - layout.ascent);
    ctx.lineTo(SHEET_WIDTH - INSET, line.y - layout.ascent);
    ctx.moveTo(INSET, line.y + layout.descent);
    ctx.lineTo(SHEET_WIDTH - INSET, line.y + layout.descent);
    ctx.stroke();

    // X-height rule (dashed)
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = 'rgba(255, 83, 37, 0.55)';
    ctx.beginPath();
    ctx.moveTo(INSET, line.y - layout.xHeight);
    ctx.lineTo(SHEET_WIDTH - INSET, line.y - layout.xHeight);
    ctx.stroke();
    ctx.restore();

    // Baseline rule (solid accent)
    ctx.strokeStyle = ACCENT;
    ctx.beginPath();
    ctx.moveTo(INSET, line.y);
    ctx.lineTo(SHEET_WIDTH - INSET, line.y);
    ctx.stroke();

    // Measured line x marker on baseline
    ctx.fillStyle = ACCENT;
    ctx.fillRect(line.x - 2, line.y - 2, 4, 4);
  }

  ctx.restore();
}

function drawTextLines(
  ctx: CanvasRenderingContext2D,
  d: Design,
  family: string,
  resolvedWeight: number,
  lines: MeasuredLine[],
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(INSET, INSET, CONTENT_WIDTH, CONTENT_HEIGHT);
  ctx.clip();

  ctx.font = `${resolvedWeight} ${d.size}px "${family}"`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;

  for (const line of lines) {
    if (!line.text) continue;
    if (d.tracking === 0) {
      ctx.fillText(line.text, line.x, line.y);
    } else {
      let cx = line.x;
      for (const ch of Array.from(line.text)) {
        ctx.fillText(ch, cx, line.y);
        cx += ctx.measureText(ch).width + d.tracking;
      }
    }
  }

  ctx.restore();
}

function renderToCanvas(
  canvas: HTMLCanvasElement,
  d: Design,
  family: string,
  resolvedWeight: number,
  scale: number,
  includeGuides: boolean,
): SheetLayout {
  const targetWidth = Math.round(SHEET_WIDTH * scale);
  const targetHeight = Math.round(SHEET_HEIGHT * scale);
  if (canvas.width !== targetWidth) canvas.width = targetWidth;
  if (canvas.height !== targetHeight) canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not acquire 2D canvas context.');
  }

  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, SHEET_WIDTH, SHEET_HEIGHT);

  const layout = layoutSheet(ctx, d, family, resolvedWeight);
  if (includeGuides) {
    drawGuides(ctx, d, layout);
  }
  drawTextLines(ctx, d, family, resolvedWeight, layout.lines);

  return layout;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getFontFormat(dataUrl: string): 'woff2' | 'opentype' | 'truetype' {
  if (dataUrl.startsWith('data:font/otf')) return 'opentype';
  if (dataUrl.startsWith('data:font/ttf')) return 'truetype';
  return 'woff2';
}

function buildSvgDocument(
  d: Design,
  family: string,
  dataUrl: string,
  resolvedWeight: number,
  layout: SheetLayout,
): string {
  const svgNs = 'http://www.w3.org/2000/svg';
  const doc = document.implementation.createDocument(svgNs, 'svg', null);
  const svg = doc.documentElement;

  svg.setAttribute('xmlns', svgNs);
  svg.setAttribute('viewBox', `0 0 ${SHEET_WIDTH} ${SHEET_HEIGHT}`);
  svg.setAttribute('width', String(SHEET_WIDTH));
  svg.setAttribute('height', String(SHEET_HEIGHT));

  const defs = doc.createElementNS(svgNs, 'defs');
  const style = doc.createElementNS(svgNs, 'style');
  style.setAttribute('type', 'text/css');
  const format = getFontFormat(dataUrl);
  style.textContent = `@font-face { font-family: '${family}'; src: url('${dataUrl}') format('${format}'); font-weight: ${resolvedWeight}; font-style: normal; }`;
  defs.appendChild(style);
  svg.appendChild(defs);

  const bg = doc.createElementNS(svgNs, 'rect');
  bg.setAttribute('width', String(SHEET_WIDTH));
  bg.setAttribute('height', String(SHEET_HEIGHT));
  bg.setAttribute('fill', PAPER);
  svg.appendChild(bg);

  const group = doc.createElementNS(svgNs, 'g');
  group.setAttribute('fill', INK);
  group.setAttribute('font-family', `'${family}'`);
  group.setAttribute('font-size', String(d.size));
  group.setAttribute('font-weight', String(resolvedWeight));
  if (d.tracking !== 0) {
    group.setAttribute('letter-spacing', `${d.tracking}px`);
  }

  for (const line of layout.lines) {
    if (!line.text) continue;
    const textEl = doc.createElementNS(svgNs, 'text');
    textEl.setAttribute('x', line.x.toFixed(2));
    textEl.setAttribute('y', line.y.toFixed(2));
    textEl.setAttribute('xml:space', 'preserve');
    textEl.textContent = line.text;
    group.appendChild(textEl);
  }

  svg.appendChild(group);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(svg)}`;
}

export async function paint(canvas: HTMLCanvasElement, d: Design): Promise<void> {
  validateDesignBounds(d);
  const token = (paintTokens.get(canvas) ?? 0) + 1;
  paintTokens.set(canvas, token);

  const loaded = await loadFont(d.font, d.weight).catch(() => ({ family: 'Arial' }));
  if (paintTokens.get(canvas) !== token) {
    return;
  }

  const resolvedWeight = getResolvedWeight(d.font, d.weight);
  const dpr = typeof window !== 'undefined'
    ? Math.max(1, Math.min(window.devicePixelRatio || 1, 2))
    : 1;

  const layout = renderToCanvas(canvas, d, loaded.family, resolvedWeight, dpr, d.guides);
  if (layout.overflow) {
    throw new RangeError('Text overflows the 800x500 sheet.');
  }
}

export async function download(d: Design, format: 'svg' | 'png'): Promise<void> {
  validateDesignBounds(d);
  const loaded = await loadFont(d.font, d.weight);
  const resolvedWeight = getResolvedWeight(d.font, d.weight);

  const offscreen = document.createElement('canvas');
  const layout = renderToCanvas(offscreen, d, loaded.family, resolvedWeight, 2, false);
  if (layout.overflow) {
    throw new RangeError('Text overflows the 800x500 sheet and cannot be exported.');
  }

  if (format === 'png') {
    const blob = await new Promise<Blob>((resolve, reject) => {
      offscreen.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error('Failed to encode PNG export.'));
      }, 'image/png');
    });
    triggerBlobDownload(blob, 'typolab-sheet.png');
    return;
  }

  const svgText = buildSvgDocument(d, loaded.family, loaded.dataUrl, resolvedWeight, layout);
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, 'typolab-sheet.svg');
}
