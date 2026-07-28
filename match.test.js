"use strict";
// 本番と同じ進め方で対局を回すテスト。node match.test.js
//
// world.test.js は「1手ごとに世界を作り直す」（AI が頭の中でやるのと同じ）測り方だが、
// 実際のゲームは 1 つのエンジンをずっと回し続ける。この差で結果が変わる——
// 実際、ブラウザで遊んだら Node の測定より明らかに早く崩れた。ここではその
// 本番の進め方をそのまま再現して測る。
const M = require('./matter.min.js');
const P = require('./penguins.js');
const W = require('./world.js');
const C = W.CFG;

// 本番（index.html）と同じ流れ。
//
// 手番ごとに snapshot から世界を作り直すのが肝。1つのエンジンを回し続けると、
// AI が頭の中で試した結果（simulate は毎回作り直す）と本番がズレて、
// 「AIが安全と読んだ手が本番では崩れる」ことが起きる。ズレたままだと、
// ここで測った数字を信じて調整しても実機で再現しない。
function playMatch(lvA, lvB, seed, opts) {
  opts = opts || {};
  const rng = W.mulberry(seed);
  const q = P.makeQueue(rng, 60);
  let snap = [];
  let turn = 0, qi = 0, top = 0;

  while (qi < q.length) {
    const lv = turn === 0 ? lvA : lvB;
    const c = W.choose(M, snap, q[qi], q[qi + 1], lv, rng);
    const w = W.makeWorld(M, snap);              // ← 毎手ここから
    const bodies = w.bodies;
    const sp = P.BY_ID[q[qi].sp];
    const b = P.build(M, sp, c.move.x, W.topY(bodies) - C.DROP_H, c.move.angle, q[qi].dir);
    M.Composite.add(w.engine.world, b);
    bodies.push(b); qi++;

    let steps = 0, quiet = 0;
    for (; steps < C.MAX_STEPS; steps++) {
      M.Engine.update(w.engine, C.DT);
      if (W.anyFell(bodies)) return { loser: turn, n: qi, height: top };
      if (steps > 25 && W.maxSpeed(bodies) < C.SETTLE_V) { if (++quiet >= 8) break; } else quiet = 0;
    }
    snap = W.snapshot(bodies);
    if (opts.calm !== false) {                        // 手番の変わり目で揺れを止める
      for (const s2 of snap) { s2.vx = 0; s2.vy = 0; s2.va = 0; }
    }
    top = Math.max(top, -W.topY(bodies));
    turn = 1 - turn;
  }
  return { loser: -1, n: qi, height: top };   // 積みきり = 引き分け
}

let pass = 0, fail = 0;
function t(name, fn) {
  try { const r = fn(); console.log(`  ${r === false ? '✗' : '✓'} ${name}${typeof r === 'string' ? ' — ' + r : ''}`);
        r === false ? fail++ : pass++; }
  catch (e) { console.log(`  ✗ ${name} — ${e.message}`); fail++; }
}
const SEEDS = [11, 22, 33, 44, 55, 66, 77, 88, 99, 123];

console.log('\n■ 本番と同じ進め方で、対局が続く長さ');
t('平均6体以上つづき、ちゃんと上に積み上がる', () => {
  // 体数だけ見ていたら「横に並べるだけ」を見逃した（実行係の検証で発覚）。
  // ペンギン1体 ≒ 69px なので、高さを段数に直して一緒に測る。
  let tot = 0, mx = 0, floors = 0;
  for (const s of SEEDS) {
    const r = playMatch(2, 2, s);
    tot += r.n; mx = Math.max(mx, r.n); floors += r.height / 69;
  }
  const avg = tot / SEEDS.length, fl = floors / SEEDS.length;
  console.log(`      平均${avg.toFixed(1)}体・最長${mx}体・高さ平均${fl.toFixed(2)}段`);
  if (avg < 6) return false;
  if (fl < 2.5) return false;              // 2段しか積めないなら「積みゲー」ではない
  return `平均${avg.toFixed(1)}体・${fl.toFixed(2)}段`;
});
t('手番の変わり目で揺れを止めても、対局が短くならない', () => {
  // 「前の手のなごりで勝手に崩れる」のは体験として理不尽なので、揺れは止める。
  // 以前は体数も伸びた（5.6→6.2）が、毎手作り直す方式にしてからは差が小さい。
  // ここで見たいのは「止めることで明らかに短くなっていないか」。
  let on = 0, off = 0;
  for (const s of SEEDS) { on += playMatch(2, 2, s).n; off += playMatch(2, 2, s, { calm: false }).n; }
  const a = on / SEEDS.length, b = off / SEEDS.length;
  console.log(`      止める=${a.toFixed(1)}体 / 止めない=${b.toFixed(1)}体`);
  return a >= b * 0.9 ? `${a.toFixed(1)}体（止めない場合の${(a / b * 100).toFixed(0)}%）` : false;
});

console.log('\n■ 難易度が強さの順になっているか（先後を入れ替えて対局）');
function duel(hi, lo) {
  let win = 0, lose = 0;
  for (const s of SEEDS) {
    let r = playMatch(hi, lo, s);          // hi が先手
    if (r.loser === 0) lose++; else if (r.loser === 1) win++;
    r = playMatch(lo, hi, s + 7000);       // hi が後手
    if (r.loser === 1) lose++; else if (r.loser === 0) win++;
  }
  return { win, lose, rate: win + lose ? win / (win + lose) : 0 };
}
t('鬼(3) は 見習い(1) に勝ち越す', () => {
  const d = duel(3, 1);
  console.log(`      鬼=${d.win}勝 見習い=${d.lose}勝`);
  return d.rate > 0.5 ? `勝率${(d.rate * 100).toFixed(0)}%` : false;
});
t('本気(2) は 見習い(1) に勝ち越す', () => {
  const d = duel(2, 1);
  console.log(`      本気=${d.win}勝 見習い=${d.lose}勝`);
  return d.rate > 0.5 ? `勝率${(d.rate * 100).toFixed(0)}%` : false;
});

console.log('\n■ どちらか一方だけが勝ち続ける展開になっていないか');
t('見習い相手なら人間側にも勝ち目がある形（AIが崩す局がある）', () => {
  let aiFell = 0;
  for (const s of SEEDS) { if (playMatch(2, 1, s).loser === 1) aiFell++; }
  return aiFell > 0 ? `10局中${aiFell}局は見習いAI側が崩した` : false;
});

console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass} PASS / ${fail} FAIL\n`);
process.exit(fail ? 1 : 0);
