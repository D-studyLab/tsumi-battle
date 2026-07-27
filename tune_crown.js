"use strict";
// 王冠の「縁」の大きさを決める。
//
// 実行係の検証で「5体置いても2段しか積み上がらない＝横に並んでいるだけ」と
// 出た。測ったら、真上に落として上に乗る率が47%、しかも許容誤差が左右±4px。
// 人間が狙って当てられる幅ではない。王冠に縁を立てて皿にすると受け止められる。
// どのくらいの縁がいいかを、実際に積ませて決める。
const M = require('./matter.min.js');
const P = require('./penguins.js');
const W = require('./world.js');

const KINDS = ['std', 'fat', 'tall', 'banzai', 'round', 'chick'];

function landed(sp1, sp2, dx, ang) {
  const r1 = W.simulate(M, [], { x: 0, angle: 0, sp: sp1, dir: 1 });
  if (r1.fell) return false;
  const top = r1.snap[r1.snap.length - 1];
  const r2 = W.simulate(M, r1.snap, { x: top.x + dx, angle: ang || 0, sp: sp2, dir: 1 });
  return !r2.fell && (r2.height - r1.height) > 30;
}

// ① 6種×6種を真上に落として、上に乗る率
function pairRate() {
  let ok = 0, n = 0;
  for (const a of KINDS) for (const b of KINDS) { n++; if (landed(a, b, 0, 0)) ok++; }
  return ok / n;
}

// ② どれだけずれても受け止められるか（ふつうの上にふつう）
function tolerance() {
  let w = 0;
  for (let dx = -18; dx <= 18; dx += 2) if (landed('std', 'std', dx, 0)) w += 2;
  return w;
}

// ③ AIに任せたとき、6体でどれだけ高くなるか（段数）
function heightPerSix() {
  let tot = 0, k = 0;
  for (const seed of [11, 22, 33, 44, 55, 66]) {
    const rng = W.mulberry(seed);
    const q = P.makeQueue(rng, 30);
    let snap = [], n = 0, h = 0;
    for (let i = 0; i < q.length && n < 6; i++) {
      const c = W.choose(M, snap, q[i], q[i + 1], 2, rng);
      const r = W.simulate(M, snap, c.move);
      if (r.fell) break;
      snap = r.snap; h = r.height; n++;
    }
    if (n >= 4) { tot += h / 69; k++; }     // ペンギン1体 ≒ 69px
  }
  return k ? tot / k : 0;
}

console.log('\n縁の幅(tip) × 高さ(tipH) を振って測る');
console.log('  tip  tipH | 乗る率 | 許容幅 | 6体の段数');
console.log('  -----------+--------+--------+----------');
const rows = [];
for (const tip of [0, 0.22, 0.30, 0.40]) {
  for (const tipH of [0.30, 0.42, 0.60, 0.80]) {
    if (tip === 0 && tipH !== 0.30) continue;      // 縁なしは1回だけ
    P.TUNE.tip = tip; P.TUNE.tipH = tipH;
    const r = { tip, tipH, rate: pairRate(), tol: tolerance(), h: heightPerSix() };
    rows.push(r);
    console.log(`  ${tip.toFixed(2)} ${tipH.toFixed(2)} |  ${(r.rate * 100).toFixed(0).padStart(3)}%  |  ${String(r.tol).padStart(3)}px |  ${r.h.toFixed(2)}段`);
  }
}
// 段数を主、乗る率と許容幅を従で採点
rows.sort((a, b) => (b.h * 2 + b.rate * 3 + b.tol / 24) - (a.h * 2 + a.rate * 3 + a.tol / 24));
console.log(`\n  → いちばん良い: tip=${rows[0].tip} tipH=${rows[0].tipH}`
  + `（乗る率${(rows[0].rate * 100).toFixed(0)}% 許容${rows[0].tol}px ${rows[0].h.toFixed(2)}段）\n`);
