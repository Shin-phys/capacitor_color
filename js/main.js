import { toGray, binarize, closeGaps } from './binarize.js';
import { analyze, group, nearest, partAt, drawnClosed } from './circuit.js';
import { thicken, paint, letter, colorOf } from './view.js';
import { SAMPLES } from './samples.js';
import { createPractice } from './practice.js';

const LONG = 1200; // 解析する画像の長辺（px）
const $ = id => document.getElementById(id);
const cv = $('cv'), ctx = cv.getContext('2d', { willReadFrequently: true });

const TOOLS = [
  { id: 'view', name: '見る・操作', icon: 'M2 10C8 2 26 2 32 10C26 18 8 18 2 10M17 7a3 3 0 1 0 .1 0', hint: ['図のスイッチをタップすると切り替わります。'] },
  { id: 'switch', name: '開閉\nスイッチ', icon: 'M1 15H9M25 15H33M11 14L24 5', hint: ['スイッチの支点（レバーの根元）をタップ', '相手の接点をタップ'] },
  { id: 'switch2', name: '切替\nスイッチ', icon: 'M1 10H9M11 10L23 4M25 3H33M25 17H33', hint: ['スイッチの支点（レバーの根元）をタップ', '1つ目の接点（a）をタップ', '2つ目の接点（b）をタップ'] },
  { id: 'resistor', name: '抵抗', icon: 'M1 10H8M26 10H33M8 5H26V15H8Z', hint: ['抵抗の記号を、指でななめになぞって囲む'] },
  { id: 'join', name: 'つなぐ', icon: 'M1 10H12M22 10H33M14 10H20', hint: ['つなぎたい線の1か所目をタップ', '2か所目をタップ'] },
  { id: 'cut', name: '切る', icon: 'M1 10H12M22 10H33M14 3L20 17M20 3L14 17', hint: ['切りたいところをなぞる（白い円の部分が消えます）'] },
  { id: 'mark', name: '色の有無', icon: 'M17 3V17M11 5V3H23V5M3 17H9M25 17H31', hint: ['文字に付いた色を消す、または色のない導線に付ける：その部分をタップ'] },
];

let src = null;      // 元の写真（canvas）
let crop = null;     // 切り抜き中: {x0,y0,x1,y1}
let photo, gray, base, W, H;
let edits = [], c = null, result = null, fat = null;
let tool = 'view', draft = null, plain = false, message = '';
let mode = 'color', kept = null; // kept: 練習中に取っておく色分け側の図

/* ---------- 読み込みと切り抜き ---------- */
function toCanvas(img, w, h, scale, sx = 0, sy = 0) {
  const k = document.createElement('canvas');
  k.width = Math.round(w * scale); k.height = Math.round(h * scale);
  const g = k.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, k.width, k.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, w, h, 0, 0, k.width, k.height);
  return k;
}

async function loadImage(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

$('file').addEventListener('change', async ev => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  const url = URL.createObjectURL(f);
  try {
    const img = await loadImage(url);
    const w = img.naturalWidth, h = img.naturalHeight;
    src = toCanvas(img, w, h, Math.min(1, 3600 / Math.max(w, h)));
    startCrop();
  } catch {
    message = 'この画像は開けませんでした。JPEGかPNGの写真でもう一度試してください。';
    showHint();
  }
  URL.revokeObjectURL(url);
});

function startCrop() {
  if (mode === 'practice') { kept = null; showMode('color'); }
  const w = src.width, h = src.height;
  crop = { x0: w * 0.06, y0: h * 0.06, x1: w * 0.94, y1: h * 0.94 };
  $('cropBar').hidden = false; $('work').hidden = true;
  cv.width = w; cv.height = h;
  cv.classList.add('edit');
  message = '';
  drawCrop(); showHint();
  scrollTo({ top: 0 });
}

function drawCrop() {
  const s = cv.width / cv.clientWidth, { x0, y0, x1, y1 } = crop;
  ctx.globalAlpha = 1;
  ctx.drawImage(src, 0, 0);
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.beginPath(); ctx.rect(0, 0, cv.width, cv.height); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.fill('evenodd');
  ctx.strokeStyle = '#ffd400'; ctx.lineWidth = 3 * s; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  ctx.fillStyle = '#ffd400';
  for (const x of [x0, x1]) for (const y of [y0, y1]) { ctx.beginPath(); ctx.arc(x, y, 11 * s, 0, 7); ctx.fill(); }
}

$('turn').addEventListener('click', () => {
  const k = document.createElement('canvas');
  k.width = src.height; k.height = src.width;
  const g = k.getContext('2d');
  g.translate(k.width, 0); g.rotate(Math.PI / 2); g.drawImage(src, 0, 0);
  src = k; startCrop();
});

$('cropOk').addEventListener('click', () => {
  const w = crop.x1 - crop.x0, h = crop.y1 - crop.y0;
  open(toCanvas(src, w, h, LONG / Math.max(w, h), crop.x0, crop.y0), []);
});

function open(canvas, list) {
  crop = null; photo = canvas; W = canvas.width; H = canvas.height;
  gray = toGray(canvas.getContext('2d').getImageData(0, 0, W, H).data, W, H);
  edits = list;
  $('cropBar').hidden = true; $('work').hidden = mode === 'practice';
  cv.width = W; cv.height = H;
  $('ratio').value = 80; $('gap').value = 0;
  setTool('view');
  rebase();
}

/* ---------- 解析 ---------- */
function rebase() {
  base = closeGaps(binarize(gray, W, H, $('ratio').value / 100), W, H, +$('gap').value);
  recompute();
}
function recompute() {
  c = analyze(base, W, H, edits);
  fat = thicken(c, 2);
  regroup();
}
function regroup() {
  result = group(c);
  showNodes(); showSwitches(); showHint(); draw();
  $('undo').disabled = $('clear').disabled = !edits.length;
}
const draw = () => (mode === 'practice' ? practice.draw() : crop ? drawCrop() : c && paint(ctx, { photo, c, result, fat, edits, draft, plain }));

/* ---------- 表示 ---------- */
function showNodes() {
  const used = [...new Set(result.color.filter(k => k >= 0))].sort((a, b) => a - b);
  $('nodes').replaceChildren(...used.slice(0, 20).map(k => {
    const b = document.createElement('b');
    b.textContent = letter(k); b.style.background = colorOf(k);
    return b;
  }), Object.assign(document.createElement('span'), { textContent: `等電位の部分は ${result.groups} か所` }));
}

function showSwitches() {
  const list = edits.filter(e => e.type === 'switch');
  $('switches').replaceChildren(...list.map((e, n) => {
    const row = document.createElement('div'); row.className = 'sw';
    const name = document.createElement('span'); name.textContent = `スイッチ${n + 1}`;
    const seg = document.createElement('div'); seg.className = 'seg'; seg.role = 'group';
    seg.ariaLabel = name.textContent;
    const opts = e.pts.length === 2 ? [[-1, '開く'], [0, '閉じる']] : [[0, 'a側'], [-1, '中立'], [1, 'b側']];
    seg.append(...opts.map(([v, t]) => {
      const b = document.createElement('button');
      b.textContent = t; b.ariaPressed = String(e.state === v);
      b.addEventListener('click', () => { e.state = v; regroup(); });
      return b;
    }));
    row.append(name, seg);
    return row;
  }));
}

function showHint() {
  if (mode === 'practice') return;
  const t = TOOLS.find(q => q.id === tool);
  let s = crop ? '角の丸を動かして、回路図だけを囲んでください。問題文や図番号は外します。'
    : message || t.hint[draft?.pts?.length || 0];
  let warn = !!message;
  if (!message && !crop && tool === 'view') {
    if (!result?.groups) { s = '導線が見つかりません。「線の拾いやすさ」を右へ動かすか、回路図だけを大きく囲み直してください。'; warn = true; }
    else if (result.groups > 10) { s = '色が10種類を超え、同じ色が別の部分にも使われています。文字に色が付いていれば「色の有無」で消してください。'; warn = true; }
    else if (!edits.some(e => e.type === 'switch')) s = '色分けできました。スイッチがあれば「開閉スイッチ」か「切替スイッチ」で登録してください。';
  }
  $('hint').textContent = s;
  $('hint').classList.toggle('warn', warn);
}

$('tools').append(...TOOLS.map(t => {
  const b = document.createElement('button');
  b.id = 'tool-' + t.id;
  b.innerHTML = `<svg viewBox="0 0 34 20" aria-hidden="true"><path d="${t.icon}"/></svg>${t.name}`;
  b.addEventListener('click', () => {
    setTool(t.id); draw();
    if (cv.getBoundingClientRect().top < 0) cv.scrollIntoView({ block: 'start' });
  });
  return b;
}));
function setTool(id) {
  tool = id; draft = null; message = ''; plain = false;
  $('plain').ariaPressed = 'false';
  for (const t of TOOLS) $('tool-' + t.id).ariaPressed = String(t.id === id);
  cv.classList.toggle('edit', id !== 'view');
  showHint();
}

/* ---------- 図の上での操作 ---------- */
const pos = ev => {
  const r = cv.getBoundingClientRect();
  return { x: (ev.clientX - r.left - 1) * cv.width / cv.clientWidth, y: (ev.clientY - r.top - 1) * cv.height / cv.clientHeight };
};
let drag = null;

cv.addEventListener('pointerdown', ev => {
  const p = pos(ev);
  if (crop) {
    cv.setPointerCapture(ev.pointerId);
    const kx = Math.abs(p.x - crop.x0) < Math.abs(p.x - crop.x1) ? 'x0' : 'x1';
    const ky = Math.abs(p.y - crop.y0) < Math.abs(p.y - crop.y1) ? 'y0' : 'y1';
    drag = { kx, ky, dx: crop[kx] - p.x, dy: crop[ky] - p.y };
    return;
  }
  if (!c) return;
  if (tool === 'cut') {
    cv.setPointerCapture(ev.pointerId);
    draft = { stroke: [p], r: 7 * W / cv.clientWidth }; draw();
  } else if (tool === 'resistor') {
    cv.setPointerCapture(ev.pointerId);
    drag = p; draft = { rect: { x0: p.x, y0: p.y, x1: p.x, y1: p.y } };
  }
});

cv.addEventListener('pointermove', ev => {
  const p = pos(ev);
  if (crop && drag) {
    const m = 60, fit = (v, a, b) => Math.min(b, Math.max(a, v));
    const x = p.x + drag.dx, y = p.y + drag.dy;
    crop[drag.kx] = drag.kx === 'x0' ? fit(x, 0, crop.x1 - m) : fit(x, crop.x0 + m, cv.width);
    crop[drag.ky] = drag.ky === 'y0' ? fit(y, 0, crop.y1 - m) : fit(y, crop.y0 + m, cv.height);
    drawCrop();
  } else if (draft?.stroke) {
    draft.stroke.push(p); draw();
  } else if (draft?.rect) {
    draft.rect = { x0: Math.min(drag.x, p.x), y0: Math.min(drag.y, p.y), x1: Math.max(drag.x, p.x), y1: Math.max(drag.y, p.y) };
    draw();
  }
});

cv.addEventListener('pointerup', ev => {
  const p = pos(ev);
  if (mode === 'practice') { practice.tap(p); return; }
  if (crop) { drag = null; return; }
  if (!c) return;
  message = '';
  if (draft?.stroke) {
    add({ type: 'cut', pts: draft.stroke, r: draft.r });
  } else if (draft?.rect) {
    const r = draft.rect;
    if (r.x1 - r.x0 < 12 || r.y1 - r.y0 < 12) { draft = null; draw(); return; }
    add({ type: 'resistor', ...r });
  } else tap(p);
});
cv.addEventListener('pointercancel', () => { drag = null; if (!crop && c) { draft = null; draw(); } });

function add(e) { draft = null; edits.push(e); recompute(); }

function tap(p) {
  if (tool === 'view') {
    const near = 34 * W / cv.clientWidth;
    let best = null, bd = near;
    for (const e of edits) {
      if (e.type !== 'switch') continue;
      for (const q of e.pts) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = e; } }
    }
    if (!best) return;
    best.state = best.pts.length === 2 ? (best.state < 0 ? 0 : -1) : (best.state === 0 ? 1 : 0);
    regroup();
    return;
  }
  if (tool === 'mark') {
    if (partAt(c, p.x, p.y, false) >= 0) add({ type: 'mark', x: p.x, y: p.y });
    return;
  }
  const q = nearest(c, p.x, p.y, true);
  if (!q) { message = '近くに導線がありません。線の上をタップしてください。'; showHint(); return; }
  const pts = [...(draft?.pts || []), q];
  const need = tool === 'switch2' ? 3 : 2;
  if (pts.length > 1 && pts.slice(0, -1).some(a => Math.hypot(a.x - q.x, a.y - q.y) < 10)) {
    message = '同じ場所です。もう一方の点をタップしてください。'; showHint(); return;
  }
  draft = { pts };
  if (pts.length < need) { showHint(); draw(); return; }
  if (tool === 'join') { add({ type: 'join', a: pts[0], b: pts[1] }); return; }
  const drawn = pts.slice(1).findIndex(b => drawnClosed(c, pts[0], b));
  add({ type: 'switch', pts, drawn, state: drawn });
  setTool('view'); draw();
}

$('undo').addEventListener('click', () => {
  if (draft?.pts) draft = null; else edits.pop();
  message = ''; recompute();
});
$('clear').addEventListener('click', () => { edits = []; draft = null; message = ''; recompute(); });
$('plain').addEventListener('click', () => { plain = !plain; $('plain').ariaPressed = String(plain); draw(); });
$('ratio').addEventListener('change', rebase);
$('gap').addEventListener('change', rebase);

/* ---------- 見本 ---------- */
async function openSample(s) {
  const img = await loadImage(s.file);
  const k = LONG / Math.max(img.naturalWidth, img.naturalHeight);
  const at = p => ({ x: p[0] * k, y: p[1] * k });
  const canvas = toCanvas(img, img.naturalWidth, img.naturalHeight, k);
  open(canvas, []);
  if (s.rect) edits.push({ type: 'resistor', x0: s.rect[0] * k, y0: s.rect[1] * k, x1: s.rect[2] * k, y1: s.rect[3] * k });
  for (const pts of s.sw) edits.push({ type: 'switch', state: -1, drawn: -1, pts: pts.map(p => { const q = at(p); return nearest(c, q.x, q.y, true) || q; }) });
  recompute();
  return scaled(s, k);
}

/** 見本の座標を、解析用に拡大した画像の座標に直す */
function scaled(s, k) {
  const at = p => ({ x: p[0] * k, y: p[1] * k });
  const side = q => ({ at: at(q.at), a: at(q.a), b: at(q.b) });
  return {
    caps: s.caps.map(c => ({ name: c.name, top: side(c.top), bottom: side(c.bottom) })),
    bat: { plus: at(s.bat.plus), minus: at(s.bat.minus) },
  };
}
$('samples').append(...SAMPLES.map(s => {
  const b = document.createElement('button');
  b.className = 'btn'; b.textContent = s.name;
  b.addEventListener('click', () => { openSample(s); scrollTo({ top: 0 }); });
  return b;
}));

/* ---------- 色分け／問題を解く の切り替え ---------- */
const practice = createPractice({
  now: () => ({ c, photo, fat, edits, ctx }),
  load: i => openSample(SAMPLES[i]),
}, $('practice'));

function showMode(m) {
  mode = m;
  document.body.classList.toggle('solving', m === 'practice');
  $('practice').hidden = $('hint').hidden = false;
  $(m === 'practice' ? 'hint' : 'practice').hidden = true;
  $('mode-color').ariaPressed = String(m === 'color');
  $('mode-practice').ariaPressed = String(m === 'practice');
}

$('mode-practice').addEventListener('click', async () => {
  if (mode === 'practice') return;
  kept = { photo, edits, cropping: !!crop, ratio: $('ratio').value, gap: $('gap').value };
  showMode('practice');
  await practice.start(practice.current);
  $('work').hidden = true;
});
$('mode-color').addEventListener('click', () => {
  if (mode === 'color') return;
  showMode('color');
  const k = kept; kept = null;
  open(k.photo, k.edits);
  $('ratio').value = k.ratio; $('gap').value = k.gap;
  rebase();
  if (k.cropping) startCrop();
});

const ro = new ResizeObserver(() => draw());
ro.observe(cv);
if (!src) openSample(SAMPLES[0]);
