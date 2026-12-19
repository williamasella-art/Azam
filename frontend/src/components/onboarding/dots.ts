/**
 * Shapes for the onboarding particle field. Every scene is a list of dots; the same particles fly
 * from one scene's shape to the next. Pure functions on the JS thread (no native drawing library).
 */

/** Dot colour/size groups, drawn as one SVG path each. */
export const GROUPS = [
  { color: 'rgba(170,205,240,0.38)', width: 2.2 }, // 0 star
  { color: '#D6E7F7', width: 3.4 },               // 1 ink
  { color: '#F5C86A', width: 3.8 },               // 2 gold
  { color: '#FF5C6C', width: 3.8 },               // 3 red
  { color: '#4ADE80', width: 3.8 },               // 4 green
  { color: '#F5C86A', width: 6.5 },               // 5 big gold
  { color: 'rgba(214,231,247,0.22)', width: 3.4 },// 6 faint
  { color: '#FF9F43', width: 3.8 },               // 7 orange
] as const;
export const G = { star: 0, ink: 1, gold: 2, red: 3, green: 4, big: 5, faint: 6, orange: 7, hidden: -1 } as const;
/** Idle motion once a dot has arrived. */
export const M = { still: 0, orbit: 1, pulse: 2, swirl: 3, star: 4 } as const;

export type Dot = { x: number; y: number; g: number; g2?: number; at?: number; m?: number };
export type Layout = { dots: Dot[]; cx: number; cy: number; spin?: number; span?: number; speed?: number; dur?: number; stagger?: number };
/** Flat arrays sent to the UI thread. */
export type Payload = {
  n: number; tx: number[]; ty: number[]; g: number[]; g2: number[]; at: number[]; m: number[]; d: number[]; k: number[];
  cx: number; cy: number; spin: number; span: number; speed: number; dur: number;
};

/** Deterministic noise in [0, 1). */
export const rnd = (i: number, salt = 0) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };

/** Fills the scene up to n particles: unused ones become drifting stars that keep their place. */
export function toPayload(layout: Layout, n: number, w: number, h: number): Payload {
  const p: Payload = { n, tx: [], ty: [], g: [], g2: [], at: [], m: [], d: [], k: [], cx: layout.cx, cy: layout.cy,
    spin: layout.spin ?? 0.12, span: layout.span ?? 90, speed: layout.speed ?? 26, dur: layout.dur ?? 1100 };
  const stagger = layout.stagger ?? 520;
  for (let i = 0; i < n; i += 1) {
    const dot = layout.dots[i];
    const star = !dot;
    p.tx.push(star ? rnd(i, 1) * w : dot.x);
    p.ty.push(star ? rnd(i, 2) * h : dot.y);
    p.g.push(star ? G.star : dot.g);
    p.g2.push(star ? G.star : dot.g2 ?? dot.g);
    p.at.push(star ? -1 : dot.at ?? -1);
    p.m.push(star ? M.star : dot.m ?? M.still);
    p.d.push(rnd(i, 3) * stagger);
    p.k.push((rnd(i, 4) - 0.5) * 90);
  }
  return p;
}

/** Evenly packed disc (sunflower), optionally hollow so a number fits in the middle. */
export function disc(cx: number, cy: number, r: number, n: number, g: number | ((k: number) => number), hole = 0): Dot[] {
  const out: Dot[] = [];
  for (let k = 0; k < n; k += 1) {
    const rad = Math.sqrt(hole * hole + (r * r - hole * hole) * ((k + 0.5) / n));
    const a = k * 2.399963;
    out.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad, g: typeof g === 'function' ? g(k) : g });
  }
  return out;
}

export function ring(cx: number, cy: number, r: number, n: number, g: number, extra: Partial<Dot> = {}, start = -Math.PI / 2): Dot[] {
  return Array.from({ length: n }, (_, k) => {
    const a = start + (k / n) * Math.PI * 2;
    return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, g, ...extra };
  });
}

export function line(x1: number, y1: number, x2: number, y2: number, step: number, g: number): Dot[] {
  const len = Math.hypot(x2 - x1, y2 - y1); const n = Math.max(2, Math.round(len / step));
  return Array.from({ length: n + 1 }, (_, k) => ({ x: x1 + ((x2 - x1) * k) / n, y: y1 + ((y2 - y1) * k) / n, g }));
}

/** Dotted outline of a rounded rectangle (the phone frames). */
export function roundRect(x: number, y: number, w: number, h: number, r: number, step: number, g: number): Dot[] {
  const straight = [w - 2 * r, h - 2 * r, w - 2 * r, h - 2 * r];
  const total = 2 * (w + h - 4 * r) + 2 * Math.PI * r;
  const n = Math.round(total / step); const out: Dot[] = [];
  for (let k = 0; k < n; k += 1) {
    let s = (k / n) * total;
    // Walk: top edge, top-right arc, right edge, bottom-right arc, bottom, bottom-left arc, left, top-left arc.
    const corners = [[x + w - r, y + r, -Math.PI / 2], [x + w - r, y + h - r, 0], [x + r, y + h - r, Math.PI / 2], [x + r, y + r, Math.PI]] as const;
    const starts = [[x + r, y, 1, 0], [x + w, y + r, 0, 1], [x + w - r, y + h, -1, 0], [x, y + h - r, 0, -1]] as const;
    for (let side = 0; side < 4; side += 1) {
      if (s <= straight[side]) { const [sx, sy, dx, dy] = starts[side]; out.push({ x: sx + dx * s, y: sy + dy * s, g }); s = -1; break; }
      s -= straight[side];
      const arc = (Math.PI / 2) * r;
      if (s <= arc) { const [ax, ay, a0] = corners[side]; const a = a0 + s / r; out.push({ x: ax + Math.cos(a) * r, y: ay + Math.sin(a) * r, g }); s = -1; break; }
      s -= arc;
    }
  }
  return out;
}

/** Halftone fill of a shape given as an inside test in a w×h box, tuned to about `target` dots. */
export function fill(x0: number, y0: number, w: number, h: number, target: number, inside: (u: number, v: number) => number): Dot[] {
  let step = Math.sqrt((w * h) / (target * 0.866));
  let best: Dot[] = [];
  for (let tries = 0; tries < 14; tries += 1) {
    const out: Dot[] = [];
    const rowH = step * 0.866;
    for (let r = 0, y = y0 + rowH / 2; y < y0 + h; r += 1, y += rowH) {
      for (let x = x0 + (r % 2 ? step : step / 2); x < x0 + w; x += step) {
        const g = inside((x - x0) / w, (y - y0) / h);
        if (g >= 0) out.push({ x, y, g });
      }
    }
    best = out;
    if (out.length > target * 1.04) step *= 1.05; else if (out.length < target * 0.86) step *= 0.95; else break;
  }
  return best.slice(0, Math.round(target * 1.04));
}

const pointInPoly = (u: number, v: number, poly: number[][]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i]; const [xj, yj] = poly[j];
    if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const starPoly = (cx: number, cy: number, r: number) => Array.from({ length: 10 }, (_, k) => {
  const a = -Math.PI / 2 + (k * Math.PI) / 5; const rr = k % 2 ? r * 0.42 : r;
  return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
});

/** Azam's mark: a crescent with a star (normalised box). */
export function markTest(main: number, accent: number) {
  const star = starPoly(0.66, 0.36, 0.13);
  return (u: number, v: number) => {
    if (pointInPoly(u, v, star)) return accent;
    const inBig = (u - 0.47) ** 2 + (v - 0.5) ** 2 <= 0.36 ** 2;
    const inCut = (u - 0.6) ** 2 + (v - 0.43) ** 2 <= 0.3 ** 2;
    return inBig && !inCut ? main : -1;
  };
}

/** Mosque silhouette: onion dome, base, two minarets, door left open. */
export function mosqueTest(main: number, accent = main) {
  return (u: number, v: number) => {
    const door = (v > 0.78 && Math.abs(u - 0.5) < 0.075) || ((u - 0.5) / 0.075) ** 2 + ((v - 0.78) / 0.08) ** 2 <= 1;
    if (door) return -1;
    if (v >= 0.6 && v <= 0.96 && u >= 0.17 && u <= 0.83) return main;
    if (((u - 0.5) / 0.26) ** 2 + ((v - 0.46) / 0.18) ** 2 <= 1 && v <= 0.62) return main;
    if (v >= 0.16 && v <= 0.3 && Math.abs(u - 0.5) <= (v - 0.16) * 0.95) return main;
    if (v >= 0.06 && v <= 0.16 && Math.abs(u - 0.5) < 0.016) return accent;
    for (const mx of [0.07, 0.93]) {
      if (v >= 0.3 && v <= 0.96 && Math.abs(u - mx) <= 0.045) return main;
      if (v >= 0.18 && v < 0.3 && Math.abs(u - mx) <= (v - 0.18) * 0.38) return accent;
    }
    return -1;
  };
}

/** Shield with Azam's mark inside. */
export function shieldTest(edge: number, body: number, mark: number) {
  const outer = (u: number, v: number, s: number) => {
    const uu = 0.5 + (u - 0.5) / s; const vv = 0.52 + (v - 0.52) / s;
    if (vv < 0.1 - 0.06 * (1 - ((uu - 0.5) * 2) ** 2)) return false;
    if (vv <= 0.5) return Math.abs(uu - 0.5) <= 0.42;
    const t = (vv - 0.5) / 0.46;
    return t <= 1 && Math.abs(uu - 0.5) <= 0.42 * Math.sqrt(Math.max(0, 1 - t * t));
  };
  const inner = markTest(mark, mark);
  return (u: number, v: number) => {
    if (!outer(u, v, 1)) return -1;
    if (!outer(u, v, 0.86)) return edge;
    const m = inner(0.5 + (u - 0.5) / 0.5, 0.5 + (v - 0.47) / 0.5);
    return m >= 0 ? m : body;
  };
}

/** Prayer mat: border band, mihrab arch, a lamp, fringe outside. */
export function matTest(edge: number, arch: number, body: number) {
  return (u: number, v: number) => {
    if (u < 0 || u > 1 || v < 0 || v > 1) return -1;
    if (u < 0.09 || u > 0.91 || v < 0.06 || v > 0.94) return edge;
    const archR = 0.27; const cy = 0.38;
    const onSides = v >= cy && v <= 0.84 && (Math.abs(u - 0.23) < 0.035 || Math.abs(u - 0.77) < 0.035);
    const onTop = v < cy && Math.abs(Math.hypot((u - 0.5) * 1, (v - cy) * 1.4) - archR) < 0.035;
    const onBase = Math.abs(v - 0.84) < 0.025 && u > 0.2 && u < 0.8;
    if (onSides || onTop || onBase) return arch;
    if (Math.hypot(u - 0.5, (v - 0.42) * 1.2) < 0.06) return G.big;
    return body;
  };
}

/** Teardrop flame for "Day 1". */
export function flameTest() {
  return (u: number, v: number) => {
    const cx = 0.5 + Math.sin(v * 5) * 0.025;
    let half: number;
    if (v >= 0.6) { const t = (v - 0.6) / 0.34; half = t > 1 ? -1 : 0.34 * Math.sqrt(1 - t * t); }
    else { const t = (v - 0.04) / 0.56; half = t < 0 ? -1 : 0.34 * Math.pow(t, 1.35); }
    const dx = Math.abs(u - cx);
    if (half < 0 || dx > half) return -1;
    const depth = dx / Math.max(half, 0.001);
    if (v > 0.56 && depth < 0.5 && v < 0.88) return -1; // room for the "1"
    return depth > 0.62 ? G.orange : G.gold;
  };
}

/** One person: a head and a shoulder arc. */
export function person(x: number, y: number, s: number, head: number, body: number): Dot[] {
  const out: Dot[] = [{ x, y, g: head }];
  for (let k = 0; k < 5; k += 1) {
    const a = Math.PI + 0.35 + (k / 4) * (Math.PI - 0.7);
    out.push({ x: x + Math.cos(a) * s * 0.42, y: y + s * 0.62 + Math.sin(a) * s * 0.42, g: body });
  }
  return out;
}
