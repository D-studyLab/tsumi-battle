"use strict";
// 「王冠の上に乗せたら、ちゃんと上に積み上がるか」を測る。
//
// これまで「AI同士で何体積めたか」で調整していたが、体数は横に並べても増える。
// 実行係の検証で「5体置いても2段ぶんしか高くならない＝横に並んでいるだけ」と
// 指摘されて、指標が間違っていたことが分かった。ここでは高さで測る。
const M = require('./matter.min.js');
const P = require('./penguins.js');
const W = require('./world.js');
const C = W.CFG;

// 1体目を置き、その真上（王冠の真上）に2体目を落とす。上に乗ったか？
function stackOnCrown(sp1, sp2, dx, angle) {
  const r1 = W.simulate(M, [], { x: 0, angle: 0, sp: sp1, dir: 1 });
  if (r1.fell) return null;
  const base = r1.height;                        // 1体だけの高さ
  const topBody = r1.snap[r1.snap.length - 1];
  const r2 = W.simulate(M, r1.snap, { x: topBody.x + dx, angle: angle || 0, sp: sp2, dir: 1 });
  if (r2.fell) return { ok: false, why: 'fell', base, after: 0 };
  const gain = r2.height - base;
  // 1体ぶん（胴44＋頭）の6割以上高くなったら「上に乗った」とみなす
  return { ok: gain > 30, why: gain > 30 ? 'stacked' : 'slid', base, after: r2.height, gain };
}

const KINDS = ['std', 'fat', 'tall', 'banzai', 'round', 'chick'];

console.log('\n■ 真上に落としたとき、上に乗るか（dx=0・角度0）');
let ok = 0, tot = 0;
for (const a of KINDS) {
  const row = [];
  for (const b of KINDS) {
    const r = stackOnCrown(a, b, 0, 0);
    tot++; if (r && r.ok) ok++;
    row.push(`${b}:${r ? (r.ok ? '○' : (r.why === 'fell' ? '×落' : '△滑')) : '-'}`);
  }
  console.log(`  ${a.padEnd(7)} ${row.join(' ')}`);
}
console.log(`  → 上に乗った率 ${ok}/${tot} = ${(ok / tot * 100).toFixed(0)}%`);

console.log('\n■ 少しずらしたら（ふつうの上にふつう）');
for (const dx of [-12, -8, -4, 0, 4, 8, 12]) {
  const r = stackOnCrown('std', 'std', dx, 0);
  console.log(`  dx=${String(dx).padStart(3)}: ${r ? (r.ok ? '○ 乗った' : (r.why === 'fell' ? '× 落ちた' : '△ 滑った')) : '-'}  高さ ${r ? r.after.toFixed(0) : '-'}px（+${r ? r.gain.toFixed(0) : '-'}）`);
}

console.log('\n■ 角度をつけたら変わるか（ふつうの上にふつう・dx=0）');
for (const ang of [-0.6, -0.3, -0.15, 0, 0.15, 0.3, 0.6]) {
  const r = stackOnCrown('std', 'std', 0, ang);
  console.log(`  角度${String(ang).padStart(5)}: ${r ? (r.ok ? '○ 乗った' : (r.why === 'fell' ? '× 落ちた' : '△ 滑った')) : '-'}  +${r ? r.gain.toFixed(0) : '-'}px`);
}

console.log('\n■ 6体積んだときの高さ（AIに任せた場合）');
for (const seed of [11, 22, 33, 44, 55]) {
  const rng = W.mulberry(seed);
  const q = P.makeQueue(rng, 30);
  let snap = [], n = 0, h = 0;
  for (let i = 0; i < q.length && n < 6; i++) {
    const c = W.choose(M, snap, q[i], q[i + 1], 2, rng);
    const r = W.simulate(M, snap, c.move);
    if (r.fell) break;
    snap = r.snap; h = r.height; n++;
  }
  // ペンギン1体ぶんの高さ ≒ 69px。何段ぶんか
  console.log(`  seed${seed}: ${n}体で高さ${h.toFixed(0)}px（約${(h / 69).toFixed(1)}段）`);
}
console.log('');
