"use strict";
// 積みバトル v2 — 積むもの（ペンギン）の定義。
//
// v1 は「重心が支えの外に出たら崩れる」という計算式で、升目に板を置くだけだった。
// 置く前に結果が確定するので、赤/緑で「ここは崩れます」と出すしかなくなっていた。
// v2 は本物の 2D 剛体物理（Matter.js）に載せ替える。落として、当たって、回って、
// ずれる。だから置くまで分からない。
//
// ペンギンは「胴体・頭・くちばし・翼・足」を合成した1つの剛体にしてある。
// でこぼこがあること自体がゲーム性で、翼が他のペンギンに引っかかったり、
// 丸い背中で滑ったりする。凸パーツだけで組んであるので poly-decomp は要らない。
(function (root) {

  // 種ごとの体格。描画も物理も、この同じ数値から作る（見た目と当たり判定がズレない）。
  const SPECIES = [
    { id:'std',   name:'ふつう',    bw:34, bh:44, hr:13, wing:0.30, feet:1,  dens:0.0014, hint:'クセがない' },
    { id:'fat',   name:'ぽっちゃり', bw:48, bh:44, hr:13, wing:0.12, feet:1,  dens:0.0026, hint:'重い。下の段がきしむ' },
    { id:'tall',  name:'ほっそり',  bw:23, bh:58, hr:11, wing:0.22, feet:1,  dens:0.0011, hint:'背が高くて立たせにくい' },
    { id:'banzai',name:'ばんざい',  bw:32, bh:42, hr:12, wing:1.35, feet:1,  dens:0.0013, hint:'翼が引っかかる。橋にできる' },
    { id:'round', name:'まんまる',  bw:42, bh:38, hr:12, wing:0.08, feet:0,  dens:0.0016, hint:'足がない。転がる' },
    { id:'chick', name:'ヒナ',      bw:22, bh:26, hr:11, wing:0.25, feet:1,  dens:0.0009, hint:'小さくて軽い。すき間に置ける' },
  ];
  const BY_ID = {}; SPECIES.forEach(s => BY_ID[s.id] = s);

  // 王冠の寸法（頭の半径に対する倍率）。ここが次のペンギンの足場になる。
  //  crown = 上面の幅。x1.55→平均5.9体 / x1.9→6.3 / **x2.2→8.1** / x2.5→6.5
  //  tip / tipH = 両端の角。**これが無いと平らすぎて滑る。**
  //    縁なし  → 上に乗る率56%・許容6px・6体で2.43段
  //    0.30×0.80 → **61%・許容24px・3.17段**（採用）
  //  「積みバトルなのに5体置いても2段しか積み上がらない」という指摘を、
  //  体数ではなく高さで測り直して決めた値。
  const TUNE = { crown: 2.2, tip: 0.30, tipH: 0.80 };

  // 胴体の輪郭（卵型・凸）。中心が原点。
  function bodyVerts(bw, bh) {
    const x = bw / 2, y = bh / 2;
    return [
      { x: -x,        y:  0      },
      { x: -x * 0.86, y: -y * 0.66 },
      { x: -x * 0.44, y: -y      },
      { x:  x * 0.44, y: -y      },
      { x:  x * 0.86, y: -y * 0.66 },
      { x:  x,        y:  0      },
      { x:  x * 0.84, y:  y * 0.70 },
      { x:  x * 0.38, y:  y      },   // 底は平ら。尖らせると1点で接地して積めない
      { x: -x * 0.38, y:  y      },
      { x: -x * 0.84, y:  y * 0.70 },
    ];
  }

  // 剛体を組む。dir は向き（1=右向き, -1=左向き）。見た目だけでなく
  // くちばしの位置＝重心もわずかに変わるので、向きにも意味がある。
  function build(M, sp, x, y, angle, dir) {
    const { Bodies, Body, Vector } = M;
    dir = dir || 1;
    const opt = { density: sp.dens, friction: 0.9, frictionStatic: 1.4, restitution: 0,
                  frictionAir: 0.012, slop: 0.02 };
    // 頭から上は軽く作る。実物のペンギンもそうだが、何より重心が高いと
    // 何をどう置いても寝てしまって、立てて積むという遊びが成立しない。
    const light = Object.assign({}, opt, { density: sp.dens * 0.22 });
    const parts = [];

    parts.push(Bodies.fromVertices(x, y, [bodyVerts(sp.bw, sp.bh)],
      Object.assign({}, opt, { density: sp.dens * 1.5, label: 'body' }), true));

    const hy = y - sp.bh / 2 - sp.hr * 0.34;
    parts.push(Bodies.circle(x, hy, sp.hr, Object.assign({}, light, { label: 'head' })));

    // 王冠（D-Study Lab のマスコットのやつ）。飾りではなく、これが上面になる。
    // 頭が丸いだけだと次のペンギンが滑り落ちて、そもそも積めるゲームにならない。
    const cw = sp.hr * TUNE.crown, ch = sp.hr * 0.5, cy = hy - sp.hr - ch / 2 + ch * 0.55;
    parts.push(Bodies.fromVertices(x, cy, [[
      { x: -cw / 2,        y:  ch / 2 },
      { x: -cw / 2 * 0.86, y: -ch / 2 },
      { x:  cw / 2 * 0.86, y: -ch / 2 },
      { x:  cw / 2,        y:  ch / 2 },
    ]], Object.assign({}, light, { label: 'crown' }), true));

    // 王冠の両端の角。ただの飾りに見えるが、これが無いと**平らすぎて滑る**。
    // 測ったら、真上に落として上に乗る率が47%、許容誤差が左右±4pxしかなかった。
    // 縁を立てて皿にすると、少しずれても受け止められる。
    const tw = Math.max(2.5, sp.hr * TUNE.tip), th = sp.hr * TUNE.tipH;
    for (const s of [-1, 1]) {
      parts.push(Bodies.rectangle(x + s * (cw / 2 - tw / 2) * 0.96, cy - ch / 2 - th / 2 + 0.5,
                                  tw, th, Object.assign({}, light, { label: 'tip' })));
    }

    // くちばし（前に突き出す＝重心が少し前に寄る）
    const bx = x + dir * (sp.hr * 0.75);
    parts.push(Bodies.fromVertices(bx, hy + sp.hr * 0.12, [[
      { x: 0, y: -sp.hr * 0.30 }, { x: dir * sp.hr * 0.62, y: 0 }, { x: 0, y: sp.hr * 0.30 },
    ]], Object.assign({}, light, { label: 'beak' }), true));

    // 翼（左右）。wing が大きいほど横に広がって、他のペンギンに引っかかる。
    const wl = sp.bh * 0.46, ww = Math.max(5, sp.bw * 0.17);
    for (const s of [-1, 1]) {
      const a = s * sp.wing;
      const cx = x + s * (sp.bw / 2) * 0.92 + Math.sin(a) * s * wl * 0.35;
      const cy = y - sp.bh * 0.06 + Math.cos(sp.wing) * wl * 0.30;
      parts.push(Bodies.rectangle(cx, cy, ww, wl, Object.assign({ angle: -a, label: 'wing' }, opt)));
    }

    // 足（あるとでこぼこして噛み合う。まんまるは足なしで転がる）
    // 足。接地の幅がそのまま「立っていられるか」になるので、見た目より少し大きい。
    if (sp.feet) {
      const fw = sp.bw * 0.40, fh = Math.max(4, sp.bh * 0.11);
      for (const s of [-1, 1]) {
        parts.push(Bodies.rectangle(x + s * sp.bw * 0.31, y + sp.bh / 2 + fh * 0.35, fw, fh,
          Object.assign({}, opt, { density: sp.dens * 2.2, label: 'foot' })));  // 足が重い＝重心が低い
      }
    }

    const b = Body.create(Object.assign({ parts }, opt));
    Body.setPosition(b, Vector.create(x, y));
    if (angle) Body.setAngle(b, angle);
    b.plugin = { sp: sp.id, dir };
    return b;
  }

  // 積むペンギンの列。序盤はやさしい種だけ、進むほどクセの強いのが混ざる。
  function makeQueue(rng, n) {
    const easy = ['std', 'std', 'fat', 'chick'];
    const all  = ['std', 'fat', 'tall', 'banzai', 'round', 'chick'];
    const q = [];
    for (let i = 0; i < n; i++) {
      const pool = i < 4 ? easy : all;
      q.push({ sp: pool[Math.floor(rng() * pool.length)], dir: rng() < 0.5 ? -1 : 1 });
    }
    return q;
  }

  const api = { SPECIES, BY_ID, bodyVerts, build, makeQueue, TUNE };
  if (typeof module !== 'undefined') module.exports = api;
  else root.PENGUIN = api;
})(typeof window !== 'undefined' ? window : globalThis);
