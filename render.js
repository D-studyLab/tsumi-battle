"use strict";
// ペンギンの描き方。ゲーム本体と OG画像づくりの両方から使う。
//
// 形は penguins.js が組んだ剛体パーツをそのままなぞる。飾りを足すときも、
// 当たり判定の外に大きくはみ出すものは描かない（見た目と物理がズレると、
// 「そこに当たってないのに崩れた」という理不尽になる）。
(function (root) {

  const P = root.PENGUIN;
  let ctx = null, view = null;   // view: { scale(), toScreen(x,y) }

  function init(c, v) { ctx = c; view = v; }

  function poly(vs, fill, stroke) {
    ctx.beginPath();
    for (let i = 0; i < vs.length; i++) {
      const s = view.toScreen(vs[i].x, vs[i].y);
      i ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]);
    }
    ctx.closePath();
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.2; ctx.stroke(); }
  }

  // パーツは penguins.js が label を持たせているので、順序に依存せず引ける。
  // （インデックスで書いていたら、王冠に縁を足した時点で全部ズレた）
  function pick(parts, label) { return parts.filter(p => p.label === label); }

  function penguin(b, ghost) {
    const scale = view.scale();
    const parts = b.parts.length > 1 ? b.parts.slice(1) : b.parts;
    const sp = P.BY_ID[b.plugin.sp], dir = b.plugin.dir, ang = b.angle;
    ctx.globalAlpha = ghost ? 0.5 : 1;
    const body = pick(parts, 'body')[0], head = pick(parts, 'head')[0];
    const crown = pick(parts, 'crown')[0];
    const INK = "#0d1017", COAT = "#2b3241", COAT2 = "#3a4354";

    for (const f of pick(parts, 'foot')) poly(f.vertices, "#E8A33D", INK);   // 足
    poly(body.vertices, COAT, INK);                                          // 胴体

    const c = view.toScreen(body.position.x, body.position.y);               // お腹
    ctx.save(); ctx.translate(c[0], c[1]); ctx.rotate(ang);
    ctx.fillStyle = "#f4f1e8";
    ctx.beginPath();
    ctx.ellipse(0, sp.bh * 0.11 * scale, sp.bw * 0.25 * scale, sp.bh * 0.30 * scale, 0, 0, 7);
    ctx.fill(); ctx.restore();

    for (const w of pick(parts, 'wing')) poly(w.vertices, COAT2, INK);       // 翼
    for (const k of pick(parts, 'beak')) poly(k.vertices, "#E8A33D", INK);   // くちばし

    const h = view.toScreen(head.position.x, head.position.y);               // 頭
    ctx.beginPath(); ctx.arc(h[0], h[1], sp.hr * scale, 0, 7);
    ctx.fillStyle = COAT; ctx.fill();
    ctx.strokeStyle = INK; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.save(); ctx.translate(h[0], h[1]); ctx.rotate(ang);
    ctx.fillStyle = "#f4f1e8";                                               // ほお
    ctx.beginPath();
    ctx.ellipse(dir * sp.hr * 0.34 * scale, sp.hr * 0.30 * scale,
                sp.hr * 0.46 * scale, sp.hr * 0.36 * scale, 0, 0, 7); ctx.fill();
    ctx.beginPath();                                                         // 目
    ctx.arc(dir * sp.hr * 0.30 * scale, -sp.hr * 0.16 * scale, sp.hr * 0.30 * scale, 0, 7); ctx.fill();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(dir * sp.hr * 0.37 * scale, -sp.hr * 0.16 * scale, sp.hr * 0.155 * scale, 0, 7); ctx.fill();
    ctx.restore();

    // 王冠。上面が平らなのは、そこが次のペンギンの足場だから。
    // 両端の角も飾りではなく、乗ったペンギンが横に逃げないための縁
    // （これが無いと許容誤差が左右4pxしかなく、狙っても積めない）。
    poly(crown.vertices, "#f2c766", "#9d7420");
    for (const t of pick(parts, 'tip')) poly(t.vertices, "#f7d98a", "#9d7420");
    const cp = view.toScreen(crown.position.x, crown.position.y);
    ctx.save(); ctx.translate(cp[0], cp[1]); ctx.rotate(ang);
    ctx.fillStyle = "#e07a5f";                                               // 冠の石
    ctx.beginPath(); ctx.arc(0, 0, Math.max(1.2, sp.hr * 0.12 * scale), 0, 7); ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // 夜空と氷の背景（ゲーム画面と OG画像で同じ空にする）
  function sky(w, h, drift) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#0b0d14"); g.addColorStop(0.62, "#111725"); g.addColorStop(1, "#16202f");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#ffffff16";
    for (let i = 0; i < 44; i++) {
      const sx = ((i * 97) % 400) / 400 * w;
      let sy = ((i * 53) % 300) / 300 * h * 0.75 + (drift || 0);
      sy = ((sy % h) + h) % h;
      ctx.fillRect(sx, sy, 1.6, 1.6);
    }
  }

  root.RENDER = { init, poly, penguin, sky };
})(typeof window !== 'undefined' ? window : globalThis);
