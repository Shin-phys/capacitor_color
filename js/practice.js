// 「問題を解く」モード。1操作につき 塗る → 電位 → 孤立部分 → 立式 → 解く の5手順。
// 答えは教えず、どこが違うかだけを返す。
import { partAt } from './circuit.js';
import { paint, colorOf, letter } from './view.js';
import { wireUp, solve, text } from './solver.js';
import { PROBLEMS } from './problems.js';

const STEPS = ['塗る', '電位', '孤立部分', '立式', '解く'];
const PALETTE = [0, 1, 2, 3, 4]; // 塗る色（view.js の COLORS の番号）
const SIDES = { top: '上', bottom: '下' };
const other = s => (s === 'top' ? 'bottom' : 'top');
const same = (a, b) => Math.abs(a - b) < 1e-6;

const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.flat().filter(k => k != null));
  return e;
};
/** 強調の帯が向かいの極板にかからないよう、外側へずらす */
const outward = ({ at, a, b }) => {
  const dx = (at.x - (a.x + b.x) / 2) * 0.55, dy = (at.y - (a.y + b.y) / 2) * 0.55;
  return { a: { x: a.x + dx, y: a.y + dy }, b: { x: b.x + dx, y: b.y + dy } };
};
const dot = k => { const b = el('b', { className: 'dot' }); b.style.background = colorOf(k); return b; };

export function createPractice(app, box) {
  let P, fig, net, n, step, brush;
  let paintOf;          // かたまり番号 → 塗った色
  let pot;              // 色 → 選んだ電位の文字
  let island, rows, ans; // 孤立部分の極板 / 式の欄 / 答え
  let truth, prev;      // 今の正解 / 1つ前の状態 {q, v, image}
  let marks = [], misses, solved;
  let note = null;      // {ok, text}

  const op = () => P.ops[n];
  const parts = () => app.now().c.parts.map((p, i) => (p.wire ? i : -1)).filter(i => i >= 0);
  const nodeOf = pl => net.caps[pl.i][pl.side];
  const plates = () => net.caps.flatMap((k, i) => ['top', 'bottom'].map(side => ({ i, side, key: i + side, name: `${k.name}の${SIDES[side]}` })));
  const potText = part => {
    const t = truth.node(part);
    return t.kind === 'free' ? op().v : t.v === 0 ? '0' : 'E';
  };

  async function start(k) {
    P = PROBLEMS[k];
    fig = await app.load(P.fig);
    net = wireUp(app.now().c, fig);
    n = 0; misses = STEPS.map(() => 0);
    paintOf = new Map(); brush = 0;
    prev = { q: net.caps.map(() => 0), v: null, image: null };
    begin();
  }

  function begin() {
    const sws = app.now().edits.filter(e => e.type === 'switch');
    op().sw.forEach((s, i) => { sws[i].state = s; });
    truth = solve(app.now().c, net, P.c, prev.q);
    step = 0; pot = {}; island = new Set(); rows = {}; ans = ['', '']; marks = []; note = null; solved = false;
    show();
  }

  /* ---------- 図 ---------- */
  function draw() {
    if (!P || !truth) return;
    const { c, photo, fat, edits, ctx } = app.now();
    const labels = {};
    if (step > 0) for (const i of parts()) {
      labels[paintOf.get(i)] = solved ? text(truth.node(i).v, 'E') : step > 1 ? potText(i) : pot[paintOf.get(i)] || '?';
    }
    const glow = step === 2 || step === 3
      ? plates().filter(p => island.has(p.key)).map(p => outward(fig.caps[p.i][p.side])) : [];
    paint(ctx, {
      photo, c, fat, edits, glow, labels: step > 0 ? labels : null,
      marks: marks.map(i => c.parts[i].anchor),
      result: { color: c.parts.map((p, i) => (paintOf.has(i) ? paintOf.get(i) : -1)) },
    });
  }

  function tap(p) {
    if (step !== 0) return;
    const i = partAt(app.now().c, p.x, p.y, true);
    if (i < 0) return;
    if (paintOf.get(i) === brush) paintOf.delete(i); else paintOf.set(i, brush);
    marks = []; note = null; show();
  }

  /* ---------- 答え合わせ ---------- */
  const no = (t, m = []) => { misses[step]++; marks = m; note = { ok: false, text: t }; show(); };
  const go = t => { step++; marks = []; note = { ok: true, text: t }; show(); scrollTo({ top: 0 }); };

  function check() {
    [checkPaint, checkPot, checkIsland, checkRows, checkAnswer][step]();
  }

  function checkPaint() {
    const all = parts(), blank = all.filter(i => !paintOf.has(i));
    if (blank.length) { marks = blank; note = { ok: false, text: 'まだ塗っていない導線があります（点線の丸）。' }; show(); return; }
    for (const a of all) for (const b of all) {
      if (a >= b) continue;
      const wire = truth.node(a).g === truth.node(b).g, col = paintOf.get(a) === paintOf.get(b);
      if (wire && !col) return no('点線の丸の2か所は、スイッチを通してつながっています。つながった導線は同じ電位です。', [a, b]);
      if (!wire && col) return no(whyApart(a, b), [a, b]);
    }
    go('正解。色の数だけ、異なる電位の候補があります。');
  }

  function whyApart(a, b) {
    const ga = truth.node(a).g, gb = truth.node(b).g;
    const joins = (p, q) => [p, q].map(i => truth.node(i).g).sort().join() === [ga, gb].sort().join();
    if (net.caps.some(k => joins(k.top, k.bottom))) return '点線の丸の2か所の間にはコンデンサーがあります。極板の間はつながっていません。';
    if (joins(net.plus, net.minus)) return '点線の丸の2か所は電池の両側です。電位が違います。';
    if (net.res.some(r => joins(...r))) return '点線の丸の2か所の間には抵抗があります。両端はいったん別の色にします。';
    return '点線の丸の2か所は、導線でつながっていません。';
  }

  function checkPot() {
    const used = usedColors();
    if (used.some(k => !pot[k])) { note = { ok: false, text: 'すべての色に電位を付けてください。' }; show(); return; }
    // 電池の両側 → 抵抗の先 → 未知の順に見る
    const order = { zero: 0, emf: 1, viaR: 2, free: 3 };
    for (const i of parts().sort((a, b) => order[truth.node(a).kind] - order[truth.node(b).kind])) {
      const t = truth.node(i), a = pot[paintOf.get(i)];
      if (a === potText(i)) continue;
      const why = {
        zero: '電池の−側につながる色を、基準の 0 とします。',
        emf: '電池の＋側は、−側より E だけ電位が高くなります。',
        viaR: '十分に時間がたつと、この抵抗に電流は流れません。電流が0なら、抵抗の両端の電位は等しくなります。',
        free: same(t.v, a === '0' ? 0 : a === 'E' ? 1 : NaN)
          ? `結果はその値になりますが、まだ分からないはずです。電池とつながっていない色なので、${op().v} とおいて式で確かめましょう。`
          : `この色は電池とつながっていません。電位はまだ分からないので ${op().v} とおきます。`,
      }[t.kind];
      return no(why, [i]);
    }
    go(`正解。未知の電位は ${op().v} の1つなので、式も1本あれば解けます。`);
  }

  function checkIsland() {
    const want = plates().filter(p => truth.node(nodeOf(p)).kind === 'free').map(p => p.key);
    const extra = [...island].filter(k => !want.includes(k)), lack = want.filter(k => !island.has(k));
    if (!island.size) { note = { ok: false, text: '極板を選んでください。' }; show(); return; }
    if (extra.length) return no('電池とつながっている極板が入っています。電池から電荷が出入りできるので、電気量は保存しません。');
    if (lack.length) return no(`選んだ極板は合っていますが、まだあります。${op().v} とおいた色を、端までたどってください。`);
    go('正解。ここは電荷の出入りがないので、電気量の合計は操作の前後で変わりません。');
  }

  const islandPlates = () => plates().filter(p => island.has(p.key));

  function checkRows() {
    const cells = [];
    for (const p of islandPlates()) {
      if (prev.v) cells.push([p, 'b']);
      cells.push([p, 'a']);
    }
    if (cells.some(([p, t]) => !rows[p.key + t]?.[0] || !rows[p.key + t]?.[1])) {
      note = { ok: false, text: 'すべての空欄を選んでください。' }; show(); return;
    }
    for (const [p, t] of cells) {
      const [x, y] = rows[p.key + t], me = nodeOf(p), you = net.caps[p.i][other(p.side)];
      const right = t === 'a' ? [potText(me), potText(you)] : [prev.v(me), prev.v(you)];
      if (x === right[0] && y === right[1]) continue;
      const when = t === 'a' ? '操作後' : '操作前';
      return no(x === right[1] && y === right[0]
        ? `${when}の「${p.name}の極板」：引く順番が逆です。自分の極板の電位から、相手の極板の電位を引きます。`
        : `${when}の「${p.name}の極板」：${x !== right[0] ? '自分' : '相手'}の極板の色と電位を、${t === 'a' ? '図' : '1つ前の図'}で確かめてください。`);
    }
    go('正解。式が立ちました。');
  }

  function checkAnswer() {
    const [a, b] = ans.map(Number);
    if (ans[0].trim() === '' || !Number.isFinite(a) || (ans[1].trim() !== '' && !(b > 0))) {
      note = { ok: false, text: '数字を入れてください。分母がないときは空欄のままで構いません。' }; show(); return;
    }
    const v = truth.node(nodeOf(islandPlates()[0])).v;
    if (!same(a / (ans[1].trim() === '' ? 1 : b), v)) return no(`値が違います。電気容量を代入し、${op().v} を含む項を左辺に、残りを右辺に集めてみましょう。`);
    solved = true; note = { ok: true, text: '正解！' }; marks = [];
    show();
  }

  function next() {
    draw();
    const t = truth;
    const byPart = new Map(parts().map(i => [i, text(t.node(i).v, 'E')]));
    prev = { q: t.q, v: part => byPart.get(part), image: app.now().ctx.canvas.toDataURL('image/jpeg', 0.8) };
    n++; begin(); scrollTo({ top: 0 });
  }

  /* ---------- 画面 ---------- */
  const usedColors = () => [...new Set(parts().map(i => paintOf.get(i)))].sort((a, b) => a - b);

  function choice(items, on, pick, label) {
    const g = el('div', { className: 'seg', role: 'group', ariaLabel: label });
    g.append(...items.map(t => el('button', { textContent: t, ariaPressed: String(t === on), onclick: () => pick(t) })));
    return g;
  }

  function select(key, slot, opts, label) {
    const s = el('select', { id: `f-${key}-${slot}`, ariaLabel: label });
    s.append(...['', ...opts].map(o => el('option', { value: o, textContent: o || '？' })));
    s.value = rows[key]?.[slot] || '';
    s.onchange = () => { (rows[key] ||= ['', ''])[slot] = s.value; note = null; showNote(); };
    return s;
  }

  function formRow(p, t, opts) {
    const k = p.key + t;
    return el('div', { className: 'eq' }, el('span', { textContent: `${p.name}：${net.caps[p.i].name}×(` }),
      select(k, 0, opts, `${p.name}の極板 自分の電位`), ' − ', select(k, 1, opts, `${p.name}の極板 相手の電位`), ')');
  }

  function equation() {
    const v = op().v;
    const term = (p, f) => `${net.caps[p.i].name}(${f(nodeOf(p))}−${f(net.caps[p.i][other(p.side)])})`;
    const left = islandPlates().map(p => term(p, potText)).join('＋');
    const right = prev.v ? islandPlates().map(p => term(p, prev.v)).join('＋') : '0';
    return el('div', { className: 'formula' }, el('p', { textContent: left }), el('p', { textContent: `＝ ${right}` }),
      el('p', { className: 'note', textContent: `左辺が操作後、右辺が操作前。未知数は ${v} だけです。` }));
  }

  const body = {
    0: () => [
      el('p', { textContent: n ? 'スイッチを動かしました。前の色が残っているので、変わった所だけ塗り直してください。' : '色を選び、図の導線をタップして塗ります。つながっている導線は同じ色、つながっていない導線は別の色にします。' }),
      el('div', { className: 'brushes' }, PALETTE.map(k => {
        const b = el('button', { textContent: letter(k), ariaLabel: `色${k + 1}`, ariaPressed: String(k === brush), onclick: () => { brush = k; show(); } });
        b.style.background = colorOf(k); return b;
      })),
    ],
    1: () => [
      el('p', { textContent: `電池の−側を 0 として、色ごとに電位を付けます。電池とつながっていない色は ${op().v} とおきます。` }),
      ...usedColors().map(k => el('div', { className: 'sw' }, dot(k), choice(['0', 'E', op().v], pot[k], t => { pot[k] = t; marks = []; note = null; show(); }, `色${k + 1}の電位`))),
    ],
    2: () => [
      el('p', { textContent: '電池から切り離され、電荷が出入りできない部分にある極板をすべて選びます。' }),
      el('div', { className: 'chips' }, plates().map(p => el('button', {
        className: 'btn', textContent: p.name, ariaPressed: String(island.has(p.key)),
        onclick: () => { island.has(p.key) ? island.delete(p.key) : island.add(p.key); note = null; show(); },
      }))),
    ],
    3: () => [
      el('p', { textContent: '極板の電荷は「電気容量×(自分の極板の電位−相手の極板の電位)」。孤立部分の合計が操作の前後で等しいとおきます。' }),
      el('h3', { textContent: '操作後' }),
      ...islandPlates().map(p => formRow(p, 'a', ['0', 'E', op().v])),
      el('h3', { textContent: '操作前' }),
      ...(prev.v
        ? [el('img', { src: prev.image, alt: '1つ前の状態の図。各色に電位が書いてある', className: 'prev' }),
          ...islandPlates().map(p => formRow(p, 'b', [...new Set(['0', 'E', ...parts().map(prev.v)])]))]
        : [el('p', { textContent: 'はじめ、どのコンデンサーにも電荷はなかったので、合計は 0。' })]),
    ],
    4: () => [
      equation(),
      solved ? null : el('div', { className: 'answer' }, `${op().v} ＝`,
        ...[0, 1].flatMap(i => [i ? '/' : null, el('input', {
          id: `ans${i}`, inputMode: 'numeric', autocomplete: 'off', value: ans[i], ariaLabel: i ? '分母' : '分子',
          oninput: ev => { ans[i] = ev.target.value; }, onkeydown: ev => { if (ev.key === 'Enter') check(); },
        })]), '× E'),
      solved ? result() : null,
    ],
  };

  function result() {
    return el('div', {},
      el('p', { className: 'formula', textContent: `${op().v} ＝ ${text(truth.node(nodeOf(islandPlates()[0])).v, 'E')}` }),
      el('ul', {}, net.caps.map((k, i) => {
        const q = truth.q[i];
        return el('li', { textContent: same(q, 0) ? `${k.name}：電荷 0` : `${k.name}：電荷 ${text(Math.abs(q), 'CE')}（${q > 0 ? '上' : '下'}の極板が＋）` });
      })),
      n + 1 < P.ops.length ? el('button', { id: 'nextOp', className: 'btn main wide', textContent: '次の操作へ', onclick: next }) : summary());
  }

  function summary() {
    const total = misses.reduce((a, b) => a + b, 0), worst = misses.indexOf(Math.max(...misses));
    return el('div', { className: 'summary' },
      el('h3', { textContent: `${P.title} 完了` }),
      el('p', { textContent: total ? `つまずいた回数：${misses.map((m, i) => (m ? `${STEPS[i]} ${m}回` : '')).filter(Boolean).join('、')}。次は「${STEPS[worst]}」に気を付けましょう。` : '一度も間違えずに解けました。' }),
      el('button', { className: 'btn', textContent: 'もう一度解く', onclick: () => start(PROBLEMS.indexOf(P)) }));
  }

  function showNote() {
    const p = box.querySelector('#judge');
    p.textContent = note?.text || '';
    p.className = note ? (note.ok ? 'ok' : 'ng') : '';
  }

  const judge = () => el('p', { id: 'judge', role: 'status' });

  function show() {
    const units = net.caps.map((k, i) => `${k.name}＝${P.c[i] === 1 ? '' : P.c[i]}C`).join('、');
    box.replaceChildren(...[
      el('div', { className: 'chips' }, PROBLEMS.map((q, k) => el('button', { className: 'btn', textContent: q.title, ariaPressed: String(q === P), onclick: () => start(k) }))),
      el('p', { className: 'ask' }, el('strong', { textContent: P.ops.length > 1 ? `操作${n + 1}　` : '' }), op().text),
      el('p', { className: 'note', textContent: `電池の起電力 E、${units}。${n ? '' : 'はじめ、どのコンデンサーにも電荷はない。'}` }),
      el('ol', { className: 'steps' }, STEPS.map((s, i) => el('li', { textContent: s, className: i < step || solved ? 'done' : i === step ? 'on' : '', ariaCurrent: i === step ? 'step' : null }))),
      note?.ok ? judge() : null,
      ...body[step]().filter(Boolean),
      note?.ok ? null : judge(),
      ...(solved ? [] : [el('button', { id: 'check', className: 'btn main wide', textContent: '確かめる', onclick: check })]),
    ].filter(Boolean));
    showNote();
    draw();
  }

  return { start, draw, tap, get current() { return P ? PROBLEMS.indexOf(P) : 0; } };
}
