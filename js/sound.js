/* ハイビスカスの庭 — 音（Web Audio）
 * 効果音: ほとんどはその場で合成する。ハチの音だけ audio/bee.m4a（Motion Array「Bumblebee」）。
 * BGM: audio/bgm.json の file をすき間なくくり返す（Motion Array「Cute Puzzle」のループ版、
 *      仮の曲 bgm_temp.wav は tools/make_temp_bgm.py）。
 * 音量: BGM と効果音を別々に（setVolume）。拍の位置は musicBeat() で読める（花とハチのピコピコに使う）。
 * iPhone の Safari は、最初に画面に触れたときでないと音を出せないので unlock() をタッチで呼ぶ。
 * マナーモード（消音スイッチ）中は iPhone の決まりで鳴らないことがある。
 * スリープや他のアプリから戻ると、iPhone は音を "interrupted"（中断）にしたり、"running" と言いながら
 * 無音のままにしたりする（Safari の不具合）。そこで、画面が一度でも隠れたら（stale）、戻ったあとの最初の
 * タッチの中で音の仕組みを丸ごと作り直し、音のファイルも新しい仕組みで読み直す（ページの更新と同じこと）。
 */
(function () {
  'use strict';
  let ctx = null, master = null, sfxBus = null, bgmBus = null;
  let enabled = true;
  let volSe = 0.8, volBgm = 0.5;
  const BEE_URL = 'audio/bee.m4a';
  let BPM = 96;                   // テンポ。audio/bgm.json の bpm で上書きする
  let BGM_LOOP = 0;               // ループの長さ（秒）。audio/bgm.json があれば正確な値を使う
  let BGM_OFFSET = 0;             // 曲の頭から最初の拍までの秒
  let PICO_EVERY = 16;            // 何拍ごとに花とハチが跳ねるか
  const buf = {};                 // 読み込んだ音
  let bgmSrc = null, bgmStart = 0, bgmWanted = false, resumeFrom = 0;
  const clock0 = performance.now(); // BGM が無いときの拍の時計

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    ctx.onstatechange = () => {
      if (!ctx) return;
      if (ctx.state === 'running') resumedAt = performance.now();
      if (ctx.state === 'interrupted') stale = true; // 電話や Siri などで止められた
    };
    // 効果音 → master → コンプレッサー → 出力。BGM は別の道で出力へ
    master = ctx.createGain();
    master.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.connect(master);
    bgmBus = ctx.createGain(); bgmBus.connect(ctx.destination);
    applyVolume();
    if (!loadAll.done) { loadAll.done = true; loadAll(); }
    return ctx;
  }
  // 止まっていたら再開する。タッチの中で呼ぶ。resume で戻らなかったら、次のタッチの中で作り直す
  // （iPhone は、タッチの中で作った音でないと鳴らさないことがあるため）
  let resumedAt = 0, rebuildTimer = 0, needRebuild = false, stale = false;
  function wake() {
    if (!ctx || document.hidden) return;
    if (stale || needRebuild) { stale = false; needRebuild = false; rebuild(); return; }
    if (ctx.state === 'running') return;
    const old = ctx;
    try { const p = old.resume(); if (p && p.catch) p.catch(() => { needRebuild = true; }); } catch (e) { needRebuild = true; }
    clearTimeout(rebuildTimer);
    rebuildTimer = setTimeout(() => {
      if (ctx === old && old.state !== 'running' && !document.hidden) needRebuild = true;
    }, 400);
  }
  function rebuild() {
    const pos = bgmPos();
    try { if (bgmSrc) bgmSrc.stop(); } catch (e) { /* もう止まっている */ }
    try { ctx.close(); } catch (e) { /* 閉じられなくてもよい */ }
    ctx = null; bgmSrc = null; unlock.done = false;
    resumeFrom = pos;
    const oldBgm = buf.bgm;
    buf.bgm = null;   // 古い仕組みで decode した曲は使わない
    unlock();         // タッチの中で新しい仕組みを作って鳴らせる状態にする
    redecode('bee');
    if (raw.bgm) redecode('bgm').then(b => { if (b && bgmWanted) startBgm(); });
    else { buf.bgm = oldBgm; if (bgmWanted) startBgm(); }
  }
  function unlock() {
    const c = ensure();
    if (!c) return;
    wake();
    // iOS の古い版向け: 無音を1回鳴らしておく
    if (!unlock.done) {
      const b = c.createBuffer(1, 1, 22050), s = c.createBufferSource();
      s.buffer = b; s.connect(c.destination); s.start(0);
      unlock.done = true;
    }
    startBgm();
  }

  // 1音: 周波数・開始(秒後)・長さ・音色・音量・音程の変化
  function tone(freq, at, dur, type, vol, glideTo) {
    const c = ctx, t = c.currentTime + (at || 0);
    const o = c.createOscillator(), g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.3, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(sfxBus);
    o.start(t); o.stop(t + dur + 0.05);
  }
  // ベルのような音（基音＋倍音）
  function bell(freq, at, dur, vol) {
    tone(freq, at, dur, 'sine', vol);
    tone(freq * 2, at, dur * 0.6, 'sine', (vol || 0.3) * 0.35);
    tone(freq * 3.01, at, dur * 0.35, 'sine', (vol || 0.3) * 0.12);
  }

  const N = { C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, B5: 987.77, C6: 1046.5, D6: 1174.7, E6: 1318.5, G6: 1568, C7: 2093 };
  let lastTick = 0;
  const SOUNDS = {
    // × を付ける: ぽこっ
    mark() { tone(880, 0, 0.07, 'triangle', 0.22, 620); },
    // × を消す: 少し低いぽこっ
    unmark() { tone(560, 0, 0.06, 'triangle', 0.16, 440); },
    // なぞって × を付ける（連続するので短く小さく）
    paint() {
      const now = ctx.currentTime;
      if (now - lastTick < 0.035) return;
      lastTick = now;
      tone(980 + Math.random() * 120, 0, 0.045, 'triangle', 0.12, 760);
    },
    // 正しい花: きらりん
    bloom() { bell(N.E6, 0, 0.35, 0.25); bell(N.G6, 0.07, 0.45, 0.22); bell(N.C7, 0.14, 0.6, 0.18); },
    // まちがい: ぶぶっ
    miss() {
      tone(210, 0, 0.16, 'square', 0.12, 150);
      tone(200, 0.17, 0.22, 'square', 0.12, 120);
    },
    // ヒント: ぽろん
    hint() { bell(N.A5, 0, 0.3, 0.18); bell(N.D6, 0.09, 0.4, 0.16); },
    // 戻す・ボタン
    button() { tone(700, 0, 0.05, 'sine', 0.12, 900); },
    // クリア: ファンファーレ
    clear() {
      const seq = [N.C5, N.E5, N.G5, N.C6, N.E6, N.G6];
      seq.forEach((f, k) => bell(f, k * 0.09, 0.5, 0.2));
      [N.C6, N.E6, N.G6].forEach(f => bell(f, 0.62, 1.2, 0.16));
      for (let k = 0; k < 6; k++) tone(2400 + Math.random() * 1600, 0.7 + k * 0.08, 0.12, 'sine', 0.05);
    },
    // まちがい3回: しょんぼり
    over() {
      [N.G5, N.F5, N.D5, N.C5].forEach((f, k) => tone(f, k * 0.22, 0.4, 'triangle', 0.16, f * 0.97));
    },
  };

  // ---------- 音のファイル ----------
  function decode(ab) {
    return new Promise((ok, ng) => { try { ctx.decodeAudioData(ab, ok, ng); } catch (e) { ng(e); } });
  }
  const raw = {}; // 読み込んだファイルのバイト（作り直したときに読み直す。decode すると元は使えなくなるので写しを取っておく）
  function load(name, url) {
    return fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(ab => { raw[name] = ab.slice(0); return decode(ab); })
      .then(b => { buf[name] = b; return b; }).catch(() => null);
  }
  // 作り直した仕組みで、音をもう一度 decode する
  function redecode(name) {
    if (!raw[name]) return Promise.resolve(null);
    const c = ctx;
    return decode(raw[name].slice(0)).then(b => { if (ctx === c) buf[name] = b; return b; }).catch(() => null);
  }
  function loadAll() {
    load('bee', BEE_URL);
    // audio/bgm.json: { file, bpm, loop(秒), offset(最初の拍の秒) }
    fetch('audio/bgm.json').then(r => r.ok ? r.json() : null).catch(() => null).then(j => {
      if (j) { BGM_LOOP = j.loop || 0; BGM_OFFSET = j.offset || 0; BPM = j.bpm || BPM; PICO_EVERY = j.pico_every || PICO_EVERY; }
      return load('bgm', 'audio/' + ((j && j.file) || 'bgm.m4a'));
    }).then(b => { if (b && bgmWanted) startBgm(); });
  }

  // ---------- 音量 ----------
  const curve = v => v * v; // つまみの動きと聞こえ方をそろえる
  function applyVolume() {
    if (!ctx) return;
    const t = ctx.currentTime;
    sfxBus.gain.setTargetAtTime(enabled ? curve(volSe) * 1.6 : 0, t, 0.02);
    bgmBus.gain.setTargetAtTime(enabled ? curve(volBgm) : 0, t, 0.05); // 100 で元の大きさ（割れない上限）
  }
  function setVolume(kind, v) {
    v = Math.max(0, Math.min(1, +v || 0));
    if (kind === 'bgm') volBgm = v; else volSe = v;
    applyVolume();
  }

  // ---------- BGM ----------
  // いま曲の何秒目か（作り直したときに続きから流す）
  function bgmPos() {
    if (!bgmSrc || !ctx || !buf.bgm) return 0;
    const L = bgmSrc.loopEnd || buf.bgm.duration;
    return ((ctx.currentTime - bgmStart) % L + L) % L;
  }
  function startBgm(from) {
    bgmWanted = true;
    if (!ctx || !buf.bgm || bgmSrc) return;
    from = from || resumeFrom || 0;
    resumeFrom = 0;
    const s = ctx.createBufferSource();
    s.buffer = buf.bgm;
    s.loop = true;
    const L = BGM_LOOP > 0 && BGM_LOOP <= buf.bgm.duration ? BGM_LOOP : buf.bgm.duration;
    s.loopStart = 0; s.loopEnd = L;
    s.connect(bgmBus);
    bgmStart = ctx.currentTime + 0.05 - from;
    s.start(ctx.currentTime + 0.05, from);
    bgmSrc = s;
  }
  // いま何拍目か（小数）。BGM が鳴っていなければ画面の時計で数える
  function musicBeat() {
    if (bgmSrc && ctx && ctx.state === 'running') {
      const L = bgmSrc.loopEnd || buf.bgm.duration;
      const pos = ((ctx.currentTime - bgmStart) % L + L) % L;
      return (pos - BGM_OFFSET) * BPM / 60;
    }
    return (performance.now() - clock0) / 1000 * BPM / 60;
  }

  // ---------- ハチの音（ファイル） ----------
  let lastBee = 0;
  function bee() {
    const now = ctx.currentTime;
    if (now - lastBee < 0.2) return;
    lastBee = now;
    if (!buf.bee) { synthBee(now); return; }
    const s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = buf.bee;
    s.playbackRate.value = 0.96 + Math.random() * 0.1;
    g.gain.value = 0.9;
    s.connect(g); g.connect(sfxBus);
    s.start(now);
  }
  // ファイルが無いときのブーン（のこぎり波を羽音の速さでふるわせ、こもらせる）
  function synthBee(t) {
    const o = ctx.createOscillator(), am = ctx.createOscillator(), amg = ctx.createGain();
    const lp = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(205, t);
    o.frequency.linearRampToValueAtTime(240, t + 0.18);
    o.frequency.linearRampToValueAtTime(215, t + 0.5);
    am.frequency.value = 34; amg.gain.value = 0.35;
    lp.type = 'lowpass'; lp.frequency.value = 1500; lp.Q.value = 3;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09, t + 0.05);
    g.gain.setValueAtTime(0.09, t + 0.18);
    g.gain.exponentialRampToValueAtTime(0.03, t + 0.26);
    g.gain.exponentialRampToValueAtTime(0.08, t + 0.34);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    am.connect(amg); amg.connect(g.gain);
    o.connect(lp); lp.connect(g); g.connect(sfxBus);
    o.start(t); am.start(t); o.stop(t + 0.6); am.stop(t + 0.6);
  }
  SOUNDS.bee = bee;

  function play(name) {
    if (!enabled) return;
    const c = ensure();
    if (!c) return;
    wake();
    try { SOUNDS[name] && SOUNDS[name](); } catch (e) { /* 音が出なくても遊べる */ }
  }

  // 画面を離れたら止め、戻ったら続きから
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    // 隠れたら止めて「古い」と印を付ける。戻ったときは、タッチまで何もしない（タッチの外で resume すると
    // iPhone では running なのに無音になることがある）
    if (document.hidden) { stale = true; try { ctx.suspend(); } catch (e) { /* なし */ } }
  });
  window.addEventListener('pagehide', () => { if (ctx) stale = true; });
  // iPhone はタッチの中でしか再開を許さないことがあるので、タッチの終わりでも起こす
  ['touchend', 'pointerdown', 'click', 'keydown'].forEach(t => document.addEventListener(t, () => { if (ctx) wake(); }, { passive: true, capture: true }));

  window.HGSound = {
    play, unlock, setVolume, startBgm, musicBeat,
    get BPM() { return BPM; },
    get picoEvery() { return PICO_EVERY; },
    get enabled() { return enabled; },
    set enabled(v) { enabled = !!v; applyVolume(); },
    get bgmReady() { return !!buf.bgm; },
    get beeReady() { return !!buf.bee; },
    get state() { return ctx ? ctx.state : 'none'; },
    _rebuild: rebuild, // 試験用
    get _ctx() { return ctx; }, // 試験用
    _stale() { stale = true; }, // 試験用（スリープの代わり）
  };
})();
