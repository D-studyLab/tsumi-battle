"use strict";
// 積みバトル v2 — 盤面のルールと AI。
//
// 大事な考え方：ゲーム本体も AI も、まったく同じ `simulate()` を通す。
// AI は「頭の中で同じ世界をもう一度作って、実際に落としてみる」ことしかしない。
// v1 のように AI だけが知っている計算式は存在しないので、AI が読めることは
// プレイヤーも読めるし、AI が読み違えることもある。
(function (root) {

  const isNode = (typeof module !== 'undefined' && module.exports);
  const P = isNode ? require('./penguins.js') : root.PENGUIN;

  const CFG = {
    // 台座。狭いと序盤で押し出されて自滅する。素朴に遊ぶ人の勝率で測ったら
    //   170 → 15% ／ 200 → 20% ／ **230 → 30%**（AI同士も 7.3体3.39段 → 9.1体3.51段）
    // 260 まで広げると 12.7体になって1局が間延びするので、230 で止めた。
    PED_W: 230, PED_H: 44,
    GROUND_Y: 0,             // 台座の上面（世界座標の基準）
    FALL_Y: 220,             // これより下に落ちたら「落下」
    XMIN: -150, XMAX: 150,   // 落とせる横の範囲
    DROP_H: 74,              // 塔のてっぺんから、どれだけ上で離すか
    SETTLE_V: 0.34,          // これ以下の速さになったら「落ち着いた」
    MAX_STEPS: 240,          // 落ち着かなくても、ここで打ち切る
    DT: 1000 / 60,
  };

  // ---- 盤面の保存と復元 -------------------------------------------------
  // Matter.js に巻き戻しはないので、AI が試すときは毎回この形から世界を作り直す。
  function snapshot(bodies) {
    return bodies.map(b => ({
      sp: b.plugin.sp, dir: b.plugin.dir,
      x: b.position.x, y: b.position.y, a: b.angle,
      vx: b.velocity.x, vy: b.velocity.y, va: b.angularVelocity,
    }));
  }

  function makeWorld(M, snap) {
    const engine = M.Engine.create();
    engine.gravity.y = 1;
    engine.positionIterations = 8;
    engine.velocityIterations = 6;
    engine.enableSleeping = true;   // 積み終わったペンギンは眠る＝微振動で永久に揺れ続けない
    const ped = M.Bodies.rectangle(0, CFG.GROUND_Y + CFG.PED_H / 2, CFG.PED_W, CFG.PED_H,
      { isStatic: true, friction: 0.8, label: 'ped' });
    M.Composite.add(engine.world, ped);
    const bodies = (snap || []).map(s => {
      const b = P.build(M, P.BY_ID[s.sp], s.x, s.y, s.a, s.dir);
      M.Body.setVelocity(b, { x: s.vx, y: s.vy });
      M.Body.setAngularVelocity(b, s.va);
      M.Composite.add(engine.world, b);
      return b;
    });
    return { engine, ped, bodies };
  }

  // 塔のてっぺん（いちばん上にある点の y。何も無ければ台座の上面）
  function topY(bodies) {
    let t = CFG.GROUND_Y;
    for (const b of bodies) if (b.bounds.min.y < t) t = b.bounds.min.y;
    return t;
  }

  function maxSpeed(bodies) {
    let m = 0;
    for (const b of bodies) {
      if (b.isSleeping) continue;
      const v = Math.hypot(b.velocity.x, b.velocity.y) + Math.abs(b.angularVelocity) * 8;
      if (v > m) m = v;
    }
    return m;
  }

  function anyFell(bodies) {
    for (const b of bodies) if (b.position.y > CFG.FALL_Y) return true;
    return false;
  }

  // ---- 1手を実際に落としてみる ------------------------------------------
  // 戻り値: { fell(誰かが落ちた), steps, snap(結果の盤面), height(塔の高さ), wobble(まだ揺れている量) }
  function simulate(M, snap, move, maxSteps) {
    const w = makeWorld(M, snap);
    const sp = P.BY_ID[move.sp];
    const y = topY(w.bodies) - CFG.DROP_H;
    const b = P.build(M, sp, move.x, y, move.angle, move.dir);
    M.Composite.add(w.engine.world, b);
    w.bodies.push(b);

    const lim = maxSteps || CFG.MAX_STEPS;
    let i = 0, quiet = 0;
    for (; i < lim; i++) {
      M.Engine.update(w.engine, CFG.DT);
      if (anyFell(w.bodies)) return { fell: true, steps: i, snap: null, height: 0, wobble: 99 };
      // 落とした直後は必ず動いているので、接地してから静止を数える
      if (i > 20 && maxSpeed(w.bodies) < CFG.SETTLE_V) { if (++quiet >= 8) break; }
      else quiet = 0;
    }
    const fell = anyFell(w.bodies);
    let m = 0, mx = 0, lo = Infinity, hi = -Infinity;
    for (const b of w.bodies) {
      m += b.mass; mx += b.mass * b.position.x;
      lo = Math.min(lo, b.bounds.min.x); hi = Math.max(hi, b.bounds.max.x);
    }
    return {
      fell, steps: i,
      snap: fell ? null : snapshot(w.bodies),
      height: CFG.GROUND_Y - topY(w.bodies),
      wobble: maxSpeed(w.bodies),
      comX: m > 0 ? mx / m : 0,        // 塔全体の重心（台座の中心からズレるほど危ない）
      spread: hi - lo,                 // 横への広がり（広げるほど置き場所を使い切る）
      settled: quiet >= 8,
    };
  }

  // ---- AI ---------------------------------------------------------------
  // レベル1: 落ちない手を1つ見つけたら、それでいい（読みなし）
  // レベル2: 落ちない手のうち、いちばん揺れが小さい手
  // レベル3: そのうえで「相手が次に置きにくくなる」手を選ぶ（1手先読み）
  // 本気(2)の angs を [-0.5,0,0.5] → [0] にした。理由は実測で、素朴に打つ人（てっぺんの
  // 真上・角度0）の勝率が seed120個で 5.8% → 14.2% に上がるから。
  //   いまのまま 5.8% / 角度をやめる 14.2% / xs 11→5 が 9.2% / jitter 0.15→0.55 が 7.5%
  // jitter（評価をわざとぶらす）はほとんど効かない。ぶらしても「落ちない手」の中から
  // 選ぶので、順位が入れ替わっても崩れないため。AIを鈍くする方向では人間は勝てない。
  // これで 見習い20% / 本気14% / 鬼5% になり、人間の側から見ても3段の階段になる。
  // （その前は本気4.7%・鬼5.3%で、遊ぶ人には区別がつかなかった）
  const LEVELS = {
    1: { xs: 7,  angs: [0],                    look: 0, jitter: 0.55 },
    2: { xs: 11, angs: [0],                    look: 0, jitter: 0.15 },
    3: { xs: 13, angs: [-0.8, -0.35, 0, 0.35, 0.8], look: 1, jitter: 0 },
  };

  function candidates(M, snap, piece, lv) {
    const cfg = LEVELS[lv] || LEVELS[2];
    // 塔がある範囲の周りを厚めに探す（宙に落としても意味がないので）
    let lo = -CFG.PED_W / 2 - 20, hi = CFG.PED_W / 2 + 20;
    for (const s of (snap || [])) { lo = Math.min(lo, s.x - 34); hi = Math.max(hi, s.x + 34); }
    lo = Math.max(CFG.XMIN, lo); hi = Math.min(CFG.XMAX, hi);
    const out = [];
    for (let i = 0; i < cfg.xs; i++) {
      const x = lo + (hi - lo) * (cfg.xs === 1 ? 0.5 : i / (cfg.xs - 1));
      for (const a of cfg.angs) out.push({ x, angle: a, sp: piece.sp, dir: piece.dir });
    }
    return out;
  }

  function choose(M, snap, piece, nextPiece, lv, rng) {
    const cfg = LEVELS[lv] || LEVELS[2];
    const cands = candidates(M, snap, piece, lv);

    // 見習いは「乗ればいい」だけ。候補を順不同に見て、最初に落ちなかった手で決める。
    // 上位の手を選ばないので、高くも積まないし、相手のことも考えない。
    // ここを「安全手を3つ試して一番マシなもの」にしていたら、素朴に遊ぶ人の
    // 勝率が25%しかなかった（初見が1度も勝てないと2回目を遊んでもらえない）。
    if (lv === 1) {
      const bag = cands.slice();
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const t = bag[i]; bag[i] = bag[j]; bag[j] = t;
      }
      for (const c of bag) {
        if (!simulate(M, snap, c, 170).fell) return { move: c, tried: cands.length, safe: 1 };
      }
      return { move: bag[0], desperate: true };
    }

    const ok = [];
    for (const c of cands) {
      const r = simulate(M, snap, c, lv === 1 ? 170 : CFG.MAX_STEPS);
      if (r.fell) continue;
      // 揺れていない・高く積む・重心が台座の真上・横に広げすぎない。
      // 高さの係数を 0.008 にしていたら、AIが「横に並べるだけ」を選んでいた。
      // 実測: 0.008→7.4体/3.61段 ／ **0.02→8.7体/3.67段** ／ 0.04→6.1体/3.34段
      let score = -r.wobble * 2.0 + r.height * 0.02
                - Math.abs(r.comX) * 0.03 - Math.max(0, r.spread - CFG.PED_W) * 0.03;
      ok.push({ move: c, res: r, score });
      // レベル1は、ちゃんと乗る手が見つかった時点で満足する（弱さの正体）
      if (lv === 1 && ok.length >= 3) break;
    }
    if (!ok.length) return { move: cands[Math.floor(rng() * cands.length)], desperate: true };

    // 1手先読み: この形を渡されたとき、相手はどれくらい置けるか。
    // 置ける手が少ない形ほど、相手には嫌な形。
    if (cfg.look && nextPiece) {
      ok.sort((a, b) => b.score - a.score);
      for (const o of ok.slice(0, 6)) {
        const oc = candidates(M, o.res.snap, nextPiece, 2);
        let safe = 0;
        for (const c2 of oc) if (!simulate(M, o.res.snap, c2, 150).fell) safe++;
        o.oppRoom = safe / oc.length;
        o.score -= o.oppRoom * 1.6;
      }
    }
    ok.sort((a, b) => b.score - a.score);
    const i = (cfg.jitter && rng() < cfg.jitter) ? Math.min(ok.length - 1, 1 + Math.floor(rng() * 2)) : 0;
    return { move: ok[i].move, score: ok[i].score, tried: cands.length, safe: ok.length };
  }

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  const api = { CFG, snapshot, makeWorld, topY, maxSpeed, anyFell, simulate,
                candidates, choose, LEVELS, mulberry };
  if (isNode) module.exports = api; else root.WORLD = api;
})(typeof window !== 'undefined' ? window : globalThis);
