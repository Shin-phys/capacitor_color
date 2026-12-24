// 白黒画像 → 「つながった導線のかたまり」→ スイッチの状態に応じたグループ分け。
//
// edits（修正の記録）の種類
//   {type:'cut',    pts:[{x,y}...], r}      線を切る
//   {type:'resistor', x0,y0,x1,y1}          囲んだ部分を抵抗とみなし、両端を分ける
//   {type:'join',   a:{x,y}, b:{x,y}}       2点をつなぐ
//   {type:'mark',   x, y}                   色を付ける／付けないを反転
//   {type:'switch', pts:[支点, 接点a, (接点b)], state, drawn}
//        state: -1=どこにもつながない, 0=接点a, 1=接点b
//        drawn: 図の中で最初から閉じて描かれている接点の番号（なければ -1）

export function analyze(baseInk, w, h, edits) {
  const ink = baseInk.slice();
  for (const e of edits) {
    if (e.type === 'cut') cutStroke(ink, w, h, e.pts, e.r);
    if (e.type === 'resistor') eachInRect(w, h, e, i => { ink[i] = 0; });
    if (e.type === 'switch' && e.drawn >= 0) cutMiddle(ink, w, h, e.pts[0], e.pts[e.drawn + 1]);
  }
  const { label, parts } = labelParts(ink, w, h);
  const big = Math.max(w, h) * 0.075;
  for (const p of parts) {
    const size = Math.max(p.x1 - p.x0, p.y1 - p.y0);
    const onEdge = p.x0 <= 1 || p.y0 <= 1 || p.x1 >= w - 2 || p.y1 >= h - 2;
    p.wire = size >= big && !onEdge; // 小さいかたまりは文字とみなす
  }
  const c = { w, h, ink, label, parts, edits };
  for (const e of edits) {
    if (e.type !== 'mark') continue;
    const id = partAt(c, e.x, e.y, false);
    if (id >= 0) parts[id].wire = !parts[id].wire;
  }
  for (const e of edits) if (e.type === 'switch') e.lever = findLever(c, e);
  placeAnchors(c);
  c.links = edits.filter(e => e.type === 'join')
    .map(e => [partAt(c, e.a.x, e.a.y, true), partAt(c, e.b.x, e.b.y, true)]);
  c.ends = new Map(edits.filter(e => e.type === 'switch')
    .map(e => [e, e.pts.map(p => partAt(c, p.x, p.y, true))]));
  return c;
}

/** スイッチの状態を反映し、各かたまりに色番号を割り当てる。戻り値: {color:[], groups:n} */
export function group(c) {
  const n = c.parts.length;
  const fixed = finder(n);
  for (const [a, b] of c.links) if (a >= 0 && b >= 0) fixed.join(a, b);

  // 全スイッチを開いたときの色を先に決める（開閉しても色がなるべく変わらないように）
  const area = new Map();
  c.parts.forEach((p, i) => {
    if (p.wire) area.set(fixed.root(i), (area.get(fixed.root(i)) || 0) + p.area);
  });
  const order = [...area.keys()].sort((a, b) => area.get(b) - area.get(a));
  const rank = new Map(order.map((r, k) => [r, k]));

  const now = finder(n);
  for (let i = 0; i < n; i++) now.join(i, fixed.root(i));
  for (const [e, ends] of c.ends) {
    if (e.state < 0) continue;
    const a = ends[0], b = ends[e.state + 1];
    if (a >= 0 && b >= 0) now.join(a, b);
  }
  const best = new Map();
  for (const r of order) {
    const g = now.root(r);
    if (!best.has(g)) best.set(g, rank.get(r));
  }
  const color = c.parts.map((p, i) => (p.wire ? best.get(now.root(i)) : -1));
  return { color, groups: new Set(color.filter(k => k >= 0)).size };
}

/** (x,y) に最も近いかたまりの番号。wireOnly なら導線だけを探す */
export function partAt(c, x, y, wireOnly) {
  const p = nearest(c, x, y, wireOnly);
  return p ? c.label[p.y * c.w + p.x] : -1;
}

/** タップ位置を最寄りの線に吸い付ける */
export function nearest(c, x, y, wireOnly) {
  const R = Math.round(Math.max(c.w, c.h) * 0.035);
  let best = null, bd = R * R + 1;
  x = Math.round(x); y = Math.round(y);
  for (let yy = Math.max(0, y - R); yy <= Math.min(c.h - 1, y + R); yy++) {
    for (let xx = Math.max(0, x - R); xx <= Math.min(c.w - 1, x + R); xx++) {
      const l = c.label[yy * c.w + xx];
      if (l < 0 || (wireOnly && !c.parts[l].wire)) continue;
      const d = (xx - x) ** 2 + (yy - y) ** 2;
      if (d < bd) { bd = d; best = { x: xx, y: yy }; }
    }
  }
  return best;
}

/** 支点と接点の間がすでに線で結ばれて描かれているか */
export function drawnClosed(c, a, b) {
  const la = partAt(c, a.x, a.y, true), lb = partAt(c, b.x, b.y, true);
  if (la < 0 || la !== lb) return false;
  const d = Math.hypot(b.x - a.x, b.y - a.y), half = bandHalf(d);
  const nx = -(b.y - a.y) / d, ny = (b.x - a.x) / d;
  let hit = 0;
  const N = 24;
  for (let k = 0; k < N; k++) {
    const t = 0.2 + 0.6 * k / (N - 1);
    for (let s = -half; s <= half; s++) {
      const x = Math.round(a.x + (b.x - a.x) * t + nx * s);
      const y = Math.round(a.y + (b.y - a.y) * t + ny * s);
      if (c.label[y * c.w + x] === la) { hit++; break; }
    }
  }
  return hit >= N * 0.9;
}

const bandHalf = d => Math.max(4, d * 0.14);

function cutMiddle(ink, w, h, a, b) {
  const at = t => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  cutStroke(ink, w, h, [at(0.35), at(0.65)], bandHalf(Math.hypot(b.x - a.x, b.y - a.y)));
}

function cutStroke(ink, w, h, pts, r) {
  const dot = (cx, cy) => {
    for (let y = Math.max(0, Math.ceil(cy - r)); y <= Math.min(h - 1, cy + r); y++)
      for (let x = Math.max(0, Math.ceil(cx - r)); x <= Math.min(w - 1, cx + r); x++)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) ink[y * w + x] = 0;
  };
  dot(pts[0].x, pts[0].y);
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, r / 3));
    for (let i = 1; i <= n; i++) dot(a.x + (b.x - a.x) * i / n, a.y + (b.y - a.y) * i / n);
  }
}

function eachInRect(w, h, e, f) {
  for (let y = Math.max(0, Math.round(e.y0)); y <= Math.min(h - 1, e.y1); y++)
    for (let x = Math.max(0, Math.round(e.x0)); x <= Math.min(w - 1, e.x1); x++) f(y * w + x);
}

/** 8方向につながった画素をひとかたまりとして番号を付ける */
function labelParts(ink, w, h) {
  const label = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  const parts = [];
  for (let s = 0; s < ink.length; s++) {
    if (!ink[s] || label[s] !== -1) continue;
    const id = parts.length;
    const p = { area: 0, x0: w, y0: h, x1: 0, y1: 0 };
    let top = 0;
    stack[top++] = s; label[s] = id;
    while (top) {
      const i = stack[--top], x = i % w, y = (i / w) | 0;
      p.area++;
      if (x < p.x0) p.x0 = x; if (x > p.x1) p.x1 = x;
      if (y < p.y0) p.y0 = y; if (y > p.y1) p.y1 = y;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
          const j = yy * w + xx;
          if (ink[j] && label[j] === -1) { label[j] = id; stack[top++] = j; }
        }
    }
    parts.push(p);
  }
  // 数画素のごみは捨てる
  const min = Math.max(6, (Math.max(w, h) / 200) ** 2);
  const map = []; const kept = [];
  parts.forEach((p, i) => { map[i] = p.area >= min ? kept.push(p) - 1 : -1; });
  for (let i = 0; i < label.length; i++) if (label[i] >= 0) label[i] = map[label[i]];
  return { label, parts: kept };
}

/** 番号（1, 2…）を置く場所: ほかの線・文字・スイッチから離れた線上の点。同程度なら中心寄り */
function placeAnchors(c) {
  const { w, h, label, parts, edits } = c;
  const room = Math.round(Math.max(w, h) * 0.05), step = 3;
  const avoid = edits.flatMap(e => (e.type === 'switch' ? e.pts : []));
  const lever = new Set(edits.flatMap(e => e.lever || []));
  const spots = parts.map(() => []);
  for (let i = 0; i < label.length; i++) {
    if (label[i] >= 0 && parts[label[i]].wire && !lever.has(i)) spots[label[i]].push(i);
  }
  parts.forEach((p, id) => {
    p.anchor = null;
    const cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2;
    const size = Math.hypot(p.x1 - p.x0, p.y1 - p.y0) || 1;
    const skip = Math.max(1, Math.floor(spots[id].length / 150));
    let best = -Infinity;
    for (let k = 0; k < spots[id].length; k += skip) {
      const x = spots[id][k] % w, y = (spots[id][k] / w) | 0;
      let free = room;
      for (const q of avoid) free = Math.min(free, Math.hypot(q.x - x, q.y - y));
      for (let yy = Math.max(0, y - room); yy <= Math.min(h - 1, y + room); yy += step)
        for (let xx = Math.max(0, x - room); xx <= Math.min(w - 1, x + room); xx += step) {
          const l = label[yy * w + xx];
          if (l >= 0 && l !== id) free = Math.min(free, Math.hypot(xx - x, yy - y));
        }
      const score = free / room - 0.4 * Math.hypot(x - cx, y - cy) / size;
      if (score > best) { best = score; p.anchor = { x, y }; }
    }
  });
}

/** 開いた状態で描かれたスイッチのレバー（支点から出て行き止まりの短い線）を探す */
function findLever(c, e) {
  const P = e.pts[0], id = partAt(c, P.x, P.y, true);
  if (id < 0) return [];
  const d = Math.max(...e.pts.slice(1).map(q => Math.hypot(q.x - P.x, q.y - P.y)));
  const far = d * 1.35, near = d * 0.2;
  const seen = new Set();
  // 接点のある向き。支点から反対側へのびる短い導線をレバーと間違えないために使う
  const mx = e.pts.slice(1).reduce((t, q) => t + q.x - P.x, 0), my = e.pts.slice(1).reduce((t, q) => t + q.y - P.y, 0);
  const ml = Math.hypot(mx, my) || 1;
  let out = [], best = 0.3;
  const dist = i => Math.hypot(i % c.w - P.x, ((i / c.w) | 0) - P.y);
  for (let y = Math.max(0, Math.floor(P.y - far)); y <= Math.min(c.h - 1, P.y + far); y++)
    for (let x = Math.max(0, Math.floor(P.x - far)); x <= Math.min(c.w - 1, P.x + far); x++) {
      const s = y * c.w + x;
      if (c.label[s] !== id || seen.has(s) || dist(s) <= near || dist(s) > far) continue;
      const list = [s]; seen.add(s);
      let leaves = false, reach = 0;
      for (let k = 0; k < list.length; k++) {
        const i = list[k], xx = i % c.w;
        reach = Math.max(reach, dist(i));
        for (const j of [i - 1, i + 1, i - c.w, i + c.w, i - c.w - 1, i - c.w + 1, i + c.w - 1, i + c.w + 1]) {
          if (j < 0 || j >= c.label.length || Math.abs(j % c.w - xx) > 1) continue;
          if (c.label[j] !== id || seen.has(j) || dist(j) <= near) continue;
          if (dist(j) > far) { leaves = true; continue; }
          seen.add(j); list.push(j);
        }
      }
      if (leaves || reach < d * 0.5) continue;
      let cos = 0;
      for (const i of list) cos += ((i % c.w - P.x) * mx + (((i / c.w) | 0) - P.y) * my) / (dist(i) * ml);
      cos /= list.length;
      if (cos > best) { best = cos; out = list; }
    }
  return out;
}

function finder(n) {
  const up = Array.from({ length: n }, (_, i) => i);
  const root = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  return { root, join: (a, b) => { up[root(a)] = root(b); } };
}
