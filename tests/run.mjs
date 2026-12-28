// node --test tests/run.mjs
import { register } from "node:module"; import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
register("./hooks.mjs", import.meta.url);
const S = await import("./mock-server.mjs"), { queue } = await import("./mock-ui.mjs");
const L = await import("../packs/BP/scripts/logic.js"), { layout } = await import("../packs/BP/scripts/arena.js");
const { duplicateButton } = await import("../packs/BP/scripts/settings.js");
await import("../packs/BP/scripts/main.js");
const { world, system, step, Player } = S;
let command; system.beforeEvents.startup.fire({ customCommandRegistry: { registerCommand: (d, f) => { command = f; } } });

const hud = (p) => { const t = p.title.slice(6); return { on: t[0], hp: +t.slice(1, 4).replaceAll("_", ""), enemy: +t.slice(4, 7).replaceAll("_", ""), sc: t[7] + ":" + t[8], time: t.slice(9, 13), slot: t[13], mag: t.slice(14, 17).replaceAll("_", ""), res: t.slice(17, 20).replaceAll("_", ""), gun: t[20], len: t.length }; };
const swing = (p, src = "Attack") => world.afterEvents.playerSwingStart.fire({ player: p, swingSource: src });
const use = (p, on) => world.afterEvents[on ? "itemStartUse" : "itemReleaseUse"].fire({ source: p });
const sneak = (p, on) => world.afterEvents.playerButtonInput.fire({ player: p, button: "Sneak", newButtonState: on ? "Pressed" : "Released" });
async function menu(p, ...answers) { queue.push(...answers); command({ sourceEntity: p }); await step(80); }
async function begin(practice) {
  world.players = [new Player("A"), new Player("B")]; const [a, b] = world.players;
  await menu(a, practice ? 5 : 4); // 開始
  return [a, b];
}
async function untilLive(p) { for (let i = 0; i < 200 && p.perms.Movement !== true; i++) await step(); await step(14); }
const quit = async (p) => { await menu(p, 4); queue.length = 0; };

test("規格數值", () => {
  assert.equal(L.damageAt(0, false), 12); assert.equal(L.damageAt(99, false), 6);
  assert.equal(L.damageAt(0, true), 15); assert.equal(L.damageAt(99, true), 7.5);
  for (let i = 0; i < 2000; i++) { const d = L.spread({ x: 0.6, y: 0, z: 0.8 }, 1); assert.ok(Math.acos(Math.min(1, d.x * .6 + d.z * .8)) <= 1.0001 * Math.PI / 180); }
});
test("受擊範圍：頭、身體、滑鏟變矮", () => {
  const o = { x: 0, y: 1.62, z: 0 }, d = { x: 1, y: 0, z: 0 }, feet = { x: 10, y: 0, z: 0 };
  assert.equal(L.rayHitsBody(o, d, feet, "stand").head, true);
  assert.equal(L.rayHitsBody({ ...o, y: 1 }, d, feet, "stand").head, false);
  assert.equal(L.rayHitsBody(o, d, feet, "slide"), undefined);
  assert.equal(L.rayHitsBody(o, { x: -1, y: 0, z: 0 }, feet, "stand"), undefined);
});
test("回合勝負規則", () => {
  assert.equal(L.roundWinner(150, 10, false), undefined); assert.equal(L.roundWinner(0, 10, false), 1);
  assert.equal(L.roundWinner(20, 10, true), 0); assert.equal(L.roundWinner(50, 50, true, () => 0.9), 1); assert.equal(L.roundWinner(0, 0, false, () => 0.1), 0);
});
test("攻擊鍵：點一下開始、再點停止、按住方塊放開即停", () => {
  let t = new L.AttackTrigger(); t.swing(10); assert.ok(t.update(60)); t.swing(61); assert.ok(!t.update(61));
  t = new L.AttackTrigger(); for (let k = 0; k < 60; k += 6) { t.swing(k); assert.ok(t.update(k)); } assert.ok(!t.update(70));
});
test("按鍵不可重複", () => { assert.equal(duplicateButton({ a: "use", b: "use" }), "use"); assert.equal(duplicateButton({ a: "none", b: "none", c: "use" }), undefined); });
test("場地對稱、出生點不被擋", () => {
  const { boxes, slopes, spawns } = layout(), inside = ([x, y, z], { a, b }) => [x, y, z].every((v, i) => v >= Math.min(a[i], b[i]) && v <= Math.max(a[i], b[i]));
  for (const s of spawns) for (const y of [1, 2]) assert.ok(!boxes.some((b) => inside([s.at[0], y, s.at[2]], b)));
  for (const s of slopes) assert.ok(!boxes.some((b) => inside(s.at, b)), "斜坡被方塊覆蓋");
});
test("HUD 欄位與產生器一致", () => {
  const src = fs.readFileSync(new URL("../tools/generate.py", import.meta.url), "utf8").match(/FIELDS = \[([\s\S]*?)\]\n/)[1];
  const total = [...src.matchAll(/", (\d)\)/g)].reduce((s, m) => s + +m[1], 0);
  assert.equal(L.HUD_OFF.length - 6, total);
  assert.equal(L.encodeHud({ hp: 7.5, enemyHp: 150, score: 0, enemyScore: 4, time: 90, slot: 0, gun: true, mag: 20, reserve: 100, avatar: 0, enemyAvatar: 1 }), "MCHUD:1" + "__8150" + "04" + "1:30" + "0" + "_20100" + "1" + "01");
});

test("完整 1v1：連射、換彈、擊倒、五小局獲勝、回原位", async () => {
  const [a, b] = await begin(); await untilLive(a);
  assert.deepEqual(hud(a), { on: "1", hp: 150, enemy: 150, sc: "0:0", time: hud(a).time, slot: "0", mag: "20", res: "100", gun: "1", len: 23 });
  assert.equal(a.mode, "Adventure"); assert.ok(a.hidden.has("Hotbar"));
  assert.ok(Math.abs(a.speed - 0.1 * 1.3 * 0.9) < 1e-3);
  // 開鏡：減速、放大、收起十字準星
  use(a, true); await step(2); assert.ok(Math.abs(a.speed - 0.1 * 1.3 * 0.9 * 0.6) < 1e-3); assert.ok(a.fov < 70); assert.ok(a.hidden.has("Crosshair")); assert.equal(a.props["mch:aiming"], true);
  // 瞄準頭部，距離 36 格
  swing(a); await step(1); const first = hud(a); assert.equal(first.mag, "19");
  await step(20); assert.equal(hud(a).mag, "9"); // 每 2 tick 一發
  swing(a); await step(2); const m = hud(a).mag; await step(10); assert.equal(hud(a).mag, m, "再點一下應該停火");
  use(a, false); await step(2); assert.equal(a.fov, undefined); assert.ok(!a.hidden.has("Crosshair"));
  // 丟棄鍵換彈：1.56 秒
  a.container.setItem(0, undefined); await step(1); assert.equal(a.container.getItem(0).typeId, "mch:assault_rifle");
  await step(31); assert.equal(hud(a).mag, m); await step(2); assert.equal(hud(a).mag, "20"); assert.equal(hud(a).res, String(100 - (20 - m)));
  for (let round = 1; round <= 5; round++) {
    await untilLive(a);
    use(a, true); await step(2); swing(a);
    for (let i = 0; i < 300 && !a.bar.includes("A"); i++) await step();
    assert.match(a.bar, round === 5 ? /整場比賽/ : /小局/); assert.equal(hud(a).sc, `${round}:0`);
    use(a, false); a.bar = ""; a.perms.Movement = false; await step(61);
  }
  assert.equal(a.mode, "Survival"); assert.deepEqual(a.location, { x: 0, y: 64, z: 0 }); assert.equal(a.container.getItem(0), undefined);
  assert.equal(hud(a).on, "0"); assert.equal(a.perms.Movement, true); assert.ok(b.messages.at(-1).includes("5 : 0"));
});
test("時間到：血量相同時隨機一人得分", async () => {
  const [a] = await begin(); await untilLive(a); a.bar = "";
  for (let i = 0; i < 1900 && !a.bar.includes("平手"); i++) await step();
  assert.match(a.bar, /平手/); assert.ok(["1:0", "0:1"].includes(hud(a).sc)); await quit(a);
});
test("滑鏟、冷卻、斜坡跳", async () => {
  const [a] = await begin(); await untilLive(a);
  a.velocity = { x: 0, y: 0, z: 0.28 }; sneak(a, true); a.isSneaking = true; await step(1);
  assert.equal(a.knocks.length, 1); assert.ok(Math.abs(a.knocks[0].z - 0.85) < 1e-9 && a.knocks[0].x === 0);
  await step(20); assert.equal(a.knocks.length, 12); sneak(a, false); sneak(a, true); await step(1); assert.equal(a.knocks.length, 12, "冷卻中"); a.isSneaking = false;
  a.knocks.length = 0; a.location = { x: 0.5, y: 200.9, z: 0.5 }; S.dimension.blocks.set("0,200,0", "minecraft:oak_stairs"); await step(1);
  a.isOnGround = false; a.velocity = { x: 0, y: 0.42, z: 0.28 }; await step(1);
  assert.equal(a.knocks.length, 1); assert.ok(a.knocks[0].z > 1); a.isOnGround = true; await quit(a);
});
test("四格循環、數字鍵、空格不能射擊", async () => {
  const [a] = await begin(); await untilLive(a);
  a.selectedSlotIndex = 1; await step(1); assert.equal(hud(a).gun, "0"); swing(a); await step(5);
  a.selectedSlotIndex = 6; await step(1); assert.equal(a.selectedSlotIndex, 1);
  a.selectedSlotIndex = 3; await step(1); a.selectedSlotIndex = 4; await step(1); assert.equal(a.selectedSlotIndex, 0); assert.equal(hud(a).mag, "20"); await quit(a);
});
test("單人練習與備援右鍵、打空自動換彈", async () => {
  const [a] = await begin(true); await untilLive(a);
  world.afterEvents.itemUse.fire({ source: a }); await step(4); assert.equal(a.props["mch:aiming"], true);
  a.view = { x: 0, y: 1, z: 0 }; swing(a); await step(40); assert.equal(hud(a).mag, "0"); assert.equal(a.props["mch:reloading"], true);
  await step(32); assert.ok(+hud(a).mag >= 18); await quit(a); assert.equal(a.mode, "Survival");
});
test("保護物品：身上有東西時不開始；對手離開時結束", async () => {
  world.players = [new Player("A"), new Player("B")]; const [a, b] = world.players;
  b.container.setItem(5, { typeId: "minecraft:diamond" }); await menu(a, 4); assert.equal(a.mode, "Survival"); assert.match(a.messages[0], /箱子/);
  b.container.setItem(5, undefined); await menu(a, 4); await untilLive(a); b.isValid = false; await step(2); assert.equal(a.mode, "Survival"); assert.match(a.messages.at(-1), /離開/);
});
test("設定：手把與鍵鼠分開、拒絕重複", async () => {
  const [a] = await begin(); await untilLive(a);
  await menu(a, 1, [2, 1, 4, 3, 0]); // 手把：右鍵射擊、左鍵開鏡
  a.inputInfo.lastInputModeUsed = "Gamepad"; use(a, true); await step(10); assert.ok(+hud(a).mag < 20); use(a, false); await step(1); const m = hud(a).mag; await step(6); assert.equal(hud(a).mag, m, "放開就停火");
  await menu(a, 0, [1, 1, 4, 3, 0]); assert.match(a.messages.at(-1), /同時指定/);
  await menu(a, 2, [1, 2, -3, 4, true, 90]); assert.equal(a.props["mch:left_hand"], true); assert.equal(a.props["mch:pos_y"], -3); assert.equal(a.fov, 90); await quit(a);
});
