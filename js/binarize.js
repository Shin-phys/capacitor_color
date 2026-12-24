// 写真 → 白黒（インク=1）の変換。影やむらに強いよう、周囲の明るさとの比で判定する。

/** RGBA → 明るさ(0-255) */
export function toGray(rgba, w, h) {
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) {
    g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  }
  return g;
}

/** 周囲の平均より暗い画素をインクとみなす。ratio が大きいほど薄い線も拾う */
export function binarize(gray, w, h, ratio) {
  const W = w + 1;
  const sum = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x];
      sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row;
    }
  }
  const r = Math.round(Math.max(w, h) / 28);
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const s = sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0];
      const mean = s / ((x1 - x0) * (y1 - y0));
      if (gray[y * w + x] < mean * ratio && mean - gray[y * w + x] > 12) ink[y * w + x] = 1;
    }
  }
  return ink;
}

/** かすれた線の小さな切れ目をふさぐ（n 画素ふくらませてから n 画素やせさせる） */
export function closeGaps(ink, w, h, n) {
  if (!n) return ink;
  let a = ink;
  for (let k = 0; k < n; k++) a = morph(a, w, h, 1);
  for (let k = 0; k < n; k++) a = morph(a, w, h, 0);
  for (let i = 0; i < a.length; i++) if (ink[i]) a[i] = 1;
  return a;
}

function morph(a, w, h, v) {
  const b = a.slice();
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (a[i] === v) continue;
      if (a[i - 1] === v || a[i + 1] === v || a[i - w] === v || a[i + w] === v) b[i] = v;
    }
  }
  return b;
}
