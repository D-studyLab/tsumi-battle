"use strict";
// AI の思考は別スレッドで走らせる。
//
// AI は候補を1つずつ「実際に落としてみる」ので、盤面によっては 30 回以上
// 物理シミュレーションを回す。これをメインスレッドでやると、その間ずっと
// 画面が固まる（実測でタブが応答しなくなった）。ここに逃がすと、考えている
// 最中もペンギンは揺れているし、画面は動き続ける。
importScripts("matter.min.js", "penguins.js", "world.js");

self.onmessage = function (e) {
  const d = e.data;
  const t0 = Date.now();
  let move;
  try {
    const c = WORLD.choose(Matter, d.snap, d.piece, d.next, d.level, WORLD.mulberry(d.seed));
    move = c.move;
  } catch (err) {
    move = null;
  }
  self.postMessage({ id: d.id, move: move, ms: Date.now() - t0 });
};
