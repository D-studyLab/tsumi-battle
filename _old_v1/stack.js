"use strict";
// tsumi-battle ("積みバトル") core — deterministic-grid prototype (spec option 2).
//
// The physics is intentionally NOT a continuous rigid-body engine. It is the
// classic rigid-stack tipping criterion (the "book-stacking / overhang" model):
// at every contact interface, the center of mass of everything above must lie
// within the horizontal extent of that contact surface, otherwise the stack
// topples above that interface. This is deterministic, explainable ("重心が
// 支えの外に出たら倒れる"), and fully testable — exactly what a Day1 spike needs.
//
// The stability check is isolated behind `stabilityOracle(tower, pedestal)` so a
// future 3D cannon-es oracle (spec option 1) can be swapped in without touching
// the game loop, AI, or visualization. That seam is the whole point of building
// this version first.
(function (root) {

  function mulberry(seed) { let a = seed >>> 0;
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  // A "piece" is a horizontal plank: contiguous columns [x, x+w).
  // Mass = w * massFactor, where massFactor comes from the piece kind
  // ({x,w,m}, m defaults to 1 for backward compat — heavy=2, feather=0.5).
  // A tower is planks bottom→top: [{x, w, m?}, ...]. Pedestal is the ground plank.
  const EPS = 1e-9;

  function comAbove(tower, from) {
    // center-of-mass x and total mass of planks[from..top]
    // mass of a plank = w * (m ?? 1), so a heavier piece drags the CoM harder.
    let m = 0, mx = 0;
    for (let i = from; i < tower.length; i++) {
      const p = tower[i], c = p.x + p.w / 2;
      const mass = p.w * (p.m == null ? 1 : p.m);
      m += mass; mx += mass * c;
    }
    return m > 0 ? { m, cx: mx / m } : { m: 0, cx: 0 };
  }
  function overlap(a, b) {
    const lo = Math.max(a.x, b.x), hi = Math.min(a.x + a.w, b.x + b.w);
    return { lo, hi, ok: hi - lo > EPS };
  }

  // returns { stable, margin, failAt } — margin = smallest signed distance from a
  // CoM to the nearest edge of its support span (negative => toppled). failAt =
  // interface index that failed (-1 = ground, null = none).
  function stabilityOracle(tower, pedestal) {
    let minMargin = Infinity, failAt = null;
    // ground interface: CoM of the whole tower must sit within the pedestal top span
    {
      const { m, cx } = comAbove(tower, 0);
      if (m > 0) {
        const lo = pedestal.x, hi = pedestal.x + pedestal.w;
        const margin = Math.min(cx - lo, hi - cx);
        if (margin < minMargin) { minMargin = margin; failAt = -1; }
      }
    }
    // each stacked interface i (between plank i and i+1): CoM of planks[i+1..] over
    // the contact overlap of plank i and plank i+1
    for (let i = 0; i < tower.length - 1; i++) {
      const ov = overlap(tower[i], tower[i + 1]);
      const { cx } = comAbove(tower, i + 1);
      const lo = ov.ok ? ov.lo : (tower[i + 1].x + tower[i + 1].w / 2); // no contact = unsupported
      const hi = ov.ok ? ov.hi : lo;
      const margin = ov.ok ? Math.min(cx - lo, hi - cx) : -Infinity;
      if (margin < minMargin) { minMargin = margin; failAt = i; }
    }
    if (minMargin === Infinity) return { stable: true, margin: Infinity, failAt: null };
    return { stable: minMargin >= -EPS, margin: minMargin, failAt };
  }

  // The dropped piece rests on top of the current top plank. It must contact
  // (overlap ≥1 column) the plank below, else it can't be placed there.
  function canPlace(tower, x, w) {
    if (!tower.length) return true;
    const top = tower[tower.length - 1];
    return overlap(top, { x, w }).hi - overlap(top, { x, w }).lo > EPS;
  }
  // place a plank; optional mass factor m (default 1 = backward compatible).
  function withPlaced(tower, x, w, m) {
    return tower.concat([m == null ? { x, w } : { x, w, m }]);
  }

  // legal x-offsets for a plank of width w on the current tower (integer grid).
  function legalMoves(tower, pedestal, w, bounds) {
    const [xmin, xmax] = bounds;
    const res = [];
    for (let x = xmin; x + w <= xmax + 1; x++) {
      if (canPlace(tower, x, w)) res.push(x);
    }
    return res;
  }

  // "opponent room": best stable margin the opponent can reach with piece oppW on
  // the given tower (Infinity means only-plank/no-interface stable; -Infinity =
  // opponent has no safe move = they're stuck = best possible for us).
  function opponentBest(tower, pedestal, oppW, bounds, oppM) {
    const oppMoves = legalMoves(tower, pedestal, oppW, bounds);
    if (oppMoves.length === 0) return -Infinity;
    let best = -Infinity, anySafe = false;
    for (const ox of oppMoves) {
      const s = stabilityOracle(withPlaced(tower, ox, oppW, oppM), pedestal);
      if (s.stable && s.margin > best) { best = s.margin; anySafe = true; }
    }
    return anySafe ? best : -Infinity;
  }

  // ---- AI: pick a placement, with opponent lookahead (1-ply for L2/L3, 2-ply for L4) ----
  // For each of my legal moves: reject moves that topple now. Among the rest,
  // score = my post-move margin, minus a "meanness" term = how bad I leave the
  // opponent. L4 (鬼) additionally looks one move further (my move → opp best reply
  // → MY best reply after that), a min-max that plays two moves ahead. To stay well
  // under a frame, L4 prunes to the top-12 candidates by own-margin before deep search.
  // Ghost candidates (all evaluated moves) are returned for viz.
  // opts: { myM, nextM, next2W, next2M } — mass factors and the piece two turns out.
  function aiChoose(tower, pedestal, myW, nextW, bounds, rng, level, opts) {
    opts = opts || {};
    const myM = opts.myM, nextM = opts.nextM, next2W = opts.next2W, next2M = opts.next2M;
    const moves = legalMoves(tower, pedestal, myW, bounds);
    const cands = [];
    for (const x of moves) {
      const t2 = withPlaced(tower, x, myW, myM);
      const s2 = stabilityOracle(t2, pedestal);
      if (!s2.stable) { cands.push({ x, ownMargin: s2.margin, topples: true, score: -1e6 - rng() }); continue; }
      let oppBest = -Infinity;
      if (level >= 2 && nextW != null) {
        oppBest = opponentBest(t2, pedestal, nextW, bounds, nextM);
      }
      const mean = (level >= 2 && oppBest !== -Infinity) ? oppBest : 0;
      const score = s2.margin * 1.0 - mean * (level >= 3 ? 1.2 : 0.6)
        + (oppBest === -Infinity && level >= 2 ? 100 : 0);
      cands.push({ x, ownMargin: s2.margin, oppBest, topples: false, score });
    }
    if (!cands.length) return { x: null, cands: [] };

    // level 4 (鬼): 2-ply min-max over the pruned top candidates.
    // if every move topples, fall through to the ordinary scoring below.
    const safe = (level >= 4 && nextW != null)
      ? cands.filter(c => !c.topples).sort((a, b) => b.ownMargin - a.ownMargin).slice(0, 12)
      : [];
    if (safe.length) {
      for (const c of safe) {
        const t2 = withPlaced(tower, c.x, myW, myM);
        // opponent replies with nextW to MINIMIZE my eventual room; then I reply with next2W.
        const oppMoves = legalMoves(t2, pedestal, nextW, bounds)
          .map(ox => ({ ox, s: stabilityOracle(withPlaced(t2, ox, nextW, nextM), pedestal) }))
          .filter(o => o.s.stable);
        if (oppMoves.length === 0) { c.deep = 1e6; continue; } // opponent gets stuck = I win
        let worstForMe = Infinity; // opponent picks the reply that leaves me the least
        for (const o of oppMoves) {
          const t3 = withPlaced(t2, o.ox, nextW, nextM);
          // my best achievable margin two turns from now (with next2W if known, else this state's margin)
          const myFuture = (next2W != null)
            ? opponentBest(t3, pedestal, next2W, bounds, next2M)
            : o.s.margin;
          if (myFuture < worstForMe) worstForMe = myFuture;
        }
        c.deep = worstForMe;
      }
      safe.sort((a, b) => (b.deep - a.deep) || (b.score - a.score));
      return { x: safe[0].x, cands };
    }

    // level 1 = greedy own-margin only (no meanness); L2/L3 = use score
    cands.sort((a, b) => (level === 1 ? (b.ownMargin - a.ownMargin) : (b.score - a.score)));
    // a touch of randomness at low level so it's beatable
    const pick = (level === 1 && cands.length > 1 && rng() < 0.25) ? cands[1] : cands[0];
    return { x: pick.x, cands };
  }

  // piece kinds: normal(m=1), heavy(m=2, "重り"), feather(m=0.5, "羽根").
  const KINDS = { normal: 1, heavy: 2, feather: 0.5 };

  // piece width queue — mostly 2..4, occasional narrow "悪魔"(=1, heavy to place)
  function makeQueue(rng, n) {
    const q = [];
    for (let i = 0; i < n; i++) {
      const r = rng();
      q.push(r < 0.12 ? 1 : r < 0.5 ? 2 : r < 0.82 ? 3 : 4);
    }
    return q;
  }

  // combined piece queue: {w, kind, m}. heavy/feather only appear on wider pieces
  // so the mass twist is legible (a fat heavy plank vs a wide thin feather).
  function makePieceQueue(rng, n) {
    const widths = makeQueue(rng, n);
    return widths.map(w => {
      let kind = 'normal';
      if (w >= 2) {
        const r = rng();
        if (r < 0.18) kind = 'heavy';
        else if (r < 0.34) kind = 'feather';
      }
      return { w, kind, m: KINDS[kind] };
    });
  }

  const api = { mulberry, comAbove, overlap, stabilityOracle, canPlace, withPlaced,
    legalMoves, aiChoose, makeQueue, makePieceQueue, opponentBest, KINDS, EPS };
  if (typeof module !== 'undefined') module.exports = api;
  else root.STACK = api;
})(typeof window !== 'undefined' ? window : globalThis);
