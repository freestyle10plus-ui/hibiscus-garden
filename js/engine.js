/* ハイビスカスの庭 — 問題の生成・解き手・ヒント
 * ルール
 *   1. 色分けされたエリアごとに花を1輪だけ咲かせる
 *   2. 花どうしは周りの8マスで隣り合えない
 *   3. ハチ（数字のマス。内部では stone と呼ぶ）には花は咲かない。ハチの数字は周りの8マスに咲く花の数
 * ブラウザでは window.HG、Node では module.exports。
 */
(function (root) {
  'use strict';

  const U = 0, X = 1, F = 2; // マスの状態: 未定・×・花

  // ---------- 乱数 ----------
  function rngFrom(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(a, rnd) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // ---------- 盤の形 ----------
  const geoCache = {};
  function geo(n) {
    if (geoCache[n]) return geoCache[n];
    const nb = [], nb4 = [];
    for (let i = 0; i < n * n; i++) {
      const r = (i / n) | 0, c = i % n, a = [], b = [];
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        a.push(rr * n + cc);
        if (!dr || !dc) b.push(rr * n + cc);
      }
      nb.push(a); nb4.push(b);
    }
    return (geoCache[n] = { nb, nb4 });
  }

  // 問題オブジェクトを整える（regionCells などを作る）
  function prepare(p) {
    const n = p.n, g = geo(n);
    const isStone = new Uint8Array(n * n);
    const stoneList = [];
    for (const k in p.stones) { isStone[+k] = 1; stoneList.push(+k); }
    stoneList.sort((a, b) => a - b);
    const regionCells = [];
    for (let r = 0; r < n; r++) regionCells.push([]);
    for (let i = 0; i < n * n; i++) if (!isStone[i]) regionCells[p.regions[i]].push(i);
    return Object.assign(p, { nb: g.nb, nb4: g.nb4, isStone, stoneList, regionCells });
  }

  // ---------- 解の数を数える（バックトラック） ----------
  function countSolutions(p, limit, found) {
    limit = limit || 2;
    const n = p.n, N = n * n, nb = p.nb;
    const blocked = new Int16Array(N); // 隣の花の数
    const placed = new Int8Array(n);    // エリアに花があるか
    const stoneCnt = new Int8Array(N);
    let count = 0;

    function stoneOK() {
      // 石ごとに「今の花の数 <= 数字」かつ「花の数 + 置ける余地 >= 数字」
      for (const s of p.stoneList) {
        const v = p.stones[s];
        if (stoneCnt[s] > v) return false;
        if (stoneCnt[s] === v) continue;
        // 余地: まだ花のないエリアの、塞がれていない隣接マス（エリアごとに1つまで）
        let room = 0; const seen = {};
        for (const q of nb[s]) {
          if (p.isStone[q] || blocked[q] || placed[p.regions[q]]) continue;
          const rg = p.regions[q];
          if (!seen[rg]) { seen[rg] = 1; room++; }
        }
        if (stoneCnt[s] + room < v) return false;
      }
      return true;
    }

    const sol = [];
    function rec(depth) {
      if (count >= limit) return;
      if (depth === n) {
        for (const s of p.stoneList) if (stoneCnt[s] !== p.stones[s]) return;
        count++;
        if (found) found.push(sol.slice());
        return;
      }
      // 候補の一番少ないエリアを選ぶ
      let best = -1, bestCand = null;
      for (let r = 0; r < n; r++) {
        if (placed[r]) continue;
        const cand = [];
        for (const i of p.regionCells[r]) {
          if (blocked[i]) continue;
          let ok = true;
          for (const q of nb[i]) if (p.isStone[q] && stoneCnt[q] >= p.stones[q]) { ok = false; break; }
          if (ok) cand.push(i);
        }
        if (!cand.length) return;
        if (!bestCand || cand.length < bestCand.length) { best = r; bestCand = cand; if (cand.length === 1) break; }
      }
      for (const i of bestCand) {
        placed[best] = 1; sol.push(i);
        for (const q of nb[i]) { blocked[q]++; if (p.isStone[q]) stoneCnt[q]++; }
        blocked[i]++;
        if (stoneOK()) rec(depth + 1);
        blocked[i]--;
        for (const q of nb[i]) { blocked[q]--; if (p.isStone[q]) stoneCnt[q]--; }
        placed[best] = 0; sol.pop();
        if (count >= limit) return;
      }
    }
    rec(0);
    return count;
  }

  // ---------- 論理で解く（ヒントと難しさの判定に使う） ----------
  // 1手ずつ「人が見つけられる理由」とともに確定マスを返す。
  // tech: 1=基本, 2=ひと工夫, 3=仮に置いてみる
  function regionOf(p, i) { return p.regions[i]; }

  function analyze(p, st) {
    // st: Int8Array 各マスの状態（石は無視）。矛盾があれば {bad:理由}
    const n = p.n;
    const regFlower = new Int16Array(n).fill(-1);
    const regUnknown = [];
    for (let r = 0; r < n; r++) regUnknown.push([]);
    for (let r = 0; r < n; r++) {
      for (const i of p.regionCells[r]) {
        if (st[i] === F) {
          if (regFlower[r] >= 0) return { bad: { kind: 'region2', region: r, cells: [regFlower[r], i] } };
          regFlower[r] = i;
        } else if (st[i] === U) regUnknown[r].push(i);
      }
    }
    for (let r = 0; r < n; r++) {
      if (regFlower[r] < 0 && !regUnknown[r].length) return { bad: { kind: 'regionEmpty', region: r, cells: p.regionCells[r].slice() } };
    }
    for (let i = 0; i < n * n; i++) {
      if (st[i] !== F || p.isStone[i]) continue;
      for (const q of p.nb[i]) if (q > i && st[q] === F && !p.isStone[q]) return { bad: { kind: 'touch', cells: [i, q] } };
    }
    const stoneInfo = {};
    for (const s of p.stoneList) {
      let f = 0; const unk = [];
      for (const q of p.nb[s]) {
        if (p.isStone[q]) continue;
        if (st[q] === F) f++; else if (st[q] === U) unk.push(q);
      }
      const v = p.stones[s];
      if (f > v) return { bad: { kind: 'stoneOver', stone: s, cells: [s] } };
      if (f + unk.length < v) return { bad: { kind: 'stoneUnder', stone: s, cells: [s] } };
      stoneInfo[s] = { f, unk, need: v - f };
    }
    return { regFlower, regUnknown, stoneInfo };
  }

  const RNAME = ['あか', 'みどり', 'あお', 'きいろ', 'むらさき', 'だいだい', 'みずいろ', 'ちゃいろ', 'ももいろ', 'うすみどり'];

  // 1つ目に見つかる確定を返す（maxTech まで）。null なら行き詰まり
  function findStep(p, st, maxTech, noTrial) {
    const a = analyze(p, st);
    if (a.bad) return { bad: a.bad };
    const n = p.n;
    const { regFlower, regUnknown, stoneInfo } = a;

    // --- 1: 基本 ---
    // 花の周り8マスは×
    for (let i = 0; i < n * n; i++) {
      if (st[i] !== F || p.isStone[i]) continue;
      const xs = p.nb[i].filter(q => !p.isStone[q] && st[q] === U);
      if (xs.length) return { tech: 1, kind: 'around', set: xs.map(q => [q, X]), focus: [i], text: '花のまわり8マスには、ほかの花は咲けません。' };
    }
    // 花のあるエリアの残りは×
    for (let r = 0; r < n; r++) {
      if (regFlower[r] >= 0 && regUnknown[r].length) return { tech: 1, kind: 'regionDone', set: regUnknown[r].map(q => [q, X]), focus: [regFlower[r]], region: r, text: 'このエリアにはもう花が咲いています。残りのマスは×です。' };
    }
    // エリアの残りが1マスなら花
    for (let r = 0; r < n; r++) {
      if (regFlower[r] < 0 && regUnknown[r].length === 1) return { tech: 1, kind: 'single', set: [[regUnknown[r][0], F]], focus: regUnknown[r].slice(), region: r, text: 'このエリアで花が咲けるのは、もうこのマスだけです。' };
    }
    // 石: 数字に届いたら残りは×／残りが全部必要なら花
    for (const s of p.stoneList) {
      const si = stoneInfo[s];
      if (!si.unk.length) continue;
      if (si.need === 0) return { tech: 1, kind: 'stoneFull', set: si.unk.map(q => [q, X]), focus: [s], text: p.stones[s] === 0 ? 'ハチの「0」は、まわりに花がひとつもないという意味です。' : 'このハチのまわりの花は、もう数字の数だけ咲いています。残りは×です。' };
      if (si.need === si.unk.length) return { tech: 1, kind: 'stoneNeed', set: si.unk.map(q => [q, F]), focus: [s], text: 'このハチの数字を満たすには、残りのマスに全部花が要ります。' };
    }
    if (maxTech < 2) return null;

    // --- 2: ひと工夫 ---
    // 石: 数字ぶんのエリアが石のまわりに閉じこめられているなら、他は×
    for (const s of p.stoneList) {
      const si = stoneInfo[s];
      if (!si.unk.length || si.need <= 0) continue;
      const inside = [];
      const regs = {};
      for (const q of si.unk) regs[p.regions[q]] = 1;
      for (const rk in regs) {
        const r = +rk;
        if (regFlower[r] >= 0) continue;
        if (regUnknown[r].every(c => p.nb[s].indexOf(c) >= 0)) inside.push(r);
      }
      if (inside.length > si.need) return { bad: { kind: 'stoneOver', stone: s, cells: [s] } };
      if (inside.length === si.need) {
        const xs = si.unk.filter(q => inside.indexOf(p.regions[q]) < 0);
        if (xs.length) return { tech: 2, kind: 'stoneInside', set: xs.map(q => [q, X]), focus: [s], regions: inside, text: '色のついたエリアの花は、どれもこのハチのまわりにしか咲けません。それだけで数字ぶんになるので、ほかのマスは×です。' };
      }
      // 石のまわりに関わるエリアがちょうど数字ぶんしかないなら、そのエリアの花はハチのまわり
      const D = Object.keys(regs).map(Number).filter(r => regFlower[r] < 0);
      if (D.length === si.need) {
        const xs = [];
        for (const r of D) for (const c of regUnknown[r]) if (p.nb[s].indexOf(c) < 0) xs.push(c);
        if (xs.length) return { tech: 2, kind: 'stoneCap', set: xs.map(q => [q, X]), focus: [s], regions: D, text: 'このハチのまわりに花を咲かせられるエリアは、数字と同じ数しかありません。そのエリアの花はハチのまわりに咲くので、離れたマスは×です。' };
      }
    }
    // あるマスに花を置くと、どこかのエリアの候補が全部ふさがれる → ×
    for (let i = 0; i < n * n; i++) {
      if (st[i] !== U || p.isStone[i]) continue;
      for (let r = 0; r < n; r++) {
        if (r === p.regions[i] || regFlower[r] >= 0 || !regUnknown[r].length) continue;
        if (regUnknown[r].every(c => p.nb[i].indexOf(c) >= 0)) {
          return { tech: 2, kind: 'point', set: [[i, X]], focus: regUnknown[r].slice(), region: r, text: 'このマスに花を置くと、色のついたエリアの花が咲く場所がなくなります。だから×です。' };
        }
      }
    }
    if (maxTech < 3 || noTrial) return null;

    // --- 3: 仮に花を置いてみる ---
    for (let i = 0; i < n * n; i++) {
      if (st[i] !== U || p.isStone[i]) continue;
      const t = st.slice(); t[i] = F;
      const why = propagate(p, t, 2);
      if (why) return { tech: 3, kind: 'trial', set: [[i, X]], focus: [i], why, text: trialText(p, why) };
    }
    return null;
  }

  function trialText(p, why) {
    let tail = '行き詰まります';
    if (why.kind === 'regionEmpty') tail = 'あるエリアに花の咲く場所がなくなります';
    else if (why.kind === 'stoneOver') tail = 'あるハチのまわりの花が数字より多くなります';
    else if (why.kind === 'stoneUnder') tail = 'あるハチのまわりの花が数字に足りなくなります';
    else if (why.kind === 'touch') tail = '花どうしが隣り合ってしまいます';
    else if (why.kind === 'region2') tail = '同じエリアに花が2輪になります';
    return 'もしここに花を置くと、そこから順に考えていった先で' + tail + '。だからここは×です。';
  }

  // maxTech までの手で埋められるだけ埋める。矛盾したら理由を返す
  function propagate(p, st, maxTech) {
    for (let guard = 0; guard < 400; guard++) {
      const s = findStep(p, st, maxTech, true);
      if (!s) return null;
      if (s.bad) return s.bad;
      for (const [i, v] of s.set) st[i] = v;
    }
    return null;
  }

  function emptyState(p) {
    const st = new Int8Array(p.n * p.n);
    for (const s of p.stoneList) st[s] = X;
    return st;
  }

  // 最初から論理だけで解く。{solved, maxTech, count:[,t1,t2,t3]}
  function logicSolve(p, maxTech) {
    const st = emptyState(p);
    const count = [0, 0, 0, 0];
    let mt = 0;
    for (let guard = 0; guard < 2000; guard++) {
      const s = findStep(p, st, maxTech || 3);
      if (!s || s.bad) break;
      count[s.tech]++; if (s.tech > mt) mt = s.tech;
      for (const [i, v] of s.set) st[i] = v;
    }
    let flowers = 0;
    for (let i = 0; i < st.length; i++) if (st[i] === F) flowers++;
    return { solved: flowers === p.n, maxTech: mt, count };
  }

  // ---------- 生成 ----------
  function placeFlowers(n, rnd) {
    const g = geo(n);
    for (let tries = 0; tries < 200; tries++) {
      const order = shuffle([...Array(n * n).keys()], rnd);
      const blocked = new Uint8Array(n * n);
      const out = [];
      for (const i of order) {
        if (blocked[i]) continue;
        out.push(i); blocked[i] = 1;
        for (const q of g.nb[i]) blocked[q] = 1;
        if (out.length === n) return out;
      }
    }
    return null;
  }

  function growRegions(n, seeds, rnd, exp) {
    exp = exp == null ? 1.3 : exp;
    const g = geo(n);
    const reg = new Int8Array(n * n).fill(-1);
    const size = new Array(n).fill(1);
    seeds.forEach((c, r) => { reg[c] = r; });
    let left = n * n - n;
    while (left > 0) {
      // 小さいエリアほど育ちやすい
      const w = size.map(s => 1 / Math.pow(s, exp));
      const cand = [];
      for (let r = 0; r < n; r++) cand.push(r);
      let picked = -1, frontier = null;
      for (let tries = 0; tries < 30 && picked < 0; tries++) {
        let tot = 0; for (const r of cand) tot += w[r];
        let x = rnd() * tot, r = cand[0];
        for (const rr of cand) { x -= w[rr]; if (x <= 0) { r = rr; break; } }
        const fr = [];
        for (let i = 0; i < n * n; i++) if (reg[i] === r) for (const q of g.nb4[i]) if (reg[q] < 0) fr.push(q);
        if (fr.length) { picked = r; frontier = fr; }
        else w[r] = 0;
      }
      if (picked < 0) break;
      const q = frontier[Math.floor(rnd() * frontier.length)];
      reg[q] = picked; size[picked]++; left--;
    }
    return reg;
  }

  function stoneValue(n, sol, cell) {
    const g = geo(n); let v = 0;
    for (const q of g.nb[cell]) if (sol.indexOf(q) >= 0) v++;
    return v;
  }

  function makePuzzle(n, regions, stones) {
    return prepare({ n, regions: Array.from(regions), stones: Object.assign({}, stones) });
  }

  // 1問つくる。opts: {seed, minRegion}
  function generate(n, seed, opts) {
    opts = opts || {};
    const rnd = rngFrom(seed);
    for (let attempt = 0; attempt < 60; attempt++) {
      const sol = placeFlowers(n, rnd);
      if (!sol) continue;
      const regions = growRegions(n, sol, rnd, opts.exp);
      if (regions.indexOf(-1) >= 0) continue;
      // 1マスだけのエリアは少なめに
      const sizes = new Array(n).fill(0);
      for (const r of regions) sizes[r]++;
      if (sizes.filter(s => s === 1).length > (opts.maxSingle == null ? 0 : opts.maxSingle)) continue;

      const stones = {};
      let p = makePuzzle(n, regions, stones);
      // 解が1つになるまで石を足す
      let ok = false;
      for (let k = 0; k < n * n; k++) {
        const found = [];
        const c = countSolutions(p, 2, found);
        if (c === 1) { ok = true; break; }
        if (c === 0) break;
        const other = found.find(s => s.slice().sort().join() !== sol.slice().sort().join()) || found[1];
        // 別解と食い違うマスから選ぶ: 別解の花の位置 or 数字の変わるマス
        const cands = [];
        for (let i = 0; i < n * n; i++) {
          if (stones[i] != null || sol.indexOf(i) >= 0) continue;
          const v1 = stoneValue(n, sol, i);
          const v2 = other.indexOf(i) >= 0 ? -1 : stoneValue(n, other, i);
          if (v1 !== v2) cands.push(i);
        }
        if (!cands.length) break;
        const cell = cands[Math.floor(rnd() * cands.length)];
        stones[cell] = stoneValue(n, sol, cell);
        p = makePuzzle(n, regions, stones);
      }
      if (!ok) continue;
      // 要らない石を減らす
      for (const k of shuffle(Object.keys(stones), rnd)) {
        const v = stones[k]; delete stones[k];
        const q = makePuzzle(n, regions, stones);
        if (countSolutions(q, 2) !== 1) stones[k] = v;
      }
      p = makePuzzle(n, regions, stones);
      p.solution = sol.slice().sort((a, b) => a - b);
      return p;
    }
    return null;
  }

  // ---------- 文字列にする ----------
  const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
  function encode(p) {
    const reg = p.regions.map(r => B36[r]).join('');
    const st = Object.keys(p.stones).map(Number).sort((a, b) => a - b).map(k => B36[Math.floor(k / 36)] + B36[k % 36] + p.stones[k]).join('');
    return p.n + ':' + reg + ':' + st;
  }
  function decode(s) {
    const [n, reg, st] = s.split(':');
    const stones = {};
    for (let i = 0; i + 2 < st.length + 1 && i < st.length; i += 3) {
      stones[B36.indexOf(st[i]) * 36 + B36.indexOf(st[i + 1])] = +st[i + 2];
    }
    const p = makePuzzle(+n, reg.split('').map(c => B36.indexOf(c)), stones);
    const found = [];
    countSolutions(p, 1, found);
    p.solution = (found[0] || []).slice().sort((a, b) => a - b);
    return p;
  }

  const api = { U, X, F, rngFrom, geo, prepare, countSolutions, analyze, findStep, logicSolve, emptyState, generate, encode, decode, RNAME };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HG = api;
})(typeof window !== 'undefined' ? window : this);
