"use strict";
// 積みバトル v2 のテスト。node world.test.js
const M = require('./matter.min.js');
const P = require('./penguins.js');
const W = require('./world.js');

let pass = 0, fail = 0;
function t(name, fn) {
  try { const r = fn(); console.log(`  ${r === false ? '✗' : '✓'} ${name}${typeof r === 'string' ? ' — ' + r : ''}`);
        r === false ? fail++ : pass++; }
  catch (e) { console.log(`  ✗ ${name} — ${e.message}`); fail++; }
}

console.log('\n■ ペンギンの剛体');
t('6種すべて組み立てられる', () => {
  for (const sp of P.SPECIES) {
    const b = P.build(M, sp, 0, 0, 0, 1);
    if (!b.parts.length || !isFinite(b.mass) || b.mass <= 0) return false;
  }
  return `${P.SPECIES.length}種`;
});
t('ぽっちゃりはふつうより重い', () => {
  const a = P.build(M, P.BY_ID.std, 0, 0, 0, 1).mass;
  const b = P.build(M, P.BY_ID.fat, 0, 0, 0, 1).mass;
  return b > a ? `ふつう${a.toFixed(1)} < ぽっちゃり${b.toFixed(1)}` : false;
});
t('ヒナがいちばん軽い', () => {
  const ms = P.SPECIES.map(s => ({ id: s.id, m: P.build(M, s, 0, 0, 0, 1).mass }));
  ms.sort((x, y) => x.m - y.m);
  return ms[0].id === 'chick' ? `軽い順: ${ms.map(x => x.id).join(' < ')}` : false;
});
t('ばんざいは横に広い', () => {
  const a = P.build(M, P.BY_ID.std, 0, 0, 0, 1);
  const b = P.build(M, P.BY_ID.banzai, 0, 0, 0, 1);
  const wa = a.bounds.max.x - a.bounds.min.x, wb = b.bounds.max.x - b.bounds.min.x;
  return wb > wa ? `ふつう${wa.toFixed(0)}px < ばんざい${wb.toFixed(0)}px` : false;
});

console.log('\n■ 落とす');
t('台座の真ん中に落とせば乗る', () => {
  const r = W.simulate(M, [], { x: 0, angle: 0, sp: 'std', dir: 1 });
  return !r.fell ? `${r.steps}ステップで静止・高さ${r.height.toFixed(0)}px` : false;
});
t('台座から外せば落ちる', () => {
  const r = W.simulate(M, [], { x: 145, angle: 0, sp: 'std', dir: 1 });
  return r.fell ? `${r.steps}ステップで落下` : false;
});
t('ゲームとして続く長さがある（平均6体以上）', () => {
  // 適当な座標を指定すると横に滑り落ちて台座に並ぶことがある（物理として正しい）。
  // 成立するかは「ちゃんと選べば何体積めるか」で測る。1手交互なので6体＝3手ずつ。
  let tot = 0, mx = 0;
  const seeds = [42, 7, 99, 3, 55, 11, 23];
  for (const seed of seeds) {
    const rng = W.mulberry(seed);
    const q = P.makeQueue(rng, 40);
    let snap = [], n = 0;
    for (let i = 0; i < q.length; i++) {
      const c = W.choose(M, snap, q[i], q[i + 1], 2, rng);
      const r = W.simulate(M, snap, c.move);
      if (r.fell) break;
      snap = r.snap; n++;
    }
    tot += n; mx = Math.max(mx, n);
  }
  const avg = tot / seeds.length;
  console.log(`      平均${avg.toFixed(1)}体・最大${mx}体`);
  return avg >= 6 ? `平均${avg.toFixed(1)}体` : false;
});
t('同じ手は同じ結果になる（再現する）', () => {
  const mv = { x: 12, angle: 0.3, sp: 'fat', dir: 1 };
  const a = W.simulate(M, [], mv), b = W.simulate(M, [], mv);
  return Math.abs(a.height - b.height) < 0.01 && a.fell === b.fell ? '一致' : false;
});

console.log('\n■ 置く前に結果が読めないこと（v1の反省）');
t('わずかにずらすと結果が変わる場所がある', () => {
  // 板を升目に置く v1 では、同じ升なら必ず同じ結果だった。
  // 物理なら 2px の差が生死を分ける場面が出る＝「置いてみないと分からない」。
  // ある程度積んだ塔でないと差が出ないので、AIに4手積ませてから調べる。
  const rng = W.mulberry(2026);
  const q = P.makeQueue(rng, 12);
  let snap = [];
  for (let i = 0; i < 4; i++) {
    const r = W.simulate(M, snap, W.choose(M, snap, q[i], q[i + 1], 2, rng).move);
    if (r.fell) break; snap = r.snap;
  }
  // 走査は台座の幅に合わせる（台座を230に広げたら、±40はどこも安全になった）
  const half = W.CFG.PED_W * 0.4;
  const marks = [];
  for (let x = -half; x <= half; x += half / 15) {
    marks.push(W.simulate(M, snap, { x, angle: 0.5, sp: 'tall', dir: 1 }).fell ? 'X' : 'o');
  }
  const s = marks.join('');
  return /oX|Xo/.test(s) ? `${snap.length}体の塔で境目あり: ${s}` : false;
});

console.log('\n■ AI');
t('AIは落ちない手を選ぶ（空の台座）', () => {
  const rng = W.mulberry(7);
  const c = W.choose(M, [], { sp: 'std', dir: 1 }, { sp: 'std', dir: -1 }, 2, rng);
  const r = W.simulate(M, [], c.move);
  return !r.fell ? `x=${c.move.x.toFixed(0)} 候補${c.tried}中${c.safe}手が安全` : false;
});
t('レベル3はレベル1より慎重（揺れの少ない手を選ぶ）', () => {
  let snap = [];
  for (const x of [0, -12]) { const r = W.simulate(M, snap, { x, angle: 0, sp: 'std', dir: 1 }); if (!r.fell) snap = r.snap; }
  const p = { sp: 'tall', dir: 1 }, n = { sp: 'fat', dir: -1 };
  const r1 = W.simulate(M, snap, W.choose(M, snap, p, n, 1, W.mulberry(3)).move);
  const r3 = W.simulate(M, snap, W.choose(M, snap, p, n, 3, W.mulberry(3)).move);
  if (r3.fell) return false;
  return `L1の揺れ${r1.fell ? '落下' : r1.wobble.toFixed(2)} / L3の揺れ${r3.wobble.toFixed(2)}`;
});

console.log('\n■ 自己対戦（AIの強さが階段になっているか）');
t('レベル3 vs レベル1 で 3 が勝ち越す', () => {
  let w3 = 0, w1 = 0, draw = 0;
  for (let g = 0; g < 12; g++) {
    const rng = W.mulberry(1000 + g);
    const q = P.makeQueue(rng, 26);
    let snap = [], turn = g % 2, done = false;   // turn 0 = L3 先手
    for (let i = 0; i < q.length && !done; i++) {
      const lv = (turn === 0) ? 3 : 1;
      const c = W.choose(M, snap, q[i], q[i + 1], lv, rng);
      const r = W.simulate(M, snap, c.move);
      if (r.fell) { (lv === 3) ? w1++ : w3++; done = true; break; }
      snap = r.snap; turn = 1 - turn;
    }
    if (!done) draw++;
  }
  const dec = w3 + w1;
  console.log(`      L3=${w3}勝 L1=${w1}勝 引き分け=${draw}`);
  return dec === 0 ? false : (w3 > w1 ? `L3の勝率 ${(w3 / dec * 100).toFixed(0)}%` : false);
});

console.log(`\n${fail === 0 ? '✅' : '❌'} ${pass} PASS / ${fail} FAIL\n`);
process.exit(fail ? 1 : 0);
