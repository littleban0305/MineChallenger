// node --test tests/run.mjs
import { register } from "node:module"; import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
register("./hooks.mjs", import.meta.url);
const S = await import("./mock-server.mjs"), { queue } = await import("./mock-ui.mjs");
const L = await import("../packs/BP/scripts/logic.js"), { layout } = await import("../packs/BP/scripts/arena.js");
const { duplicateButton, merge } = await import("../packs/BP/scripts/settings.js");
await import("../packs/BP/scripts/main.js");
const { world, system, step, Player } = S;
let command; system.beforeEvents.startup.fire({ customCommandRegistry: { registerCommand: (d, f) => { command = f; } } });

const PACK = (p) => JSON.parse(fs.readFileSync(new URL("../packs/RP/" + p, import.meta.url), "utf8"));
const hud = (p) => {
  assert.ok(p.title.startsWith("mch:on:")); let at = 7;
  const cut = (n) => p.title.slice(at, (at += n)), num = (n) => { const s = cut(n); assert.match(s, /^([wr][0-9_])+$/); return s.replace(/[wr_]/g, ""); };
  const bars = [cut(4), cut(4)], hp = +num(6), small = +num(6), enemy = +num(6); assert.equal(small, hp); assert.deepEqual(bars, [hp, enemy].map((v) => "x" + String(v).padStart(3, "0")));
  return { hp, enemy, sc: num(2) + ":" + num(2), time: num(2) + ":" + num(4), slot: String("abcd".indexOf(cut(1))), mag: num(4), res: num(6), avatars: cut(2), len: p.title.length };
};
const swing = (p, src = "Attack") => world.afterEvents.playerSwingStart.fire({ player: p, swingSource: src });
// 左鍵：按下會揮動；真的按住時，看到感應方塊後才會回報「開始挖」，放開時回報「取消挖」。
const held = new Map();
const hold = async (p, on) => {
  if (on) { swing(p); held.set(p, true); await step(2); world.afterEvents.playerStartBreakingBlock.fire({ player: p }); }
  else { held.delete(p); world.afterEvents.playerCancelBreakingBlock.fire({ player: p }); }
};
const right = (p) => world.afterEvents.itemUse.fire({ source: p });
const sensors = () => [...S.dimension.blocks.values()].filter((b) => b === "mch:trigger").length;
const sneak = (p, on) => world.afterEvents.playerButtonInput.fire({ player: p, button: "Sneak", newButtonState: on ? "Pressed" : "Released" });
async function menu(p, ...answers) { queue.push(...answers); command({ sourceEntity: p }); await step(80); }
async function begin(practice) {
  world.players = [new Player("A"), new Player("B")]; const [a, b] = world.players;
  await menu(a, practice ? 6 : 5); // 開始
  return [a, b];
}
async function untilLive(p) { for (let i = 0; i < 200 && p.perms.Movement !== true; i++) await step(); await step(14); }
const quit = async (p) => { await menu(p, 5); queue.length = 0; };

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
test("炸彈推力：腳下往上、旁邊往外、太遠無效", () => {
  const c = { radius: 4.5, pushUp: 1, pushSide: 0.9 }, o = { x: 0, y: 0, z: 0 };
  const up = L.blastPush(o, { x: 0, y: 0.9, z: 0 }, c); assert.ok(up.y > 0.8 && Math.abs(up.x) < 1e-9);
  assert.ok(L.blastPush(o, { x: 2, y: 0.9, z: 0 }, c).x > 0.3); assert.equal(L.blastPush(o, { x: 5, y: 0, z: 0 }, c), undefined);
});
test("舊的按鍵設定會換成新預設，其他設定保留", () => {
  const s = merge({ avatar: 2, format: 2, binds: { keyboard: { fire: "use", aim: "attack" } } });
  assert.equal(s.binds.keyboard.fire, "attack"); assert.equal(s.binds.keyboard.aim, "use"); assert.equal(s.avatar, 2);
  assert.equal(merge({ ...s, binds: { ...s.binds, keyboard: { ...s.binds.keyboard, reload: "key5" } } }).binds.keyboard.reload, "key5");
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
  assert.equal(total, 49);
  assert.equal(L.encodeHud({ hp: 7.5, enemyHp: 150, score: 0, enemyScore: 4, time: 90, slot: 0, mag: 20, reserve: 100, avatar: 0, enemyAvatar: 1 }), "mch:on:" + "x008x150" + "w_w_w8" + "w8w_w_" + "w1w5w0" + "w0w4" + "w1w3w0" + "a" + "w2w0w1w0w0" + "ab");
});

test("完整 1v1：連射、換彈、擊倒、五小局獲勝、回原位", async () => {
  const [a, b] = await begin(); await untilLive(a);
  assert.deepEqual(hud(a), { hp: 150, enemy: 150, sc: "0:0", time: hud(a).time, slot: "0", mag: "20", res: "100", avatars: "aa", len: 7 + 49 });
  assert.equal(a.mode, "Survival"); assert.ok(a.hidden.has("Hotbar")); assert.equal(a.props["mch:armed"], true, "第三人稱持槍姿勢");
  assert.ok(Math.abs(a.speed - 0.1 * 1.3 * 0.9) < 1e-3);
  // 左鍵點一下 = 剛好一發，而且感應方塊會清掉
  swing(a); await step(1); assert.equal(sensors(), 1); await step(20); assert.equal(hud(a).mag, "19"); assert.equal(sensors(), 0);
  // 右鍵點一下開鏡（按住時的重複通知不算）；減速、放大 2.2 倍、中央瞄準畫面
  right(a); await step(4); right(a); await step(4); right(a); await step(2);
  assert.ok(Math.abs(a.speed - 0.1 * 1.3 * 0.9 * 0.6) < 1e-3); assert.ok(a.fov > 34 && a.fov < 37); assert.ok(a.hidden.has("Crosshair")); assert.equal(a.props["mch:aiming"], true);
  // 開鏡中按住左鍵連射；移動時感應方塊換位置也不中斷；放開就停
  await hold(a, true); await step(10); a.location = { ...a.location, x: a.location.x + 1 }; await step(1);
  world.afterEvents.playerCancelBreakingBlock.fire({ player: a }); await step(2); world.afterEvents.playerStartBreakingBlock.fire({ player: a }); await step(8);
  assert.equal(sensors(), 1); hold(a, false); const m = hud(a).mag; assert.ok(+m <= 9 && +m >= 7, m); await step(12);
  assert.equal(hud(a).mag, m, "放開要停火"); assert.equal(sensors(), 0); assert.equal(a.props["mch:aiming"], true, "射擊後仍在開鏡"); assert.equal(a.props["mch:shot"], (20 - m) % 10, "每一發都通知後座動畫");
  right(a); await step(2); assert.equal(a.props["mch:aiming"], false); assert.equal(a.fov, undefined); assert.ok(!a.hidden.has("Crosshair")); await step(10);
  // 丟棄鍵換彈：1.56 秒
  a.container.setItem(0, undefined); await step(1); assert.equal(a.container.getItem(0).typeId, "mch:assault_rifle");
  await step(31); assert.equal(hud(a).mag, m); await step(2); assert.equal(hud(a).mag, "20"); assert.equal(hud(a).res, String(100 - (20 - m)));
  for (let round = 1; round <= 5; round++) {
    await untilLive(a);
    right(a); await step(2); await hold(a, true);
    for (let i = 0; i < 300 && !a.bar.includes("A"); i++) await step();
    assert.match(a.bar, round === 5 ? /整場比賽/ : /小局/); assert.equal(hud(a).sc, `${round}:0`);
    await hold(a, false); await step(9); a.bar = ""; a.perms.Movement = false; await step(52);
  }
  assert.equal(a.mode, "Survival"); assert.deepEqual(a.location, { x: 0, y: 64, z: 0 }); assert.equal(a.container.getItem(0), undefined);
  assert.equal(a.title, L.HUD_OFF); assert.equal(a.perms.Movement, true); assert.ok(b.messages.at(-1).includes("5 : 0"));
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
  await step(20); assert.equal(a.knocks.length, 12); assert.ok(a.impulses > 0, "速度不足要補推"); assert.equal(a.props["mch:sliding"], false); sneak(a, false); sneak(a, true); await step(1); assert.equal(a.knocks.length, 12, "冷卻中"); a.isSneaking = false; sneak(a, false);
  await step(20); a.knocks.length = 0; a.isOnGround = false; sneak(a, true); await step(3); assert.equal(a.knocks.length, 0); a.isOnGround = true; await step(1); assert.equal(a.knocks.length, 1, "空中先按，落地接上"); assert.equal(a.props["mch:sliding"], true); await step(13);
  a.knocks.length = 0; a.location = { x: 0.5, y: 200.9, z: 0.5 }; S.dimension.blocks.set("0,200,0", "minecraft:oak_stairs"); await step(1);
  a.isOnGround = false; a.velocity = { x: 0, y: 0.42, z: 0.28 }; await step(1);
  assert.equal(a.knocks.length, 1); assert.ok(a.knocks[0].z > 1); a.isOnGround = true; await quit(a);
});
test("四格循環、數字鍵、空格不能射擊", async () => {
  const [a] = await begin(); await untilLive(a);
  a.selectedSlotIndex = 1; await step(1); await hold(a, true); await step(9); await hold(a, false); assert.equal(hud(a).mag, "20"); assert.equal(a.props["mch:armed"], false);
  a.selectedSlotIndex = 6; await step(1); assert.equal(a.selectedSlotIndex, 1);
  a.selectedSlotIndex = 3; await step(1); a.selectedSlotIndex = 4; await step(1); assert.equal(a.selectedSlotIndex, 0); assert.equal(hud(a).mag, "20"); await quit(a);
});
test("單人練習、自己看得到第三人稱姿勢、打空自動換彈、檢視武器", async () => {
  const [a] = await begin(true); await untilLive(a);
  assert.equal(a.props["mch:armed"], true); a.selectedSlotIndex = 4; await step(2); assert.equal(a.props["mch:inspecting"], true); await step(99); assert.equal(a.props["mch:inspecting"], false);
  a.view = { x: 0, y: 1, z: 0 }; await hold(a, true); await step(47); await hold(a, false); assert.equal(hud(a).mag, "0"); assert.equal(a.props["mch:reloading"], true);
  await step(32); assert.ok(+hud(a).mag >= 17); await quit(a); assert.equal(a.mode, "Survival");
});
test("保護物品：身上有東西時不開始；對手離開時結束", async () => {
  world.players = [new Player("A"), new Player("B")]; const [a, b] = world.players;
  b.container.setItem(5, { typeId: "minecraft:diamond" }); await menu(a, 5); assert.equal(a.mode, "Survival"); assert.match(a.messages[0], /箱子/);
  b.container.setItem(5, undefined); await menu(a, 5); await untilLive(a); b.isValid = false; await step(2); assert.equal(a.mode, "Survival"); assert.match(a.messages.at(-1), /離開/);
});
test("設定：手把與鍵鼠分開、拒絕重複", async () => {
  const [a] = await begin(); await untilLive(a);
  await menu(a, 1, [2, 1, 4, 3, 0, 0]); // 手把對調：右鍵射擊、左鍵開鏡
  a.inputInfo.lastInputModeUsed = "Gamepad"; await step(8); right(a); await step(6); assert.equal(hud(a).mag, "19", "手把這時用右鍵射擊"); for (let i = 0; i < 4; i++) { await step(4); right(a); } assert.ok(+hud(a).mag < 17, "按住右鍵也能連射"); await step(9); a.inputInfo.lastInputModeUsed = "KeyboardAndMouse"; const n = +hud(a).mag; swing(a); await step(12); assert.equal(+hud(a).mag, n - 1);
  await menu(a, 0, [1, 1, 4, 3, 0, 0]); assert.match(a.messages.at(-1), /同時指定/);
  await menu(a, 2, [1, 2, -3, 4, true, 90]); assert.equal(a.props["mch:left_hand"], true); assert.equal(a.props["mch:pos_y"], -3); assert.equal(a.fov, 90); await quit(a);
});
test("數字鍵 9：比賽中與比賽外都能重複開啟，同一次不重複", async () => {
  world.players = [new Player("A"), new Player("B")]; const [a] = world.players;
  const change = (from, to) => { a.selectedSlotIndex = to; world.afterEvents.playerHotbarSelectedSlotChange.fire({ player: a, previousSlotSelected: from, newSlotSelected: to }); };
  queue.push(5); change(0, 8); await step(80); await untilLive(a); assert.equal(a.mode, "Survival", "比賽外按 9 可以開始");
  for (let i = 0; i < 5; i++) {
    queue.push(2, [0, i, 0, 0, false, 70], "不應該用到"); change(0, 8); await step(6);
    assert.equal(a.selectedSlotIndex, 0); assert.equal(a.props["mch:pos_x"], i); assert.equal(queue.length, 1, "只開一次"); queue.length = 0;
  }
  await quit(a);
});
test("拳頭二段跳與炸彈跳", async () => {
  const [a, b] = await begin(); await untilLive(a);
  const jump = () => world.afterEvents.playerButtonInput.fire({ player: a, button: "Jump", newButtonState: "Pressed" });
  a.isOnGround = false; await step(5); jump(); assert.equal(a.knocks.length, 0, "拿槍不能二段跳");
  a.isOnGround = true; a.selectedSlotIndex = 2; await step(2); jump(); assert.equal(a.knocks.length, 0, "地面上是普通跳躍");
  a.isOnGround = false; await step(5); jump(); jump(); assert.equal(a.knocks.length, 1, "空中只有一次"); assert.ok(a.knocks[0].v > 0.5);
  a.isOnGround = true; await step(2); a.selectedSlotIndex = 3; await step(15); a.knocks.length = 0;
  a.view = { x: 0, y: -1, z: 0 }; swing(a); await step(1);
  const bomb = S.dimension.spawned.at(-1); assert.equal(bomb.typeId, "mch:bomb"); bomb.location = { ...a.location }; bomb.isOnGround = true; await step(3);
  assert.equal(bomb.isValid, false); assert.equal(a.knocks.length, 1); assert.ok(a.knocks[0].v > 0.8); assert.equal(b.knocks.length, 0); assert.equal(hud(a).hp, 150);
  const n = S.dimension.spawned.length; swing(a); await step(2); assert.equal(S.dimension.spawned.length, n, "冷卻中"); await quit(a);
});
test("介面：照參考範例的結構，欄位切得正確、每張圖都存在", async () => {
  const ui = PACK("ui/hud_screen.json"); let pictures = 0;
  for (const v of [{ hp: 68, enemyHp: 150, score: 1, enemyScore: 0, time: 72, slot: 0, mag: 18, reserve: 80 }, { hp: 0, enemyHp: 7, score: 5, enemyScore: 4, time: 9, slot: 1, mag: 0, reserve: 0 }]) {
    const title = L.encodeHud({ ...v, avatar: 0, enemyAvatar: 3 });
    const walk = (c) => {
      for (const b of (c.bindings ?? [])) {
        assert.ok(!b.source_control_name); if (!b.source_property_name) { assert.equal(b.binding_type, "global"); continue; }
        const m = /'%\.(\d+)s'.*'%\.(\d+)s'/.exec(b.source_property_name); if (!m) continue;
        const part = title.slice(+m[2], +m[1]); assert.match(part, /[a-z]/, "純數字會被引擎當成算式");
        if (b.target_property_name === "#texture") { pictures++; assert.ok(c.property_bag["#texture_file_system"]); const file = /'(textures[^']*)'/.exec(b.source_property_name)[1] + part; assert.ok(fs.existsSync(new URL(`../packs/RP/${file}.png`, import.meta.url)), file); }
      }
      if (typeof c.texture === "string" && c.texture[0] !== "#") assert.ok(fs.existsSync(new URL(`../packs/RP/${c.texture}.png`, import.meta.url)), c.texture);
      (c.controls ?? []).forEach((k) => walk(Object.values(k)[0]));
    };
    walk(ui.mch_hud);
  }
  assert.equal(pictures, 2 * 26);
  assert.ok(!L.HUD_OFF.includes("mch:on:"));
});
// 把資源包裡的 Molang 真的跑一遍（簡化版直譯器），看動作順不順。
function rifleSim(fps) {
  const gun = PACK("attachables/mch_rifle.entity.json")["minecraft:attachable"].description.scripts, anims = PACK("animations/mch_rifle.animation.json").animations, names = PACK("attachables/mch_rifle.entity.json")["minecraft:attachable"].description.animations;
  const props = { aiming: 0, sliding: 0, reloading: 0, inspecting: 0, firing: 0, armed: 1, shot: 0, left_hand: 0, pos_x: 0, pos_y: 0, pos_z: 0 }, rad = Math.PI / 180;
  const math = { sin: (d) => Math.sin(d * rad), cos: (d) => Math.cos(d * rad), min: Math.min, max: Math.max, clamp: (x, a, b) => Math.min(b, Math.max(a, x)), lerp: (a, b, k) => a + (b - a) * k, random: (a, b) => (a + b) / 2 + (b - a) / 4 };
  const v = {}, q = { delta_time: 1 / fps, life_time: 0, modified_move_speed: 0, modified_distance_moved: 0, property: (n) => { assert.ok(n.slice(4) in props, n); return props[n.slice(4)]; } }, c = { is_first_person: 1 };
  const js = (s) => { assert.ok(!/[{}]/.test(s)); return s.replaceAll("c.owning_entity->q.", "q."); };
  const run = (s) => new Function("v", "q", "math", "c", js(s)), val = (e) => (typeof e === "number" ? e : +new Function("v", "q", "math", "c", `return (${js(e)})`)(v, q, math, c));
  gun.initialize.forEach((s) => run(s)(v, q, math, c)); const pre = gun.pre_animation.map(run);
  const channel = (x, clock) => {
    if (Array.isArray(x)) return x.map(val); const ks = Object.keys(x).sort((a, b) => a - b), hi = ks.findIndex((k) => +k >= clock);
    if (hi <= 0) return x[ks.at(hi)].map(val); const f = (clock - ks[hi - 1]) / (ks[hi] - ks[hi - 1]), a = x[ks[hi - 1]].map(val), b = x[ks[hi]].map(val); return a.map((n, i) => n + (b[i] - n) * f);
  };
  const frame = () => {
    q.life_time += 1 / fps; pre.forEach((f) => f(v, q, math, c)); const out = {};
    for (const e of gun.animate) { const [n, w] = Object.entries(e)[0], k = val(w), a = anims[names[n]]; if (!k) continue; const clock = a.anim_time_update ? v[a.anim_time_update.slice(2)] : 0;
      for (const bone of ["fp_rig", "fp_gun", "fp_sup_right"]) for (const ch of ["position", "rotation"]) if (a.bones[bone]?.[ch]) channel(a.bones[bone][ch], clock).forEach((x, i) => { (out[`${bone}.${ch}`] ??= [0, 0, 0])[i] += x * k; }); }
    return out;
  };
  return { props, v, frame, run: (s) => { const all = []; for (let i = 0; i < Math.round(s * fps); i++) all.push(frame()); return all; } };
}
const jump = (rows, key) => Math.max(...rows.slice(1).map((r, i) => Math.hypot(...r[key].map((x, k) => x - rows[i][key][k]))));
for (const fps of [30, 60, 144]) test(`步槍動作在 ${fps} FPS：開鏡對準、後座回彈、換彈都連續`, () => {
  const s = rifleSim(fps); s.run(1); const rest = s.frame()["fp_rig.position"];
  s.props.aiming = 1; const up = s.run(0.4), eye = up.at(-1); assert.ok(Math.abs(eye["fp_rig.position"][0] + 5.6) < 0.03 && Math.abs(eye["fp_rig.rotation"][0]) < 0.05, "開鏡要完全對準");
  assert.ok(jump(up, "fp_rig.position") < 200 / fps, "開鏡不能瞬間跳過去"); assert.ok(s.v.aim > 0.98);
  s.props.aiming = 0; s.run(0.6); assert.ok(Math.hypot(...s.frame()["fp_rig.position"].map((x, i) => x - rest[i])) < 0.2);
  s.props.firing = 1; let peak = 0; for (let i = 0; i < 10; i++) { s.props.shot = (s.props.shot + 1) % 10; for (const f of s.run(0.1)) peak = Math.min(peak, f["fp_rig.position"][2]); }
  assert.ok(peak < -0.6 && peak > -2.4, "後座幅度 " + peak); s.props.firing = 0; s.run(0.7); assert.ok(Math.abs(s.v.kick) < 0.01 && Math.abs(s.v.climb) < 0.02);
  s.props.reloading = 1; const work = s.run(1.6); s.props.reloading = 0; work.push(...s.run(0.3).filter((f) => f["fp_gun.position"]));
  assert.ok(jump(work, "fp_gun.position") < 30 / fps && jump(work, "fp_gun.rotation") < 300 / fps, "換彈不能跳格"); assert.equal(s.v.held, 0);
  s.props.inspecting = 1; s.run(1.2); assert.equal(s.v.held, 1); s.props.inspecting = 0; const out = s.run(0.12).filter((f) => f["fp_gun.position"]); // 檢視被中斷：淡出，不是瞬間彈回
  assert.ok(out.length >= 2 && jump(out, "fp_gun.rotation") < 40 * 6.5 / fps);
});
test("開鏡訊號：槍直接讀玩家屬性（v0.1.5 在遊戲裡有效的寫法）", () => {
  const gun = fs.readFileSync(new URL("../packs/RP/attachables/mch_rifle.entity.json", import.meta.url), "utf8"); assert.ok(!gun.includes("owning_entity->v."));
  const known = JSON.parse(fs.readFileSync(new URL("../packs/BP/entities/player.json", import.meta.url), "utf8"))["minecraft:entity"].description.properties;
  const used = new Set([...gun.matchAll(/q\.property\('(mch:\w+)'\)/g)].map((m) => m[1])); assert.ok(used.has("mch:aiming")); for (const p of used) assert.ok(p in known, p);
});
test("步槍動畫：沒有 - this、名稱正常、scale 三個數值、三軸同一條時間軸", () => {
  const text = fs.readFileSync(new URL("../packs/RP/animations/mch_rifle.animation.json", import.meta.url), "utf8"); assert.ok(!/\bthis\b/.test(text));
  const all = JSON.parse(text).animations; assert.deepEqual(Object.keys(all).map((n) => n.split(".").pop()), ["first_person", "draw", "reload", "inspect", "third_person"]);
  for (const [n, a] of Object.entries(all)) for (const [bone, channels] of Object.entries(a.bones)) {
    assert.match(bone, /^\w+$/);
    for (const [c, v] of Object.entries(channels)) {
      if (Array.isArray(v)) { assert.equal(v.length, 3, `${n} ${bone} ${c}`); continue; }
      const times = Object.keys(v).map(Number); assert.deepEqual(times, [...times].sort((x, y) => x - y)); assert.ok(times.at(-1) <= a.animation_length + 1e-9);
      for (const k of Object.values(v)) assert.equal(k.length, 3, `${n} ${bone} ${c}`);
    }
  }
});
test("換槍後等 2 tick 才播放掏槍動畫", async () => {
  const [a] = await begin(true); await untilLive(a); a.selectedSlotIndex = 1; await step(3); assert.equal(a.props["mch:armed"], false);
  a.selectedSlotIndex = 0; await step(1); assert.equal(a.props["mch:armed"], false); await step(1); assert.equal(a.props["mch:armed"], false); await step(1); assert.equal(a.props["mch:armed"], true); await quit(a);
});
test("第三人稱姿勢直接掛在玩家身上，屬性名稱都存在", () => {
  const text = (p) => fs.readFileSync(new URL("../packs/" + p, import.meta.url), "utf8");
  const client = text("RP/entity/player.entity.json"), props = JSON.parse(text("BP/entities/player.json"))["minecraft:entity"].description.properties;
  for (const n of ["hold", "slide"]) assert.ok(client.includes(`animation.mch.player.${n}`));
  for (const [, n] of (client + text("RP/attachables/mch_rifle.entity.json") + text("RP/animations/mch_rifle.animation.json")).matchAll(/q\.property\('(mch:\w+)'\)/g)) assert.ok(props[n]?.client_sync, n);
});
