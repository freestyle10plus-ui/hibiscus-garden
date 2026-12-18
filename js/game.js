/* ハイビスカスの庭 — 画面と操作 */
(function () {
  'use strict';
  const { U, X, F } = HG;
  const LV = window.HG_LEVELS;
  const KEY = 'hibiscus_garden.v1';
  const NS = 'http://www.w3.org/2000/svg';
  const CS = 100; // 盤の1マス（SVG座標）
  // エリアの色（枠線なしで見分けられるよう、色相をはっきり分けたパステル）
  const COLORS = ['#ffb3c6', '#9fe3c0', '#a6cdfb', '#ffe07a', '#cbb6fa', '#ffbf8f', '#86d9dc', '#d9ef8f', '#f3a9e3', '#e3c7a3'];
  const HUES = COLORS.map(h => {
    const r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (!d) return 0;
    let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (hh * 60 + 360) % 360;
  });
  // 隣り合うエリアどうしが似た色にならないように色を割り当てる
  function regionColors(p) {
    const { n, regions } = p, k = Math.max(...regions) + 1;
    const nb = Array.from({ length: k }, () => new Set());
    for (let i = 0; i < n * n; i++) {
      const r = (i / n) | 0, c = i % n;
      for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        const rr = r + dr, cc = c + dc;
        if (rr < n && cc >= 0 && cc < n) { const j = rr * n + cc; if (regions[i] !== regions[j]) { nb[regions[i]].add(regions[j]); nb[regions[j]].add(regions[i]); } }
      }
    }
    const out = new Array(k).fill(-1), used = new Set();
    const order = [...Array(k).keys()].sort((a, b) => nb[b].size - nb[a].size || a - b);
    for (const r of order) {
      let best = -1, bestScore = -1;
      for (let ci = 0; ci < COLORS.length; ci++) {
        if (used.has(ci) && used.size < COLORS.length) continue;
        let sc = 999;
        for (const o of nb[r]) if (out[o] >= 0) { const dh = Math.abs(HUES[ci] - HUES[out[o]]); sc = Math.min(sc, Math.min(dh, 360 - dh)); }
        if (sc > bestScore) { bestScore = sc; best = ci; }
      }
      out[r] = best; used.add(best);
    }
    return out.map(ci => COLORS[ci]);
  }
const COURSE_IMG = ['course_easy', 'course_normal', 'course_hard', 'course_expert'];
  const HOWTO_VER = 2; // 遊び方の説明を増やしたら上げる（見た人にももう一度出す）
  const MAX_MISS = 3; // まちがえてよい回数
  const SND = window.HGSound;
  const COURSE_SIZE = { easy: '5×5〜6×6', normal: '6×6〜7×7', hard: '7×7〜8×8', expert: '8×8〜9×9' };

  // ---------- 保存 ----------
  let data = load();
  function load() {
    try { return Object.assign({ cleared: {}, best: {}, daily: {}, cur: {}, auto: false, seenHowto: false, sound: true }, JSON.parse(localStorage.getItem(KEY) || '{}')); }
    catch (e) { return { cleared: {}, best: {}, daily: {}, cur: {}, auto: false, seenHowto: false }; }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* 保存できなくても遊べる */ } }

  // ---------- 日付 ----------
  function dstr(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function today() { return dstr(new Date()); }
  function dailyIndex(ds) {
    const [y, m, d] = ds.split('-').map(Number);
    const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2026, 0, 1)) / 86400000);
    return ((days % LV.daily.length) + LV.daily.length) % LV.daily.length;
  }
  function streak() {
    const d = new Date();
    if (!data.daily[dstr(d)]) d.setDate(d.getDate() - 1);
    let k = 0;
    while (data.daily[dstr(d)]) { k++; d.setDate(d.getDate() - 1); }
    return k;
  }

  // ---------- 画面切り替え ----------
  const $ = (id) => document.getElementById(id);
  function show(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
    window.scrollTo(0, 0);
  }

  // ---------- はじめの画面 ----------
  function renderHome() {
    const ds = today();
    const done = data.daily[ds];
    const sk = streak();
    $('dailyInfo').innerHTML = (done ? 'クリア済み' : dailyLabel(ds)) + (sk ? '<br>連続 ' + sk + '日' : '');
    const box = $('courseList');
    box.innerHTML = '';
    LV.courses.forEach((c, ci) => {
      const cl = data.cleared[c.id] || {};
      const k = Object.keys(cl).length;
      const b = document.createElement('button');
      b.className = 'course-btn';
      b.innerHTML = `<span class="cname">${c.name}</span><span class="csize">${COURSE_SIZE[c.id] || ''}</span>
        <span class="ccount">${k}/${c.levels.length}</span><span class="cprog"><i style="width:${k / c.levels.length * 100}%"></i></span>
        <img class="dots pico-el" src="art/${COURSE_IMG[ci] || 'course_hard'}.png" alt="">`;
      b.onclick = () => openLevels(ci);
      box.appendChild(b);
    });
  }
  function dailyLabel(ds) { const n = LV.daily[dailyIndex(ds)].split(':')[0]; return ds.slice(5).replace('-', '月') + '日 ・ ' + n + '×' + n; }

  // ---------- レベル選び ----------
  let curCourse = 0;
  function openLevels(ci) {
    curCourse = ci;
    const c = LV.courses[ci];
    $('levelsTitle').textContent = c.name;
    const grid = $('levelGrid');
    grid.innerHTML = '';
    const cl = data.cleared[c.id] || {};
    let next = c.levels.findIndex((_, i) => !cl[i]);
    c.levels.forEach((code, i) => {
      const b = document.createElement('button');
      b.className = 'lv' + (cl[i] ? ' done' : '') + (i === next ? ' next' : '');
      const n = code.split(':')[0];
      b.innerHTML = (i + 1) + `<span class="lvsize">${n}×${n}</span>` + (cl[i] ? '<svg viewBox="0 0 100 100"><use href="#hib"/></svg>' : '');
      b.onclick = () => startCourse(ci, i);
      grid.appendChild(b);
    });
    show('levels');
  }

  // ---------- 遊ぶ ----------
  let G = null; // 今の問題
  function startCourse(ci, li) {
    const c = LV.courses[ci];
    startPuzzle({ kind: 'course', ci, li, key: c.id + ':' + li, title: c.name + ' ' + (li + 1), code: c.levels[li] });
  }
  function startDaily() {
    const ds = today();
    startPuzzle({ kind: 'daily', ds, key: 'daily:' + ds, title: '今日の1問', code: LV.daily[dailyIndex(ds)] });
  }
  function startPuzzle(info) {
    const p = HG.decode(info.code);
    const st = HG.emptyState(p);
    const saved = data.cur[info.key];
    if (saved && saved.st && saved.st.length === st.length) {
      for (let i = 0; i < st.length; i++) if (!p.isStone[i]) st[i] = saved.st[i];
    }
    lastTap = null;
    G = Object.assign(info, { p, st, hist: [], hints: (saved && saved.h) || 0, miss: (saved && saved.m) || 0, won: false, over: false, hint: null, pop: -1 });
    if (G.miss >= MAX_MISS) { G.st = HG.emptyState(p); G.miss = 0; G.hints = 0; }
    $('playTitle').textContent = info.title;
    $('hintBox').classList.add('hidden');
    buildBoard();
    render();
    show('play');
    if ((data.howtoVer || 0) < HOWTO_VER) openHowto();
  }

  document.addEventListener('visibilitychange', () => { if (G && !G.won) persist(); });

  function persist() {
    if (!G || G.won || G.over) return;
    data.cur[G.key] = { st: Array.from(G.st), h: G.hints, m: G.miss };
    save();
  }

  // ---------- 盤を描く ----------
  let layers = {};
  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function buildBoard() {
    const svg = $('board');
    const { n, regions } = G.p;
    const W = n * CS, pad = 16;
    svg.setAttribute('viewBox', `${-pad} ${-pad} ${W + pad * 2} ${W + pad * 2}`);
    svg.innerHTML = '';
    svg.classList.remove('win');
    const defs = el('defs', {}, svg);
    // マスのふっくらした光、盤のふち、奥の影
    const sh = el('linearGradient', { id: 'cellSheen', x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#fff', 'stop-opacity': .62 }, sh);
    el('stop', { offset: .45, 'stop-color': '#fff', 'stop-opacity': .12 }, sh);
    el('stop', { offset: 1, 'stop-color': '#fff', 'stop-opacity': 0 }, sh);
    const vg = el('radialGradient', { id: 'boardVig', cx: .5, cy: .45, r: .75 }, defs);
    el('stop', { offset: .6, 'stop-color': '#7a3d4a', 'stop-opacity': 0 }, vg);
    el('stop', { offset: 1, 'stop-color': '#7a3d4a', 'stop-opacity': .13 }, vg);
    const fr = el('linearGradient', { id: 'frameG', x1: 0, y1: 0, x2: .3, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#fffaf3' }, fr);
    el('stop', { offset: .5, 'stop-color': '#ffe6dc' }, fr);
    el('stop', { offset: 1, 'stop-color': '#f7c9c3' }, fr);
    const cp = el('clipPath', { id: 'boardClip' }, defs);
    el('rect', { x: 0, y: 0, width: W, height: W, rx: 22 }, cp);
    // ふち（クリーム色の額）
    el('rect', { x: -pad + 2, y: -pad + 2, width: W + pad * 2 - 4, height: W + pad * 2 - 4, rx: 34, fill: 'url(#frameG)' }, svg);
    el('rect', { x: -pad + 3.5, y: -pad + 3.5, width: W + pad * 2 - 7, height: W + pad * 2 - 7, rx: 32.5, fill: 'none', stroke: '#fff', 'stroke-width': 3, opacity: .9 }, svg);
    const base = el('g', { 'clip-path': 'url(#boardClip)' }, svg);
    // エリア＝色。枠線は引かない
    const rc = regionColors(G.p);
    for (let i = 0; i < n * n; i++) {
      const r = (i / n) | 0, c = i % n;
      el('rect', { x: c * CS - .5, y: r * CS - .5, width: CS + 1, height: CS + 1, fill: rc[regions[i]] }, base);
    }
    // マスはふっくらしたタイル（上が明るく、下にうっすら影）
    for (let i = 0; i < n * n; i++) {
      const r = (i / n) | 0, c = i % n, x = c * CS, y = r * CS;
      el('rect', { x: x + 5, y: y + 7, width: CS - 10, height: CS - 10, rx: 20, fill: '#6b3a45', opacity: .07 }, base);
      el('rect', { x: x + 5, y: y + 4, width: CS - 10, height: CS - 10, rx: 20, fill: rc[regions[i]] }, base);
      el('rect', { x: x + 5, y: y + 4, width: CS - 10, height: CS - 10, rx: 20, fill: 'url(#cellSheen)' }, base);
    }
    el('rect', { x: 0, y: 0, width: W, height: W, fill: 'url(#boardVig)' }, base);
    layers.hl = el('g', {}, svg);
    // 盤の内側のふち（影で少し沈んだ感じ）
    el('rect', { x: 0, y: 0, width: W, height: W, rx: 22, fill: 'none', stroke: 'rgba(140,70,85,.18)', 'stroke-width': 3 }, svg);
    layers.items = el('g', {}, svg);
    layers.bad = el('g', { opacity: .75 }, svg);
    layers.hint = el('g', {}, svg);
    layers.fx = el('g', { 'pointer-events': 'none' }, svg);
    // ハチ（数字のマス）は動かないので先に描く。ふわふわ浮く
    layers.stones = el('g', {}, svg);
    for (const s of G.p.stoneList) {
      const r = (s / n) | 0, c = s % n, cx = c * CS + CS / 2, cy = r * CS + CS / 2;
      drawBee(el('g', {}, layers.stones), cx, cy, s, G.p.stones[s], 1);
    }
  }

  // 数字の札を抱えてふわふわ浮くミツバチ（art/bee_badge.png の札の上に数字を重ねる）
  // k=大きさの倍率、s=ハチのマス（揺れ方をずらす）
  const BEE = { w: 512, h: 497, bx: 0.494, by: 0.684, br: 0.176 }; // 札の中心と半径（画像の幅に対する割合）
  function drawBee(g, cx, cy, s, num, k) {
    const delay = -((s * 0.37) % 2.6).toFixed(2) + 's';
    const W = 98 * k, H = W * BEE.h / BEE.w;
    const x = cx - W / 2, y = cy - H / 2 - 3 * k;
    const sh = el('ellipse', { cx, cy: cy + 42 * k, rx: 22 * k, ry: 4 * k, fill: 'rgba(110,70,40,.18)', class: 'bee-shadow' }, g);
    sh.style.animationDelay = delay;
    const pico = el('g', { class: 'pico-t pico-bee', 'data-col': (G && G.p) ? s % G.p.n : 0, 'data-bee': s }, g);
    const f = el('g', { class: 'bee-float' }, pico);
    f.style.animationDelay = delay;
    el('image', { href: 'art/bee_badge.png', x, y, width: W, height: H }, f);
    const bx = x + W * BEE.bx, by = y + H * BEE.by, br = W * BEE.br;
    // ルール違反のときに赤くなる札（ふだんは透明）
    const badge = el('circle', { cx: bx, cy: by, r: br, fill: 'transparent', stroke: 'transparent', 'stroke-width': 5 * k, 'data-stone': s }, f);
    badge.classList.add('stone');
    const t = el('text', { x: bx, y: by + 11 * k, 'text-anchor': 'middle', 'font-size': 31 * k, 'font-weight': 800, class: 'bee-num', 'font-family': 'Hiragino Maru Gothic ProN, sans-serif' }, f);
    t.textContent = num;
  }

  function cellXY(i) { const n = G.p.n; return [(i % n) * CS, ((i / n) | 0) * CS]; }

  // ハチを跳ねさせてブーンと鳴らす
  function beeBuzz(s, delay) {
    setTimeout(() => {
      SND.play('bee');
      const g = document.querySelector(`#board [data-bee="${s}"]`);
      if (g) picoOne(g, 0);
    }, delay || 0);
  }
  // 花が咲いて、まわりの花の数がちょうどになったハチを喜ばせる
  function beesDone(i) {
    const p = G.p;
    let k = 0;
    for (const s of p.nb[i]) {
      if (!p.isStone[s]) continue;
      let f = 0;
      for (const q of p.nb[s]) if (!p.isStone[q] && G.st[q] === F) f++;
      if (f === p.stones[s]) beeBuzz(s, 260 + 320 * k++);
    }
  }

  // ---------- BGM に合わせたピコピコ ----------
  // audio/bgm.json の pico_every 拍ごとの頭で、1・2拍目に花が、3・4拍目にハチが「ピコ、ピコ」と跳ねる
  let picoLast = -1;
  function picoOne(node, beats) {
    node.classList.remove('pico');
    void node.getBoundingClientRect(); // アニメーションを最初からやり直す
    node.style.setProperty('--pd', (beats * 60 / SND.BPM) + 's');
    node.classList.add('pico');
    clearTimeout(node._pt);
    node._pt = setTimeout(() => node.classList.remove('pico'), (beats + 2.2) * 60000 / SND.BPM);
  }
  function picoTick() {
    requestAnimationFrame(picoTick);
    if (document.hidden) return;
    const b = SND.musicBeat();
    const ph = Math.floor(b / (SND.picoEvery || 16));
    if (ph === picoLast) return;
    const first = picoLast < 0;
    picoLast = ph;
    if (first) return; // 開いた直後は跳ねない
    const lead = 0; // 区切りを越えた直後のフレームで呼ばれるので、すぐ跳ねる
    document.documentElement.style.setProperty('--beat', (60 / SND.BPM).toFixed(3) + 's');
    const vis = id => { const e = $(id); return e && !e.classList.contains('hidden') && e.offsetParent !== null; };
    if (vis('play')) {
      document.querySelectorAll('#board .pico-flower').forEach(n => picoOne(n, lead));
      document.querySelectorAll('#board .pico-bee').forEach(n => picoOne(n, lead + 2));
    }
    if (vis('home')) {
      document.querySelectorAll('.home-flower').forEach(n => picoOne(n, lead));
      document.querySelectorAll('#courseList .pico-el').forEach((n, k) => picoOne(n, lead + 2 + k * 0.5));
    }
  }
  requestAnimationFrame(picoTick);

  function render() {
    const { p, st } = G;
    const n = p.n;
    layers.items.innerHTML = '';
    for (let i = 0; i < n * n; i++) {
      if (p.isStone[i]) continue;
      const [x, y] = cellXY(i);
      if (st[i] === X) {
        const m = 37;
        el('path', { d: `M${x + m} ${y + m}L${x + CS - m} ${y + CS - m}M${x + CS - m} ${y + m}L${x + m} ${y + CS - m}`, class: 'cell-x' }, layers.items);
      } else if (st[i] === F) {
        // 中心に原点を置いた g の中で拡大・回転させる（マスからずれないように）
        const g0 = el('g', { transform: `translate(${x + CS / 2} ${y + CS / 2})` }, layers.items);
        const g = el('g', { class: 'pico-t pico-flower', 'data-col': i % n }, g0);
        const u = el('use', { href: G.won ? '#hibHappy' : '#hib', x: -(CS - 12) / 2, y: -(CS - 12) / 2, width: CS - 12, height: CS - 12, class: 'flower-use' + (i === G.pop ? ' pop' : '') }, g);
        u.style.animationDelay = G.won ? ((i % 7) * 0.12) + 's' : '0s';
      }
    }
    if (G.pop >= 0) sparkle(G.pop);
    G.pop = -1;
    renderBad();
    renderHint();
    $('btnUndo').disabled = !G.hist.length || G.won;
    $('btnHint').disabled = G.won;
    renderLives();
    $('btnAuto').classList.toggle('on', !!data.auto);
    $('autoLabel').textContent = data.auto ? '自動× あり' : '自動× なし';
  }

  // 残りのハイビスカス（まちがえてよい残り回数）
  function renderLives() {
    const box = $('lives');
    if (box.children.length !== MAX_MISS) {
      box.innerHTML = '';
      for (let k = 0; k < MAX_MISS; k++) box.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 100 100"><use href="#hib"/></svg>');
    }
    [...box.children].forEach((e, k) => e.classList.toggle('lost', k >= MAX_MISS - G.miss));
    box.setAttribute('aria-label', 'あと' + (MAX_MISS - G.miss) + '回まちがえられます');
  }
  function renderSoundBtn() {
    document.querySelectorAll('.sound-btn').forEach(b => { b.classList.toggle('off', !data.sound); b.setAttribute('aria-label', '音の大きさ'); });
  }

  // 花を置いたときのきらきら
  const SPARK_COLORS = ['#ff8fab', '#ffd35c', '#7fd6b4', '#b9a2f2'];
  function sparkle(i) {
    const [x, y] = cellXY(i);
    const g = el('g', { transform: `translate(${x + CS / 2} ${y + CS / 2})` }, layers.fx);
    for (let k = 0; k < 8; k++) {
      const c = el('circle', { r: k % 2 ? 4 : 6, fill: SPARK_COLORS[k % 4], class: 'spark' }, g);
      c.style.setProperty('--a', (k * 45 + 22) + 'deg');
    }
    setTimeout(() => g.remove(), 650);
  }
  function confetti() {
    const box = $('confetti');
    box.innerHTML = '';
    for (let k = 0; k < 40; k++) {
      const s = document.createElementNS(NS, 'svg');
      s.setAttribute('viewBox', '0 0 40 50');
      const u = document.createElementNS(NS, 'use');
      u.setAttribute('href', '#petal1');
      s.appendChild(u);
      s.style.left = (Math.random() * 100) + 'vw';
      s.style.animationDuration = (2.6 + Math.random() * 2.4) + 's';
      s.style.animationDelay = (Math.random() * 1.2) + 's';
      s.style.setProperty('--dx', ((Math.random() - .5) * 200) + 'px');
      s.style.setProperty('--r', ((Math.random() - .5) * 900) + 'deg');
      const sc = .7 + Math.random() * .8;
      s.style.width = (22 * sc) + 'px'; s.style.height = (28 * sc) + 'px';
      if (k % 4 === 0) s.style.filter = 'hue-rotate(110deg) saturate(.7)';
      box.appendChild(s);
    }
    setTimeout(() => { box.innerHTML = ''; }, 7000);
  }

  // ルール違反を赤く
  function violations() {
    const { p, st } = G;
    const n = p.n;
    const cells = new Set(), stones = new Set();
    for (let i = 0; i < n * n; i++) {
      if (st[i] !== F || p.isStone[i]) continue;
      for (const q of p.nb[i]) if (st[q] === F && !p.isStone[q]) { cells.add(i); cells.add(q); }
    }
    for (let r = 0; r < n; r++) {
      const fl = p.regionCells[r].filter(i => st[i] === F);
      if (fl.length > 1) fl.forEach(i => cells.add(i));
      if (!fl.length && p.regionCells[r].every(i => st[i] === X)) p.regionCells[r].forEach(i => cells.add(i));
    }
    for (const s of p.stoneList) {
      let f = 0, u = 0;
      for (const q of p.nb[s]) { if (p.isStone[q]) continue; if (st[q] === F) f++; else if (st[q] === U) u++; }
      if (f > p.stones[s] || (u === 0 && f < p.stones[s])) stones.add(s);
    }
    return { cells, stones };
  }
  function renderBad() {
    layers.bad.innerHTML = '';
    const v = violations();
    for (const i of v.cells) { const [x, y] = cellXY(i); el('rect', { x, y, width: CS, height: CS, class: 'bad-cell' }, layers.bad); }
    layers.stones.querySelectorAll('.stone').forEach(e => e.classList.toggle('bad-stone', v.stones.has(+e.getAttribute('data-stone'))));
  }

  // ---------- 操作 ----------
  let drag = null;
  function cellAt(ev) {
    const svg = $('board');
    const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const q = pt.matrixTransform(svg.getScreenCTM().inverse());
    const n = G.p.n, c = Math.floor(q.x / CS), r = Math.floor(q.y / CS);
    if (c < 0 || r < 0 || c >= n || r >= n) return -1;
    return r * n + c;
  }
  function onDown(ev) {
    if (!G || G.won) return;
    const i = cellAt(ev);
    if (i < 0) return;
    if (G.p.isStone[i]) { ev.preventDefault(); SND.unlock(); beeBuzz(i); return; }
    ev.preventDefault();
    SND.unlock();
    if (G.over) return;
    if (G.st[i] === F) { lastTap = null; return; } // 咲いた花は正解なので動かさない
    $('board').setPointerCapture(ev.pointerId);
    drag = { id: ev.pointerId, start: i, startState: G.st[i], moved: false, snap: G.st.slice(), last: i };
  }
  function onMove(ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    const i = cellAt(ev);
    if (i < 0 || i === drag.last) return;
    drag.last = i;
    if (drag.startState === F) return; // 花からはなぞらない
    if (!drag.moved) { drag.moved = true; paint(drag.start); }
    paint(i);
    SND.play('paint');
    render();
  }
  function paint(i) {
    if (G.p.isStone[i]) return;
    if (drag.startState === U && G.st[i] === U) G.st[i] = X;
    else if (drag.startState === X && G.st[i] === X) G.st[i] = U;
  }
  // タップ: ×と空を切り替える（花は空に戻す）。ダブルタップ: 花を咲かせる（花なら空に戻す）。
  // 1回目のタップはすぐ反映し、2回目が来たら1回目の前の状態から花にする（待ち時間なし）。
  const DOUBLE_MS = 330;
  let lastTap = null;
  function onUp(ev) {
    if (!drag || ev.pointerId !== drag.id) return;
    const d = drag; drag = null;
    let merged = false;
    if (!d.moved) {
      const i = d.start;
      const now = performance.now();
      if (lastTap && lastTap.i === i && now - lastTap.t < DOUBLE_MS) {
        // ダブルタップ: 1回目の前の状態をもとに花を切り替える。戻す1回で両方とも戻るように履歴はまとめる
        // その場で正解か判定する。まちがいなら × にして、まちがいを1回数える
        const before = lastTap.snap;
        G.st = before.slice();
        if (G.p.solution.indexOf(i) >= 0) {
          G.st[i] = F; G.pop = i;
          if (data.auto) autoX(i);
          SND.play('bloom');
          beesDone(i);
        } else {
          G.st[i] = X;
          missAt(i);
        }
        if (lastTap.pushed) G.hist.pop();
        d.snap = before;
        lastTap = null;
        merged = true;
      } else {
        G.st[i] = G.st[i] === U ? X : U;
        SND.play(G.st[i] === X ? 'mark' : 'unmark');
        lastTap = { i, t: now, snap: d.snap };
      }
    } else lastTap = null;
    const changed = !sameArr(d.snap, G.st);
    if (changed) { G.hist.push(d.snap); if (G.hist.length > 300) G.hist.shift(); }
    if (lastTap && !merged) lastTap.pushed = changed;
    G.hint = null; $('hintBox').classList.add('hidden');
    render();
    persist();
    checkWin();
  }
  // まちがえた: 赤く光らせて盤をゆらし、ハートを1つ減らす
  function missAt(i) {
    G.miss++;
    SND.play('miss');
    const [x, y] = cellXY(i);
    const g = el('g', {}, layers.fx);
    el('rect', { x: x + 3, y: y + 3, width: CS - 6, height: CS - 6, rx: 14, class: 'miss-flash' }, g);
    const t = el('text', { x: x + CS / 2, y: y + CS / 2 + 16, 'text-anchor': 'middle', 'font-size': 52, 'font-weight': 700, class: 'miss-mark' }, g);
    t.textContent = '✕';
    setTimeout(() => g.remove(), 900);
    const b = $('board');
    b.classList.remove('shake'); void b.getBoundingClientRect(); b.classList.add('shake');
    if (navigator.vibrate) navigator.vibrate(120);
    if (G.miss >= MAX_MISS) {
      G.over = true;
      delete data.cur[G.key];
      save();
      setTimeout(() => { SND.play('over'); $('over').classList.remove('hidden'); }, 700);
    }
  }
  function autoX(i) {
    const p = G.p;
    for (const q of p.nb[i]) if (!p.isStone[q] && G.st[q] === U) G.st[q] = X;
    for (const q of p.regionCells[p.regions[i]]) if (q !== i && G.st[q] === U) G.st[q] = X;
  }
  function sameArr(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }

  function undo() {
    if (!G.hist.length || G.won || G.over) return;
    SND.play('button');
    lastTap = null;
    G.st = G.hist.pop();
    G.hint = null; $('hintBox').classList.add('hidden');
    render(); persist();
  }
  function reset() {
    if (G.won || G.over) return;
    if (!confirm('この問題を最初からやり直しますか？（まちがいの回数も元に戻ります）')) return;
    restart();
  }
  function restart() {
    lastTap = null;
    G.hist = [];
    G.st = HG.emptyState(G.p);
    G.miss = 0; G.hints = 0; G.over = false;
    $('over').classList.add('hidden');
    G.hint = null; $('hintBox').classList.add('hidden');
    render(); persist();
  }

  // ---------- ヒント ----------
  function hint() {
    if (G.won || G.over) return;
    SND.play('hint');
    const { p, st } = G;
    const sol = new Set(p.solution);
    const wrong = [];
    for (let i = 0; i < st.length; i++) {
      if (p.isStone[i]) continue;
      if (st[i] === F && !sol.has(i)) wrong.push(i);
      if (st[i] === X && sol.has(i)) wrong.push(i);
    }
    G.hints++;
    if (wrong.length) {
      G.hint = { focus: wrong, set: wrong.map(i => [i, U]), targets: wrong };
      showHint('まちがった印があります。光っているマスを見直してみましょう。', '印を消す');
    } else {
      const step = HG.findStep(p, st.slice(), 3);
      if (!step || step.bad) { G.hints--; return; }
      G.hint = { focus: step.focus || [], set: step.set, targets: step.set.map(s => s[0]), regions: step.regions || (step.region != null ? [step.region] : []), kind: step.kind };
      showHint(step.text, 'このとおりにする');
    }
    render(); persist();
  }
  function showHint(text, applyLabel) {
    $('hintText').textContent = text;
    $('hintApply').textContent = applyLabel;
    $('hintBox').classList.remove('hidden');
  }
  function applyHint() {
    if (!G.hint) return;
    lastTap = null;
    G.hist.push(G.st.slice());
    for (const [i, v] of G.hint.set) { G.st[i] = v; if (v === F) { G.pop = i; if (data.auto) autoX(i); } }
    SND.play(G.hint.set.some(([, v]) => v === F) ? 'bloom' : 'mark');
    for (const [i, v] of G.hint.set) if (v === F) beesDone(i);
    G.hint = null; $('hintBox').classList.add('hidden');
    render(); persist(); checkWin();
  }
  function renderHint() {
    layers.hint.innerHTML = '';
    const h = G.hint;
    if (!h) return;
    const p = G.p;
    // 「point」は確定するマスでなく、ふさがれるエリアを示す
    const regs = h.kind === 'point' ? [] : (h.regions || []);
    for (const r of regs) for (const i of p.regionCells[r]) { const [x, y] = cellXY(i); el('rect', { x, y, width: CS, height: CS, class: 'hint-region' }, layers.hint); }
    for (const i of h.targets) { const [x, y] = cellXY(i); el('rect', { x, y, width: CS, height: CS, class: 'hint-target' }, layers.hint); }
    for (const i of h.focus) { const [x, y] = cellXY(i); el('rect', { x: x + 4, y: y + 4, width: CS - 8, height: CS - 8, rx: 12, class: 'hint-focus' }, layers.hint); }
  }

  // ---------- クリア ----------
  function checkWin() {
    const { p, st } = G;
    const fl = [];
    for (let i = 0; i < st.length; i++) if (st[i] === F && !p.isStone[i]) fl.push(i);
    if (fl.length !== p.n || fl.join() !== p.solution.join()) return;
    G.won = true;
    const hintText = (!G.hints && !G.miss) ? 'ノーミス・ヒントなしで咲かせました！'
      : `まちがい <b>${G.miss}</b>回　ヒント <b>${G.hints}</b>回`;
    // 残りの空マスは×で埋めて見た目をすっきり
    for (let i = 0; i < st.length; i++) if (st[i] === U) st[i] = X;
    delete data.cur[G.key];
    let info;
    if (G.kind === 'daily') {
      data.daily[G.ds] = 1;
      info = `${hintText}<br>連続 <b>${streak()}</b> 日`;
      $('clearNext').textContent = 'メニューへ';
      $('clearMenu').classList.add('hidden');
    } else {
      const cid = LV.courses[G.ci].id;
      data.cleared[cid] = data.cleared[cid] || {};
      data.cleared[cid][G.li] = 1;
      info = hintText;
      const last = G.li >= LV.courses[G.ci].levels.length - 1;
      $('clearNext').textContent = last ? 'コースの一覧へ' : '次の問題へ';
      $('clearMenu').classList.remove('hidden');
    }
    save();
    $('board').classList.add('win');
    render();
    $('clearInfo').innerHTML = info;
    SND.play('clear');
    setTimeout(() => { $('clear').classList.remove('hidden'); confetti(); }, 900);
  }
  function clearNext() {
    $('clear').classList.add('hidden');
    if (G.kind === 'daily') { renderHome(); show('home'); return; }
    const c = LV.courses[G.ci];
    if (G.li < c.levels.length - 1) startCourse(G.ci, G.li + 1);
    else openLevels(G.ci);
  }

  // ---------- 遊び方の絵 ----------
  function drawPic(id, spec) {
    const svg = $(id); svg.innerHTML = '';
    const s = 30, C = spec.cols || 3, Rw = Math.ceil(spec.cells.length / C);
    const W = C * s, H = Rw * s + (spec.extraH || 0);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const at = i => [(i % C) * s, ((i / C) | 0) * s];
    spec.cells.forEach((col, i) => {
      const [x, y] = at(i);
      el('rect', { x, y, width: s, height: s, fill: COLORS[col] }, svg);
      el('rect', { x: x + 1.5, y: y + 1.5, width: s - 3, height: s - 3, rx: 6, fill: COLORS[col], stroke: 'rgba(255,255,255,.7)', 'stroke-width': 1 }, svg);
    });
    (spec.glow || []).forEach(i => { const [x, y] = at(i); el('rect', { x: 1.5, y: 1.5, width: s - 3, height: s - 3, rx: 7, transform: `translate(${x} ${y})`, fill: 'rgba(255,214,60,.45)', stroke: '#ffc21a', 'stroke-width': 2.2 }, svg); });
    (spec.lines || []).forEach(d => el('path', { d, stroke: '#b98e88', 'stroke-width': 2.5, fill: 'none', 'stroke-linecap': 'round' }, svg));
    (spec.x || []).forEach(i => { const [x, y] = at(i), m = 10; el('path', { d: `M${x + m} ${y + m}L${x + s - m} ${y + s - m}M${x + s - m} ${y + m}L${x + m} ${y + s - m}`, class: 'cell-x', style: 'stroke-width:2.2px' }, svg); });
    (spec.red || []).forEach(i => { const [x, y] = at(i); el('rect', { x, y, width: s, height: s, class: 'bad-cell' }, svg); });
    // ハチのまわり8マスの範囲（点線の枠）
    if (spec.zone != null) {
      const [x, y] = at(spec.zone);
      el('rect', { x: x - s + 2, y: y - s + 2, width: s * 3 - 4, height: s * 3 - 4, rx: 8, fill: 'none', stroke: '#ff7f9c', 'stroke-width': 2.4, 'stroke-dasharray': '5 4' }, svg);
    }
    (spec.f || []).forEach(i => { const [x, y] = at(i); el('use', { href: '#hib', x: x + 2, y: y + 2, width: s - 4, height: s - 4 }, svg); });
    if (spec.stone != null) {
      const [x, y] = at(spec.stone);
      drawBee(el('g', {}, svg), x + s / 2, y + s / 2, 99, spec.num, 0.33);
    }
    el('rect', { x: 1.5, y: 1.5, width: W - 3, height: Rw * s - 3, rx: 6, fill: 'none', stroke: '#b98e88', 'stroke-width': 3 }, svg);
    // 図の下の札
    (spec.labels || []).forEach(l => {
      const g = el('g', {}, svg);
      el('rect', { x: l.x, y: l.y, width: l.w, height: 15, rx: 7.5, fill: l.bg }, g);
      const t = el('text', { x: l.x + l.w / 2, y: l.y + 11, 'text-anchor': 'middle', 'font-size': 9.5, 'font-weight': 700, fill: '#fff', 'font-family': 'Hiragino Maru Gothic ProN, sans-serif' }, g);
      t.textContent = l.text;
    });
  }
  function openHowto() {
    drawPic('pic1', { cells: [0, 0, 1, 0, 1, 1], f: [0, 5], x: [1, 3, 2, 4] });
    drawPic('pic2', { cells: [2, 2, 2, 2, 2, 2], f: [0, 4], red: [0, 4] });
    drawPic('pic3', { cells: [3, 3, 3, 3, 3, 3], stone: 1, num: 2, f: [0, 5], x: [2, 3, 4] });
    // ハチの「1」は点線の範囲に1輪だけ。右のエリアはハチから離れたマスに咲いている
    drawPic('pic4', {
      cols: 5, cells: [0, 0, 0, 1, 1, 0, 0, 0, 1, 1, 0, 0, 0, 1, 1], extraH: 22,
      stone: 6, num: 1, zone: 6, f: [0, 14], glow: [14],
      x: [1, 2, 5, 7, 10, 11, 12, 3, 4, 8, 9, 13],
      labels: [
        { x: 3, y: 95, w: 87, text: 'ハチのまわり8マス', bg: '#ff7f9c' },
        { x: 94, y: 95, w: 52, text: 'ここも咲く', bg: '#f0b400' },
      ],
    });
    $('howto').classList.remove('hidden');
  }

  // ---------- つなぐ ----------
  const board = $('board');
  board.addEventListener('pointerdown', onDown);
  board.addEventListener('pointermove', onMove);
  board.addEventListener('pointerup', onUp);
  board.addEventListener('pointercancel', onUp);
  board.addEventListener('contextmenu', e => e.preventDefault());
  $('btnUndo').onclick = undo;
  // 音の大きさの画面（BGM と効果音を別々に）
  function syncVolume() {
    SND.enabled = true;
    SND.setVolume('bgm', data.volBgm / 100);
    SND.setVolume('se', data.volSe / 100);
    data.sound = data.volBgm > 0 || data.volSe > 0;
  }
  function openVol() {
    $('volBgm').value = data.volBgm; $('volSe').value = data.volSe;
    $('volBgmVal').textContent = data.volBgm; $('volSeVal').textContent = data.volSe;
    $('vol').classList.remove('hidden');
  }
  document.querySelectorAll('.sound-btn').forEach(b => b.onclick = () => { SND.unlock(); SND.play('button'); openVol(); });
  ['Bgm', 'Se'].forEach(k => {
    const inp = $('vol' + k);
    inp.oninput = () => {
      data['vol' + k] = +inp.value; $('vol' + k + 'Val').textContent = inp.value;
      syncVolume(); renderSoundBtn();
    };
    // 効果音は離したときに試しに鳴らす
    inp.onchange = () => { save(); if (k === 'Se') SND.play('bee'); };
  });
  $('volOk').onclick = () => { save(); SND.play('button'); $('vol').classList.add('hidden'); };
  $('overRetry').onclick = () => { SND.play('button'); restart(); };
  $('overMenu').onclick = () => {
    $('over').classList.add('hidden');
    if (G.kind === 'daily') { renderHome(); show('home'); } else openLevels(G.ci);
  };
  document.addEventListener('pointerdown', () => SND.unlock(), { once: false, passive: true });
  $('btnReset').onclick = reset;
  $('btnHint').onclick = hint;
  $('btnAuto').onclick = () => { data.auto = !data.auto; save(); render(); };
  $('hintApply').onclick = applyHint;
  $('hintClose').onclick = () => { G.hint = null; $('hintBox').classList.add('hidden'); render(); };
  $('btnBack').onclick = () => {
    persist();
    if (G.kind === 'daily') { renderHome(); show('home'); } else openLevels(G.ci);
  };
  document.querySelectorAll('[data-go="home"]').forEach(b => b.onclick = () => { renderHome(); show('home'); });
  $('btnDaily').onclick = startDaily;
  $('btnHowto').onclick = openHowto;
  $('howtoOk').onclick = () => { $('howto').classList.add('hidden'); data.seenHowto = true; data.howtoVer = HOWTO_VER; save(); };
  $('clearNext').onclick = clearNext;
  $('clearMenu').onclick = () => { $('clear').classList.add('hidden'); openLevels(G.ci); };
  document.addEventListener('gesturestart', e => e.preventDefault());

  if (data.volBgm == null) { const on = data.sound !== false; data.volBgm = on ? 50 : 0; data.volSe = on ? 80 : 0; }
  syncVolume();
  renderSoundBtn();
  renderHome();
  // 検証用
  window.HGGame = { get G() { return G; }, startCourse, startDaily, data: () => data };
})();
