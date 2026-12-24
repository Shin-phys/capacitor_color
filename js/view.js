// 画面への描画
export const COLORS = ['#d81e2c', '#0a5cff', '#00883f', '#e87400', '#8a2be2',
  '#0097a7', '#e0399a', '#8a5a2b', '#6f7f00', '#223a8f'];
export const letter = k => String(k + 1); // 電位 E や容量 C と紛れないよう数字にする
export const colorOf = k => COLORS[k % COLORS.length];
const rgb = COLORS.map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)));

/** 線を少し太らせた番号地図を作る（見やすさのため） */
export function thicken(c, n) {
  let a = c.label;
  const { w, h } = c;
  for (let k = 0; k < n; k++) {
    const b = a.slice();
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (a[i] >= 0) continue;
        for (const j of [i - 1, i + 1, i - w, i + w])
          if (a[j] >= 0 && c.parts[a[j]].wire) { b[i] = a[j]; break; }
      }
    a = b;
  }
  return a;
}

export function paint(ctx, st) {
  const { photo, c, result, fat, edits, draft, plain, labels, glow = [], marks = [] } = st;
  const { w, h } = c;
  const s = w / Math.max(1, ctx.canvas.clientWidth); // 画面1pxあたりの画像px
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = plain ? 1 : 0.38;
  ctx.drawImage(photo, 0, 0);
  ctx.globalAlpha = 1;
  if (plain) return;
  for (const g of glow) line(ctx, g.a, g.b, '#ffd400', 9 * s); // 選んだ極板

  const im = ctx.getImageData(0, 0, w, h), d = im.data;
  for (let i = 0; i < fat.length; i++) {
    if (fat[i] < 0) continue;
    const k = result.color[fat[i]];
    if (k < 0) continue;
    const q = rgb[k % rgb.length];
    d[i * 4] = q[0]; d[i * 4 + 1] = q[1]; d[i * 4 + 2] = q[2];
  }
  // 閉じたスイッチでは、図に描かれている開いたレバーを薄くする
  for (const e of edits) {
    if (e.type !== 'switch' || e.state < 0) continue;
    for (const i of e.lever || [])
      for (const j of [i, i - 1, i + 1, i - w, i + w, i - 2, i + 2, i - 2 * w, i + 2 * w])
        d[j * 4] = d[j * 4 + 1] = d[j * 4 + 2] = 222;
  }
  ctx.putImageData(im, 0, 0);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const e of edits) {
    if (e.type === 'join') {
      const i = c.links[edits.filter(q => q.type === 'join').indexOf(e)][0];
      line(ctx, e.a, e.b, i >= 0 ? colorOf(result.color[i]) : '#777', 4 * s);
    }
    if (e.type === 'resistor') {
      ctx.setLineDash([5 * s, 4 * s]);
      ctx.strokeStyle = '#333'; ctx.lineWidth = 1.5 * s;
      ctx.strokeRect(e.x0, e.y0, e.x1 - e.x0, e.y1 - e.y0);
      ctx.setLineDash([]);
    }
  }
  for (const e of edits) if (e.type === 'switch') drawSwitch(ctx, st, e, s);
  c.parts.forEach((p, i) => {
    const k = result.color[i];
    if (p.wire && k >= 0) badge(ctx, p.anchor, labels ? labels[k] : letter(k), colorOf(k), s);
  });
  ctx.setLineDash([5 * s, 4 * s]);
  for (const p of marks) {
    ctx.beginPath(); ctx.arc(p.x, p.y, 19 * s, 0, 7);
    ctx.strokeStyle = '#111'; ctx.lineWidth = 3 * s; ctx.stroke();
  }
  ctx.setLineDash([]);
  if (draft) drawDraft(ctx, draft, s);
}

function drawSwitch(ctx, { c, result }, e, s) {
  const [P, ...Q] = e.pts;
  const id = c.ends.get(e)[0];
  const col = id >= 0 && result.color[id] >= 0 ? colorOf(result.color[id]) : '#777';
  if (e.state >= 0) line(ctx, P, Q[e.state], col, 5 * s);
  else if (!e.lever?.length) { // 図が閉じて描かれていた場合は、開いたレバーを描き足す
    const a = -0.55, dx = Q[0].x - P.x, dy = Q[0].y - P.y;
    line(ctx, P, { x: P.x + dx * Math.cos(a) - dy * Math.sin(a), y: P.y + dx * Math.sin(a) + dy * Math.cos(a) }, col, 4 * s);
  }
  for (const p of e.pts) ring(ctx, p, 5 * s, 2 * s);
}

function drawDraft(ctx, f, s) {
  for (const p of f.pts || []) ring(ctx, p, 8 * s, 3 * s);
  if (f.rect) {
    ctx.strokeStyle = '#111'; ctx.lineWidth = 2 * s;
    ctx.strokeRect(f.rect.x0, f.rect.y0, f.rect.x1 - f.rect.x0, f.rect.y1 - f.rect.y0);
  }
  if (f.stroke) {
    ctx.globalAlpha = 0.85;
    f.stroke.forEach((p, i) => line(ctx, f.stroke[i - 1] || p, p, '#fff', f.r * 2));
    ctx.globalAlpha = 1;
    const p = f.stroke.at(-1);
    ctx.beginPath(); ctx.arc(p.x, p.y, f.r, 0, 7);
    ctx.strokeStyle = '#111'; ctx.lineWidth = 1.5 * s; ctx.stroke();
  }
}

function line(ctx, a, b, col, wd) {
  ctx.strokeStyle = col; ctx.lineWidth = wd;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
}
function ring(ctx, p, r, wd) {
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7);
  ctx.fillStyle = '#fff'; ctx.fill();
  ctx.strokeStyle = '#111'; ctx.lineWidth = wd; ctx.stroke();
}
function badge(ctx, p, t, col, s) {
  ctx.font = `700 ${13 * s}px sans-serif`;
  const half = Math.max(10 * s, ctx.measureText(t).width / 2 + 6 * s);
  ctx.beginPath(); ctx.roundRect(p.x - half, p.y - 10 * s, half * 2, 20 * s, 10 * s);
  ctx.fillStyle = col; ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * s; ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(t, p.x, p.y + 0.5 * s);
}
