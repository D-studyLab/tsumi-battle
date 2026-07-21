"use strict";
const S = require("./stack.js");
let pass = true;
function check(n, c, d) { console.log(`${c ? "PASS" : "FAIL"}  ${n}  ${d || ""}`); if (!c) pass = false; }

const PED = { x: 3, w: 3 }; // pedestal cols [3,6)
const BOUNDS = [0, 9];      // playable x-range

// T1: a single centered plank on the pedestal is stable
{
  const t = [{ x: 3, w: 3 }];
  const s = S.stabilityOracle(t, PED);
  check("T1 centered plank stable", s.stable, JSON.stringify(s));
}

// T2: a plank shoved far off the pedestal topples at the ground interface
{
  const t = [{ x: 6, w: 3 }]; // CoM at 7.5, pedestal span [3,6) -> outside
  const s = S.stabilityOracle(t, PED);
  check("T2 off-pedestal plank topples", !s.stable && s.failAt === -1, JSON.stringify(s));
}

// T3: cantilever — top plank overhangs but combined CoM stays over contact => stable;
//     push it further => topples above the interface
{
  const base = { x: 3, w: 3 };           // cols [3,6)
  const okTop = { x: 4, w: 3 };          // cols [4,7), overlaps [4,6)
  const s1 = S.stabilityOracle([base, okTop], PED);
  check("T3a mild cantilever stable", s1.stable, JSON.stringify(s1));
  const badTop = { x: 6, w: 3 };         // cols [6,9), overlaps base only at [6,6) => no contact
  const s2 = S.stabilityOracle([base, badTop], PED);
  check("T3b no-contact top topples", !s2.stable, JSON.stringify(s2));
}

// T4: canPlace requires contact with the plank below
{
  const t = [{ x: 3, w: 3 }];
  check("T4a place overlapping ok", S.canPlace(t, 4, 3), "");
  check("T4b place non-overlapping rejected", !S.canPlace(t, 7, 2), "");
}

// T5: legalMoves are all placeable and in bounds
{
  const t = [{ x: 3, w: 3 }];
  const mv = S.legalMoves(t, PED, 2, BOUNDS);
  const allOk = mv.every(x => S.canPlace(t, x, 2) && x >= 0 && x + 2 <= 10);
  check("T5 legalMoves valid & nonempty", allOk && mv.length > 0, JSON.stringify(mv));
}

// T6: AI never topples itself when a safe move exists (200 random towers)
{
  const rng = S.mulberry(12345);
  let selfTopples = 0, trials = 0;
  for (let i = 0; i < 200; i++) {
    // build a small random-but-stable tower
    let tower = [{ x: 3, w: 3 }];
    const q = S.makeQueue(rng, 3);
    let ok = true;
    for (const w of q) {
      const mv = S.legalMoves(tower, PED, w, BOUNDS).filter(x => S.stabilityOracle(S.withPlaced(tower, x, w), PED).stable);
      if (!mv.length) { ok = false; break; }
      tower = S.withPlaced(tower, mv[Math.floor(rng() * mv.length)], w);
    }
    if (!ok) continue;
    const myW = S.makeQueue(rng, 1)[0], nextW = S.makeQueue(rng, 1)[0];
    // only count trials where at least one safe move exists
    const safe = S.legalMoves(tower, PED, myW, BOUNDS).some(x => S.stabilityOracle(S.withPlaced(tower, x, myW), PED).stable);
    if (!safe) continue;
    trials++;
    const { x } = S.aiChoose(tower, PED, myW, nextW, BOUNDS, rng, 3);
    if (x == null) { selfTopples++; continue; }
    if (!S.stabilityOracle(S.withPlaced(tower, x, myW), PED).stable) selfTopples++;
  }
  check("T6 AI never self-topples when safe move exists", selfTopples === 0, `trials=${trials} selfTopples=${selfTopples}`);
}

// T7: higher-level AI is meaner — level3 leaves opponent a smaller best-margin than level1,
//     averaged over many positions (the "offensive play" the spec asks for)
{
  const rng = S.mulberry(999);
  let sum1 = 0, sum3 = 0, n = 0;
  for (let i = 0; i < 300; i++) {
    let tower = [{ x: 3, w: 3 }];
    const q = S.makeQueue(rng, 2);
    let ok = true;
    for (const w of q) {
      const mv = S.legalMoves(tower, PED, w, BOUNDS).filter(x => S.stabilityOracle(S.withPlaced(tower, x, w), PED).stable);
      if (!mv.length) { ok = false; break; }
      tower = S.withPlaced(tower, mv[Math.floor(rng() * mv.length)], w);
    }
    if (!ok) continue;
    const myW = S.makeQueue(rng, 1)[0], nextW = S.makeQueue(rng, 1)[0];
    const oppRoom = (lvl) => {
      const { x } = S.aiChoose(tower, PED, myW, nextW, BOUNDS, S.mulberry(1), lvl);
      if (x == null) return -1;
      const t2 = S.withPlaced(tower, x, myW);
      const om = S.legalMoves(t2, PED, nextW, BOUNDS)
        .map(ox => S.stabilityOracle(S.withPlaced(t2, ox, nextW), PED))
        .filter(s => s.stable).map(s => s.margin);
      return om.length ? Math.max(...om) : -1;
    };
    const r1 = oppRoom(1), r3 = oppRoom(3);
    if (r1 < 0 || r3 < 0) continue;
    sum1 += r1; sum3 += r3; n++;
  }
  check("T7 level3 leaves opponent less room than level1 (on avg)",
    n > 30 && sum3 / n <= sum1 / n + 1e-6, `n=${n} avgOppRoom L1=${(sum1/n).toFixed(2)} L3=${(sum3/n).toFixed(2)}`);
}

// T8: determinism — same seed => identical AI choice (spec requires replayable)
{
  const t = [{ x: 3, w: 3 }, { x: 4, w: 2 }];
  const a = S.aiChoose(t, PED, 3, 2, BOUNDS, S.mulberry(7), 3).x;
  const b = S.aiChoose(t, PED, 3, 2, BOUNDS, S.mulberry(7), 3).x;
  check("T8 deterministic AI choice", a === b, `${a} vs ${b}`);
}

// T9: 鬼AI (level4) out-stacks 本気AI (level3) head-to-head. Two AIs alternate
//     placing from a shared piece queue; whoever topples the tower loses. Deep AI
//     should win the majority over many games.
{
  function playGame(seed, levelA, levelB) {
    const rng = S.mulberry(seed);
    const q = S.makePieceQueue(rng, 40);
    let tower = [];
    // seed the tower with a stable first piece centered on the pedestal
    tower = S.withPlaced(tower, PED.x, q[0].w, q[0].m);
    let turn = 0; // 0 => A places next, 1 => B
    for (let i = 1; i < q.length; i++) {
      const piece = q[i], next = q[i + 1] || null, next2 = q[i + 2] || null;
      const level = turn === 0 ? levelA : levelB;
      const { x } = S.aiChoose(tower, PED, piece.w, next ? next.w : null, BOUNDS, rng, level,
        { myM: piece.m, nextM: next ? next.m : null, next2W: next2 ? next2.w : null, next2M: next2 ? next2.m : null });
      if (x == null) return turn === 0 ? 'B' : 'A'; // current player can't move => they lose
      const t2 = S.withPlaced(tower, x, piece.w, piece.m);
      if (!S.stabilityOracle(t2, PED).stable) return turn === 0 ? 'B' : 'A'; // toppled => placer loses
      tower = t2;
      turn ^= 1;
    }
    return 'draw'; // exhausted queue without a topple
  }
  let deepWins = 0, decided = 0;
  for (let g = 0; g < 400; g++) {
    // alternate who goes first to remove first-move bias
    const deepFirst = g % 2 === 0;
    const w = deepFirst ? playGame(1000 + g, 4, 3) : playGame(1000 + g, 3, 4);
    const deepSide = deepFirst ? 'A' : 'B';
    if (w === 'draw') continue;
    decided++;
    if (w === deepSide) deepWins++;
  }
  const rate = deepWins / decided;
  check("T9 鬼AI(level4) beats 本気AI(level3) >=55%", rate >= 0.55,
    `${deepWins}/${decided} = ${(rate * 100).toFixed(1)}%`);
}

// T10: mass affects toppling — a heavy top piece drags the combined center of mass
//      toward its side, so the tower topples at the GROUND interface with a smaller
//      overhang than a normal piece would. We use a WIDE base (so each contact
//      interface has slack) and a right-cantilevered top, making the ground interface
//      (the combined CoM over the pedestal) the binding constraint — isolating mass.
{
  const base = { x: 2, w: 5 };           // wide base [2,7), CoM at 4.5, over pedestal [3,6)
  // combined CoM must stay within pedestal [3,6). Push a width-3 top rightward.
  function maxStableOffset(topM) {
    let maxX = null;
    for (let x = 2; x + 3 <= 10; x++) {
      if (!S.canPlace([base], x, 3)) continue;
      const s = S.stabilityOracle([base, { x, w: 3, m: topM }], PED);
      if (s.stable) maxX = x;
    }
    return maxX;
  }
  const normalMax = maxStableOffset(1);
  const heavyMax = maxStableOffset(2);
  const featherMax = maxStableOffset(0.5);
  // heavy can't overhang further than normal; feather can go at least as far.
  // (On a 1-column integer grid the *max stable offset* is coarse, so the strict
  // proof of the mass effect is T10b/c below; here we assert the monotonic ordering.)
  check("T10 overhang ordering: heavy <= normal <= feather (max stable offset)",
    heavyMax != null && normalMax != null && featherMax != null
      && heavyMax <= normalMax && normalMax <= featherMax,
    `heavyMaxX=${heavyMax} normalMaxX=${normalMax} featherMaxX=${featherMax}`);
  // direct CoM proof at a fixed overhang: heavier top => combined CoM further right => smaller margin
  const sN = S.stabilityOracle([base, { x: 4, w: 3, m: 1 }], PED);
  const sH = S.stabilityOracle([base, { x: 4, w: 3, m: 2 }], PED);
  check("T10b heavier top => strictly smaller ground margin at same offset",
    sH.stable && sN.stable && sH.margin < sN.margin - 1e-9,
    `normal=${sN.margin.toFixed(4)} heavy=${sH.margin.toFixed(4)}`);
  // and a feather (m=0.5) should be MORE forgiving than normal
  const sF = S.stabilityOracle([base, { x: 4, w: 3, m: 0.5 }], PED);
  check("T10c feather top => strictly larger ground margin than normal",
    sF.margin > sN.margin + 1e-9, `normal=${sN.margin.toFixed(4)} feather=${sF.margin.toFixed(4)}`);
}

// T11: makePieceQueue is backward-shaped and mass factors match kinds
{
  const rng = S.mulberry(42);
  const q = S.makePieceQueue(rng, 200);
  const kindsOk = q.every(p => (p.kind === 'normal' && p.m === 1) || (p.kind === 'heavy' && p.m === 2) || (p.kind === 'feather' && p.m === 0.5));
  const widthsOk = q.every(p => p.w >= 1 && p.w <= 4);
  const heavyOnWide = q.filter(p => p.kind !== 'normal').every(p => p.w >= 2);
  check("T11 piece queue: kinds/mass/width consistent, heavy&feather only on w>=2",
    kindsOk && widthsOk && heavyOnWide, `n=${q.length}`);
}

console.log(pass ? "\nSTACK LOGIC PASS" : "\nSTACK LOGIC FAIL");
process.exit(pass ? 0 : 1);
