// Layout math for the big screen. Everything is computed from the stage size, so packet
// paths always end exactly on the computer they are for.

export type Pt = { x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };

export type Geo = {
  W: number;
  H: number;
  L: number; // width of the left column that holds the AI
  ai: Pt; // center of the AI node
  aiD: number; // its diameter
  anchor: Pt; // where packets leave the AI
  tiles: Rect[];
  narrow: boolean;
  latest: number; // how many recent requests fit under the AI
};

const ASPECT = 1.6; // screenshots are about 16:10

export function computeGeo(W: number, H: number, n: number): Geo {
  const narrow = W < 760;
  const L = narrow ? 0 : Math.round(Math.min(380, Math.max(230, W * 0.21)));
  const pad = narrow ? 12 : 24;
  const x0 = narrow ? pad : L + Math.round(Math.min(72, Math.max(32, W * 0.035)));
  const y0 = pad;
  const GW = Math.max(120, W - x0 - pad);
  const GH = Math.max(120, H - y0 - pad);
  const g = n > 16 ? 10 : n > 6 ? 14 : 22;

  let bestCols = 1;
  let bestW = 0;
  for (let cols = 1; cols <= Math.max(1, n); cols++) {
    const rows = Math.max(1, Math.ceil(n / cols));
    const cellW = (GW - (cols - 1) * g) / cols;
    const cellH = (GH - (rows - 1) * g) / rows;
    const tw = Math.min(cellW, cellH * ASPECT);
    if (tw > bestW) {
      bestW = tw;
      bestCols = cols;
    }
  }
  const tw = Math.floor(Math.min(bestW, n <= 1 ? 780 : 640));
  const th = Math.floor(tw / ASPECT);
  const cols = bestCols;
  const rows = Math.max(1, Math.ceil(n / cols));
  const totalW = cols * tw + (cols - 1) * g;
  const totalH = rows * th + (rows - 1) * g;
  const ox = x0 + (GW - totalW) / 2;
  const oy = y0 + (GH - totalH) / 2;

  const tiles: Rect[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const inRow = r === rows - 1 ? n - r * cols : cols;
    const shift = ((cols - inRow) * (tw + g)) / 2;
    tiles.push({ x: Math.round(ox + shift + c * (tw + g)), y: Math.round(oy + r * (th + g)), w: tw, h: th });
  }

  const aiD = narrow ? 0 : Math.round(Math.min(176, Math.max(108, L * 0.5)));
  const ai = { x: Math.round(L / 2), y: narrow ? -40 : Math.round(Math.max(aiD / 2 + 16, H * 0.33)) };
  const anchor = narrow ? { x: Math.round(W / 2), y: -8 } : { x: ai.x + aiD / 2, y: ai.y };

  // The AI block ends with its name, a short line and the burst caption. The list of
  // recent requests sits at the bottom of the column and only shows the rows that fit.
  const textPx = Math.min(17, Math.max(12, W * 0.0095));
  const rowH = textPx * 1.375 * 2 + 8;
  const aiBottom = ai.y + aiD / 2 + 130;
  const room = H - Math.max(12, Math.min(28, H * 0.02)) - 30 - aiBottom - 12;
  const latest = narrow ? 0 : Math.max(0, Math.min(5, Math.floor(room / rowH)));
  return { W, H, L, ai, aiD, anchor, tiles, narrow, latest };
}

export type Curve = { a: Pt; c1: Pt; c2: Pt; b: Pt };

// Leaves and arrives horizontally, like a cable.
export function curve(a: Pt, b: Pt): Curve {
  const dx = b.x - a.x;
  return { a, b, c1: { x: a.x + dx * 0.5, y: a.y }, c2: { x: b.x - dx * 0.4, y: b.y } };
}

export function pointAt(cv: Curve, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * cv.a.x + b * cv.c1.x + c * cv.c2.x + d * cv.b.x,
    y: a * cv.a.y + b * cv.c1.y + c * cv.c2.y + d * cv.b.y,
  };
}

export function pathD(cv: Curve): string {
  const f = (n: number) => n.toFixed(1);
  return `M${f(cv.a.x)},${f(cv.a.y)} C${f(cv.c1.x)},${f(cv.c1.y)} ${f(cv.c2.x)},${f(cv.c2.y)} ${f(cv.b.x)},${f(cv.b.y)}`;
}
