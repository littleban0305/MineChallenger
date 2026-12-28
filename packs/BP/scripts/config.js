// 所有可調整的數值都集中在這裡。單位：1 秒 = 20 tick，1 格 = 1 方塊。

/** 【規格書】突擊步槍 R01 —— 直接照 SPEC.md，不要隨意更改。 */
export const RIFLE = {
  item: "mch:assault_rifle",
  bodyDamage: { near: 12, far: 6 },
  headDamage: { near: 15, far: 7.5 },
  fireIntervalTicks: 2, //      0.10 秒／發
  magazine: 20,
  reserve: 100,
  reloadSeconds: 1.56,
  drawSeconds: 0.65,
  moveMultiplier: 0.9, //       移動速度懲罰 -10%
  hipSpreadDegrees: 1.0,
  aimSpreadDegrees: 0.0,
  // 【暫定】規格沒有寫，由製作者先決定
  falloffStart: 15, //          這個距離以內是最高傷害
  falloffEnd: 40, //            這個距離以外是最低傷害
  range: 100,
  aimMoveMultiplier: 0.6, //    開鏡時移動再乘上 0.6
  aimZoom: 1.4, //              開鏡放大倍率
};

/** 【規格書】回合規則 */
export const MATCH = {
  roundSeconds: 90,
  maxHealth: 150,
  roundsToWin: 5,
  // 【暫定】
  countdownSeconds: 3,
  roundEndSeconds: 3,
};

/** 移動。跑步速度＝麥塊預設；其餘【暫定】。速度單位是「格／tick」。 */
export const MOVE = {
  baseWalk: 0.1, //             麥塊移動屬性的預設值
  sprintMultiplier: 1.3, //     麥塊跑步是走路的 1.3 倍
  slide: {
    startSpeed: 0.85, //        約每秒 17 格
    endSpeed: 0.35,
    ticks: 12, //               0.6 秒
    cooldownTicks: 20, //       滑鏟結束後 1 秒
    height: 0.9, //             受擊高度減半（站立 1.8）
    headHeight: 0.35,
  },
  slopeJump: { forward: 1.1, up: 0.5, graceTicks: 4 }, // 大約跳 8～9 格
};

export const HITBOX = { width: 0.6, stand: 1.8, sneak: 1.5, head: 0.45 };

export const SLOPE_BLOCK = "mch:slope";
export const FLOOR_BLOCK = "mch:tile";
