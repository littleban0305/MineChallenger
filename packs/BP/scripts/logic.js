// 不依賴遊戲本體的純計算，方便用 Node 測試。
import { RIFLE, MOVE, HITBOX, MATCH } from "./config.js";

const RAD = Math.PI / 180;
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function damageAt(distance, isHead) {
  const d = isHead ? RIFLE.headDamage : RIFLE.bodyDamage;
  return lerp(d.near, d.far, clamp((distance - RIFLE.falloffStart) / (RIFLE.falloffEnd - RIFLE.falloffStart), 0, 1));
}

/** 在半角 degrees 的圓錐內均勻偏移方向。 */
export function spread(dir, degrees, random = Math.random) {
  if (degrees <= 0) return dir;
  const angle = Math.sqrt(random()) * degrees * RAD, around = random() * 2 * Math.PI;
  const up = Math.abs(dir.y) > 0.99 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const a = normalize(cross(up, dir)), b = cross(dir, a), s = Math.sin(angle), c = Math.cos(angle);
  const u = Math.cos(around) * s, v = Math.sin(around) * s;
  return normalize({ x: dir.x * c + a.x * u + b.x * v, y: dir.y * c + a.y * u + b.y * v, z: dir.z * c + a.z * u + b.z * v });
}
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export function normalize(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function hitboxFor(stance) {
  if (stance === "slide") return { height: MOVE.slide.height, head: MOVE.slide.headHeight };
  return { height: stance === "sneak" ? HITBOX.sneak : HITBOX.stand, head: HITBOX.head };
}

/** 射線與站在 feet 的角色相交；回傳 { distance, head } 或 undefined。 */
export function rayHitsBody(origin, dir, feet, stance) {
  const { height, head } = hitboxFor(stance), r = HITBOX.width / 2;
  const min = { x: feet.x - r, y: feet.y, z: feet.z - r }, max = { x: feet.x + r, y: feet.y + height, z: feet.z + r };
  let near = 0, far = Infinity;
  for (const k of ["x", "y", "z"]) {
    if (Math.abs(dir[k]) < 1e-9) {
      if (origin[k] < min[k] || origin[k] > max[k]) return undefined;
      continue;
    }
    const a = (min[k] - origin[k]) / dir[k], b = (max[k] - origin[k]) / dir[k];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) return undefined;
  }
  return { distance: near, head: origin.y + dir.y * near >= feet.y + height - head };
}

export const slideSpeed = (tick) => lerp(MOVE.slide.startSpeed, MOVE.slide.endSpeed, tick / MOVE.slide.ticks);

/** 回合勝負：a、b 是兩人的血量。尚未結束回傳 undefined；平手隨機選一人。 */
export function roundWinner(a, b, timeUp, random = Math.random) {
  if (a > 0 && b > 0 && !timeUp) return undefined;
  if (a <= 0 && b <= 0) return random() < 0.5 ? 0 : 1;
  if (a !== b) return a > b ? 0 : 1;
  return random() < 0.5 ? 0 : 1;
}

/** 炸彈爆炸時對自己的推力；離爆點越近越強，超出範圍回傳 undefined。 */
export function blastPush(bomb, body, cfg) {
  const d = { x: body.x - bomb.x, y: body.y - bomb.y, z: body.z - bomb.z }, dist = Math.hypot(d.x, d.y, d.z);
  if (dist > cfg.radius) return undefined;
  const k = 1 - 0.6 * (dist / cfg.radius), flat = Math.hypot(d.x, d.z) || 1;
  const side = Math.min(1, Math.hypot(d.x, d.z) / 1.5) * cfg.pushSide * k; // 正上方時只往上
  return { x: (d.x / flat) * side, z: (d.z / flat) * side, y: cfg.pushUp * k };
}

const pad = (v, n) => String(Math.max(0, Math.ceil(v))).slice(-n).padStart(n, "0");
export const clockText = (seconds) => `${Math.floor(seconds / 60)}:${pad(seconds % 60, 2)}`;

/**
 * 固定寬度的 HUD 資料；欄位順序和寬度（位元組，§ 佔 2）必須和 tools/generate.py 的 FIELDS 相同。
 * 介面引擎會把純數字當成算式，所以文字都帶顏色碼、後面用 | 補滿，圖檔代號都含字母。
 */
export function encodeHud(h) {
  const cap = (v) => Math.min(Math.max(0, Math.ceil(v)), MATCH.maxHealth);
  const bar = (v) => "x" + pad(cap(v), 3), text = (v, n) => ("§f" + v).padEnd(n - 1, "|"), letter = (i) => "abcd"[i];
  return "mch:on:" + bar(h.hp) + bar(h.enemyHp) + text(cap(h.hp), 6) + text(cap(h.enemyHp), 6) + text(Math.min(h.score, 9), 4) + text(Math.min(h.enemyScore, 9), 4) +
    text(clockText(Math.ceil(h.time)), 7) + letter(h.slot) + text(h.mag, 6) + text(h.reserve, 6) + letter(h.avatar) + letter(h.enemyAvatar);
}
export const HUD_OFF = "mch:off";
