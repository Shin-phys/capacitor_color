// 回路の正解を計算する（生徒の答え合わせ用）。電位は起電力 E を 1、電気容量は C を 1 とする。
// 前提: 十分に時間がたち、どの抵抗にも電流が流れていない。
import { group, partAt } from './circuit.js';

/** 図の部品がどの「かたまり」につながっているかを調べる */
export function wireUp(c, fig) {
  const at = p => partAt(c, p.x, p.y, true);
  return {
    caps: fig.caps.map(k => ({ name: k.name, top: at(k.top.at), bottom: at(k.bottom.at) })),
    plus: at(fig.bat.plus), minus: at(fig.bat.minus),
    res: c.edits.filter(e => e.type === 'resistor').map(e => {
      const y = (e.y0 + e.y1) / 2; // 横向きの抵抗
      return [at({ x: e.x0 - 6, y }), at({ x: e.x1 + 6, y })];
    }),
  };
}

/**
 * 今のスイッチの状態での電位と電荷を求める。
 * before: 操作前の各コンデンサーの上の極板の電荷
 * 戻り値 node(かたまり番号) → { g:グループ番号, v:電位, kind:'zero'|'emf'|'viaR'|'free' }, q:操作後の上の極板の電荷
 */
export function solve(c, net, cap, before) {
  const g = group(c).color;
  const up = new Map();
  const root = i => { while (up.has(i)) i = up.get(i); return i; };
  for (const [a, b] of net.res) if (root(g[a]) !== root(g[b])) up.set(root(g[a]), root(g[b]));
  const cls = part => root(g[part]);

  const known = new Map([[cls(net.minus), 0], [cls(net.plus), 1]]);
  const free = [];
  for (const k of net.caps) for (const p of [cls(k.top), cls(k.bottom)]) {
    if (!known.has(p) && !free.includes(p)) free.push(p);
  }
  // 孤立部分ごとに Σ C(自分−相手) = 操作前の電荷の合計
  const M = free.map(() => new Array(free.length + 1).fill(0));
  net.caps.forEach((k, i) => {
    for (const [me, you, s] of [[cls(k.top), cls(k.bottom), 1], [cls(k.bottom), cls(k.top), -1]]) {
      const r = free.indexOf(me);
      if (r < 0) continue;
      M[r][free.length] += s * before[i];
      if (me === you) continue;
      M[r][r] += cap[i];
      if (known.has(you)) M[r][free.length] += cap[i] * known.get(you);
      else M[r][free.indexOf(you)] -= cap[i];
    }
  });
  const x = gauss(M);
  const v = part => (known.has(cls(part)) ? known.get(cls(part)) : x[free.indexOf(cls(part))]);
  const kind = part => {
    if (free.includes(cls(part))) return 'free';
    if (g[part] === g[net.minus]) return 'zero';
    if (g[part] === g[net.plus]) return 'emf';
    return 'viaR';
  };
  return {
    node: part => ({ g: g[part], v: v(part), kind: kind(part) }),
    q: net.caps.map((k, i) => cap[i] * (v(k.top) - v(k.bottom))),
  };
}

function gauss(M) {
  const n = M.length;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = M[r][i] / M[i][i];
      for (let k = i; k <= n; k++) M[r][k] -= f * M[i][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** 0.75 → [3, 4] */
export function fraction(v) {
  for (let d = 1; d <= 200; d++) {
    const n = Math.round(v * d);
    if (Math.abs(v * d - n) < 1e-6) return [n, d];
  }
  return [v, 1];
}

/** 分数＋文字の表記。text(0.75,'E') → '3E/4' */
export function text(v, unit) {
  const [n, d] = fraction(v);
  if (!n) return '0';
  const a = Math.abs(n) === 1 ? '' : Math.abs(n);
  return `${n < 0 ? '−' : ''}${a}${unit}${d > 1 ? '/' + d : ''}`;
}
