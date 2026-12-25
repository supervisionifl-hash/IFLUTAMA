export type PdfBackdropVariant =
  | 'cover'
  | 'toc'
  | 'profile'
  | 'summary'
  | 'aspects'
  | 'messages'
  | 'closing';

const BASE_BG = '#F2F2F2';

// Reference editorial palette (RGB strings for layered organic alpha blending)
const NAVY_RGB = '6, 58, 94'; // #063A5E
const SLATE_RGB = '52, 98, 134'; // soft steel-blue bridge
const TEAL_RGB = '90, 183, 184'; // #5AB7B8 aqua mist
const AQUA_SOFT_RGB = '136, 198, 198'; // pale sea-glass
const PURPLE_RGB = '189, 95, 192'; // #BD5FC0 magenta-lavender
const LAV_SOFT_RGB = '209, 152, 214'; // silky orchid haze

/** Deterministic fast PRNG (Mulberry32) so backdrops render consistently per page. */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Draws a soft, rotated elliptical radial gradient cloud (no hard edges, no straight lines).
 * Layering 4–7 organic ellipses creates natural atmospheric color fields matching the reference.
 */
function drawOrganicLobe(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: {
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    angleDeg?: number;
    rgb: string;
    alpha: number;
  }
) {
  ctx.save();
  ctx.translate(opts.cx * w, opts.cy * h);
  if (opts.angleDeg) {
    ctx.rotate((opts.angleDeg * Math.PI) / 180);
  }
  const rx = Math.max(1, opts.rx * w);
  const ry = Math.max(1, opts.ry * w);
  ctx.scale(1, ry / rx);

  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  grad.addColorStop(0, `rgba(${opts.rgb}, ${opts.alpha.toFixed(3)})`);
  grad.addColorStop(0.32, `rgba(${opts.rgb}, ${(opts.alpha * 0.72).toFixed(3)})`);
  grad.addColorStop(0.65, `rgba(${opts.rgb}, ${(opts.alpha * 0.28).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${opts.rgb}, 0)`);

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/**
 * Draws a silky organic cloud cluster built from irregular overlapping radial lobes
 * so it looks like a soft airbrushed watercolor mist rather than straight diagonal bands.
 */
function drawOrganicCloud(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  lobes: Array<{
    cx: number;
    cy: number;
    rx: number;
    ry: number;
    angleDeg?: number;
    rgb: string;
    alpha: number;
  }>
) {
  ctx.save();
  try {
    if ('filter' in ctx) {
      ctx.filter = 'blur(18px)';
    }
  } catch {
    // Fallback if canvas filter unsupported
  }
  for (const lobe of lobes) {
    drawOrganicLobe(ctx, w, h, lobe);
  }
  ctx.restore();
}

/**
 * Draws a curved, 3D-warped dot-mesh arc (halftone geodesic net) nestled in corners
 * matching the delicate woven dot spheres visible across the reference PDF pages.
 */
function drawCurvedDotMesh(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: {
    cx: number;
    cy: number;
    radiusFrac: number;
    rgb: string;
    alpha: number;
    rings?: number;
    angleStart?: number;
    angleEnd?: number;
    warpPhase?: number;
    dotScale?: number;
  }
) {
  const x0 = opts.cx * w;
  const y0 = opts.cy * h;
  const R = opts.radiusFrac * w;
  const rings = opts.rings ?? 15;
  const a0 = opts.angleStart ?? 0;
  const a1 = opts.angleEnd ?? Math.PI * 2;
  const isFullCircle = Math.abs(a1 - a0) >= Math.PI * 2 - 0.01;
  const phase = opts.warpPhase ?? 0.4;
  const dotScale = opts.dotScale ?? 1;

  ctx.save();
  for (let ri = 1; ri <= rings; ri++) {
    const t = ri / rings;
    // Slight curved spacing mimics latitude bands on a draped mesh sphere
    const baseRadius = R * Math.sin(t * (Math.PI * 0.5));
    const count = Math.max(8, Math.round((isFullCircle ? 32 : 20) * (0.35 + t * 0.9)));
    const step = (a1 - a0) / (isFullCircle ? count : Math.max(1, count - 1));

    for (let i = 0; i < count; i++) {
      const ang = a0 + i * step;
      // Organic ripple warp so rows form curved arcs instead of rigid straight grids
      const swirl = 0.08 * Math.sin(ang * 2 + phase + t * 2.2);
      const r = baseRadius * (1 + swirl);
      const twist = ang + t * 0.18 * Math.cos(ang + phase);
      const px = x0 + Math.cos(twist) * r;
      const py = y0 + Math.sin(twist) * r;

      if (px < -10 || px > w + 10 || py < -10 || py > h + 10) continue;

      const edgeFade = Math.sin(Math.min(1, t) * Math.PI * 0.92);
      const localAlpha = opts.alpha * (0.28 + 0.72 * edgeFade);
      const dotR = (0.65 + (1 - t * 0.45) * 1.15) * dotScale;

      ctx.fillStyle = `rgba(${opts.rgb}, ${localAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Adds subtle matte editorial paper grain noise across the canvas (stronger on colored clouds,
 * very delicate on light background) to mirror the tactile texture of the reference report.
 */
function applySubtleFilmGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  seed: number,
  strength = 10
) {
  try {
    const img = ctx.getImageData(0, 0, w, h);
    const data = img.data;
    const rng = makeRng(seed);
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      // Apply slightly richer grain inside tinted gradient clouds, whisper-light on plain #F2F2F2
      const distFromBase = Math.abs(r - 242) + Math.abs(g - 242) + Math.abs(b - 242);
      const cloudBoost = distFromBase > 10 ? 1.0 : 0.36;
      const n = (rng() - 0.5) * 2 * strength * cloudBoost;
      data[i] = Math.max(0, Math.min(255, r + n));
      data[i + 1] = Math.max(0, Math.min(255, g + n));
      data[i + 2] = Math.max(0, Math.min(255, b + n));
    }
    ctx.putImageData(img, 0, 0);
  } catch {
    // Skip grain cleanly if getImageData fails
  }
}

function paintBackdrop(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  variant: PdfBackdropVariant
) {
  if (variant === 'cover') {
    // Matches Ref Page 1: dramatic organic navy-teal-orchid mist blooming across center-lower area
    drawOrganicCloud(ctx, w, h, [
      { cx: 0.16, cy: 0.62, rx: 0.52, ry: 0.34, angleDeg: -22, rgb: NAVY_RGB, alpha: 0.52 },
      { cx: 0.38, cy: 0.72, rx: 0.48, ry: 0.30, angleDeg: 18, rgb: SLATE_RGB, alpha: 0.44 },
      { cx: 0.72, cy: 0.58, rx: 0.48, ry: 0.28, angleDeg: -28, rgb: TEAL_RGB, alpha: 0.46 },
      { cx: 0.54, cy: 0.86, rx: 0.52, ry: 0.28, angleDeg: 14, rgb: PURPLE_RGB, alpha: 0.32 },
      { cx: 0.14, cy: 0.90, rx: 0.44, ry: 0.26, angleDeg: -10, rgb: AQUA_SOFT_RGB, alpha: 0.38 },
      { cx: 0.92, cy: 0.42, rx: 0.36, ry: 0.24, angleDeg: 35, rgb: LAV_SOFT_RGB, alpha: 0.34 },
      { cx: 0.88, cy: 0.76, rx: 0.38, ry: 0.24, angleDeg: -18, rgb: NAVY_RGB, alpha: 0.22 },
      // Soft air-pocket highlight in top half so cover title stays ultra-crisp
      { cx: 0.30, cy: 0.22, rx: 0.52, ry: 0.36, angleDeg: 0, rgb: '242, 242, 242', alpha: 0.88 },
    ]);
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.96,
      cy: 0.10,
      radiusFrac: 0.26,
      rgb: '112, 124, 140',
      alpha: 0.30,
      rings: 15,
      warpPhase: 0.7,
    });
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.04,
      cy: 0.88,
      radiusFrac: 0.24,
      rgb: '255, 255, 255',
      alpha: 0.32,
      rings: 14,
      warpPhase: 2.1,
    });
    applySubtleFilmGrain(ctx, w, h, 101, 10.5);
    return;
  }

  if (variant === 'toc') {
    // Matches Ref Page 2: soft orchid-aqua bloom hugging upper-right + gentle slate corner mesh
    drawOrganicCloud(ctx, w, h, [
      { cx: 0.94, cy: 0.06, rx: 0.38, ry: 0.24, angleDeg: 28, rgb: PURPLE_RGB, alpha: 0.30 },
      { cx: 0.78, cy: 0.08, rx: 0.34, ry: 0.22, angleDeg: -18, rgb: TEAL_RGB, alpha: 0.28 },
      { cx: 0.98, cy: 0.22, rx: 0.28, ry: 0.18, angleDeg: 40, rgb: SLATE_RGB, alpha: 0.18 },
      { cx: 0.04, cy: 0.94, rx: 0.36, ry: 0.22, angleDeg: -22, rgb: AQUA_SOFT_RGB, alpha: 0.24 },
      { cx: 0.18, cy: 0.98, rx: 0.26, ry: 0.18, angleDeg: 15, rgb: LAV_SOFT_RGB, alpha: 0.20 },
    ]);
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.02,
      cy: 0.74,
      radiusFrac: 0.21,
      rgb: '115, 126, 142',
      alpha: 0.26,
      rings: 14,
      warpPhase: 1.2,
    });
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.97,
      cy: 0.92,
      radiusFrac: 0.19,
      rgb: NAVY_RGB,
      alpha: 0.14,
      rings: 12,
      warpPhase: 2.6,
    });
    applySubtleFilmGrain(ctx, w, h, 202, 8.5);
    return;
  }

  if (variant === 'profile') {
    // Matches Ref Page 3: delicate purple top-right corner & blooming teal-purple bottom-left corner
    drawOrganicCloud(ctx, w, h, [
      { cx: 0.96, cy: 0.08, rx: 0.34, ry: 0.22, angleDeg: -15, rgb: LAV_SOFT_RGB, alpha: 0.26 },
      { cx: 0.94, cy: 0.18, rx: 0.26, ry: 0.18, angleDeg: 30, rgb: AQUA_SOFT_RGB, alpha: 0.18 },
      { cx: 0.06, cy: 0.92, rx: 0.42, ry: 0.26, angleDeg: 22, rgb: TEAL_RGB, alpha: 0.30 },
      { cx: 0.24, cy: 0.98, rx: 0.34, ry: 0.22, angleDeg: -14, rgb: PURPLE_RGB, alpha: 0.24 },
      { cx: 0.02, cy: 0.78, rx: 0.28, ry: 0.18, angleDeg: -38, rgb: NAVY_RGB, alpha: 0.18 },
    ]);
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.92,
      cy: 0.03,
      radiusFrac: 0.24,
      rgb: '115, 126, 142',
      alpha: 0.28,
      rings: 15,
      warpPhase: 0.9,
    });
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.05,
      cy: 0.95,
      radiusFrac: 0.21,
      rgb: '255, 255, 255',
      alpha: 0.28,
      rings: 13,
      warpPhase: 3.1,
    });
    applySubtleFilmGrain(ctx, w, h, 303, 8.5);
    return;
  }

  if (variant === 'summary') {
    // Matches Ref Page 4/7: airy corner clouds keeping progress bars & formula crisp
    drawOrganicCloud(ctx, w, h, [
      { cx: 0.96, cy: 0.10, rx: 0.36, ry: 0.24, angleDeg: -24, rgb: TEAL_RGB, alpha: 0.26 },
      { cx: 0.84, cy: 0.02, rx: 0.28, ry: 0.18, angleDeg: 18, rgb: SLATE_RGB, alpha: 0.18 },
      { cx: 0.04, cy: 0.90, rx: 0.38, ry: 0.24, angleDeg: 28, rgb: PURPLE_RGB, alpha: 0.24 },
      { cx: 0.20, cy: 0.98, rx: 0.30, ry: 0.20, angleDeg: -10, rgb: NAVY_RGB, alpha: 0.14 },
      { cx: 0.96, cy: 0.94, rx: 0.32, ry: 0.22, angleDeg: 15, rgb: AQUA_SOFT_RGB, alpha: 0.22 },
    ]);
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.96,
      cy: 0.05,
      radiusFrac: 0.20,
      rgb: '115, 126, 142',
      alpha: 0.24,
      rings: 13,
      warpPhase: 1.8,
    });
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.03,
      cy: 0.94,
      radiusFrac: 0.18,
      rgb: PURPLE_RGB,
      alpha: 0.16,
      rings: 11,
      warpPhase: 2.9,
    });
    applySubtleFilmGrain(ctx, w, h, 404, 8.5);
    return;
  }

  if (variant === 'aspects') {
    // Matches Ref Page 6/9: soft steel-teal upper-right & orchid lower-right haze
    drawOrganicCloud(ctx, w, h, [
      { cx: 0.92, cy: 0.04, rx: 0.36, ry: 0.22, angleDeg: -20, rgb: SLATE_RGB, alpha: 0.25 },
      { cx: 0.98, cy: 0.18, rx: 0.26, ry: 0.18, angleDeg: 34, rgb: TEAL_RGB, alpha: 0.22 },
      { cx: 0.90, cy: 0.94, rx: 0.42, ry: 0.26, angleDeg: -16, rgb: PURPLE_RGB, alpha: 0.26 },
      { cx: 0.72, cy: 0.99, rx: 0.30, ry: 0.18, angleDeg: 22, rgb: LAV_SOFT_RGB, alpha: 0.22 },
      { cx: 0.04, cy: 0.92, rx: 0.34, ry: 0.22, angleDeg: 24, rgb: AQUA_SOFT_RGB, alpha: 0.22 },
    ]);
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.88,
      cy: 0.02,
      radiusFrac: 0.22,
      rgb: '115, 126, 142',
      alpha: 0.24,
      rings: 14,
      warpPhase: 0.5,
    });
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.04,
      cy: 0.96,
      radiusFrac: 0.19,
      rgb: NAVY_RGB,
      alpha: 0.16,
      rings: 12,
      warpPhase: 1.6,
    });
    applySubtleFilmGrain(ctx, w, h, 505, 8.5);
    return;
  }

  if (variant === 'messages') {
    // Airy organic washes strictly in outer corners so 2-column anonymous messages read effortlessly
    drawOrganicCloud(ctx, w, h, [
      { cx: 0.97, cy: 0.06, rx: 0.32, ry: 0.20, angleDeg: 18, rgb: LAV_SOFT_RGB, alpha: 0.22 },
      { cx: 0.03, cy: 0.96, rx: 0.32, ry: 0.20, angleDeg: -22, rgb: AQUA_SOFT_RGB, alpha: 0.22 },
      { cx: 0.96, cy: 0.94, rx: 0.28, ry: 0.18, angleDeg: 12, rgb: SLATE_RGB, alpha: 0.14 },
    ]);
    drawCurvedDotMesh(ctx, w, h, {
      cx: 0.97,
      cy: 0.94,
      radiusFrac: 0.20,
      rgb: '115, 126, 142',
      alpha: 0.24,
      rings: 13,
      warpPhase: 2.3,
    });
    applySubtleFilmGrain(ctx, w, h, 606, 7.5);
    return;
  }

  // closing: Matches Ref Page 10 ("Thank You!") — bold organic mist upper-right + soft left-middle dot mesh
  drawOrganicCloud(ctx, w, h, [
    { cx: 0.72, cy: 0.18, rx: 0.50, ry: 0.30, angleDeg: -24, rgb: NAVY_RGB, alpha: 0.48 },
    { cx: 0.92, cy: 0.08, rx: 0.46, ry: 0.28, angleDeg: 16, rgb: PURPLE_RGB, alpha: 0.46 },
    { cx: 0.44, cy: 0.28, rx: 0.44, ry: 0.26, angleDeg: 28, rgb: TEAL_RGB, alpha: 0.38 },
    { cx: 0.86, cy: 0.36, rx: 0.40, ry: 0.24, angleDeg: -14, rgb: LAV_SOFT_RGB, alpha: 0.34 },
    { cx: 0.22, cy: 0.10, rx: 0.36, ry: 0.22, angleDeg: -32, rgb: SLATE_RGB, alpha: 0.24 },
    { cx: 0.56, cy: 0.42, rx: 0.34, ry: 0.20, angleDeg: 10, rgb: AQUA_SOFT_RGB, alpha: 0.28 },
    // Clean breathing zone lower-left for "Terima Kasih!" & contact grid
    { cx: 0.32, cy: 0.78, rx: 0.56, ry: 0.36, angleDeg: 0, rgb: '242, 242, 242', alpha: 0.92 },
  ]);
  drawCurvedDotMesh(ctx, w, h, {
    cx: 0.18,
    cy: 0.46,
    radiusFrac: 0.22,
    rgb: '115, 126, 142',
    alpha: 0.28,
    rings: 15,
    warpPhase: 1.4,
  });
  drawCurvedDotMesh(ctx, w, h, {
    cx: 0.93,
    cy: 0.10,
    radiusFrac: 0.21,
    rgb: '255, 255, 255',
    alpha: 0.30,
    rings: 13,
    warpPhase: 0.3,
  });
  applySubtleFilmGrain(ctx, w, h, 707, 10.5);
}

// Bumped version tag so cached old backdrops regenerate cleanly
const backdropCache = new Map<string, string>();
const CACHE_VER = 'v3_organic';

export function getPdfBackdropDataUrl(variant: PdfBackdropVariant): string | null {
  if (typeof document === 'undefined') return null;
  const key = `${CACHE_VER}_${variant}`;
  const cached = backdropCache.get(key);
  if (cached) return cached;

  try {
    const width = 714;
    const height = 1010;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = BASE_BG;
    ctx.fillRect(0, 0, width, height);

    paintBackdrop(ctx, width, height, variant);

    // JPEG 0.74 keeps grained organic pages compact (~45-68 KB each, ~380 KB total << 3 MB)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.74);
    backdropCache.set(key, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

export function getAllPdfBackdrops(): Partial<Record<PdfBackdropVariant, string>> {
  const variants: PdfBackdropVariant[] = [
    'cover',
    'toc',
    'profile',
    'summary',
    'aspects',
    'messages',
    'closing',
  ];
  const out: Partial<Record<PdfBackdropVariant, string>> = {};
  for (const v of variants) {
    const url = getPdfBackdropDataUrl(v);
    if (url) out[v] = url;
  }
  return out;
}
