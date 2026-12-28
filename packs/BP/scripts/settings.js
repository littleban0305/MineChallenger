import { ActionFormData, MessageFormData, ModalFormData } from "@minecraft/server-ui";
import { InputMode, system } from "@minecraft/server";
import { VERSION } from "./version.js";

/** 附加包能偵測到的按鈕。hold = 能知道何時放開。 */
export const BUTTONS = {
  attack: { hold: false, keyboard: "攻擊鍵（滑鼠左鍵）", gamepad: "攻擊鍵（RT）" },
  use: { hold: true, keyboard: "使用鍵（滑鼠右鍵）", gamepad: "使用鍵（LT）" },
  sneak: { hold: true, keyboard: "蹲下鍵（Shift）", gamepad: "蹲下鍵" },
  drop: { hold: false, keyboard: "丟棄鍵（Q）", gamepad: "丟棄鍵（十字鍵下）" },
  key5: { hold: false, keyboard: "數字鍵 5" },
  key6: { hold: false, keyboard: "數字鍵 6" },
  key7: { hold: false, keyboard: "數字鍵 7" },
  key8: { hold: false, keyboard: "數字鍵 8" },
  key9: { hold: false, keyboard: "數字鍵 9" },
};
export const ACTIONS = { fire: "射擊", aim: "開鏡", reload: "換彈", slide: "滑鏟", menu: "開啟設定" };
const DEVICES = { auto: "自動偵測", keyboard: "鍵盤滑鼠", gamepad: "手把" };

const FORMAT = 2; // 預設按鍵改過時加一，舊的按鍵設定會換成新的預設
const DEFAULTS = {
  format: FORMAT,
  device: "auto",
  avatar: 0,
  binds: {
    keyboard: { fire: "use", aim: "attack", reload: "drop", slide: "sneak", menu: "key9" },
    gamepad: { fire: "use", aim: "attack", reload: "drop", slide: "sneak", menu: "none" },
  },
  view: { left: false, x: 0, y: 0, z: 0, fov: 0 }, // fov 0 = 使用遊戲本身的設定
};
const KEY = "mch:settings";
const cache = new Map();
const openMenus = new Set();

export function merge(saved) {
  const s = { ...saved };
  if (s.format !== FORMAT) [s.format, s.binds] = [FORMAT, undefined];
  return {
    ...DEFAULTS, ...s,
    binds: {
      keyboard: { ...DEFAULTS.binds.keyboard, ...s.binds?.keyboard },
      gamepad: { ...DEFAULTS.binds.gamepad, ...s.binds?.gamepad },
    },
    view: { ...DEFAULTS.view, ...s.view },
  };
}

export function getSettings(player) {
  let s = cache.get(player.id);
  if (!s) {
    try { s = merge(JSON.parse(player.getDynamicProperty(KEY) ?? "{}")); } catch { s = merge(); }
    cache.set(player.id, s);
  }
  return s;
}
export const forget = (playerId) => cache.delete(playerId);

function save(player, s) {
  cache.set(player.id, s);
  player.setDynamicProperty(KEY, JSON.stringify(s));
  applyView(player);
}

export function applyView(player) {
  const v = getSettings(player).view;
  player.setProperty("mch:left_hand", v.left);
  player.setProperty("mch:pos_x", v.x);
  player.setProperty("mch:pos_y", v.y);
  player.setProperty("mch:pos_z", v.z);
}

export function deviceOf(player) {
  const d = getSettings(player).device;
  if (d !== "auto") return d;
  try { return player.inputInfo.lastInputModeUsed === InputMode.Gamepad ? "gamepad" : "keyboard"; } catch { return "keyboard"; }
}

/** 這顆按鈕目前負責哪個動作 */
export function actionFor(player, button) {
  const binds = getSettings(player).binds[deviceOf(player)];
  return Object.keys(binds).find((a) => binds[a] === button);
}

/** 同一顆按鈕不能指定給兩個動作；回傳重複的按鈕名稱。 */
export function duplicateButton(binds) {
  const used = Object.values(binds).filter((b) => b !== "none");
  return used.find((b, i) => used.indexOf(b) !== i);
}

/** 聊天視窗開著時表單會被拒絕，稍等再試。 */
async function show(form, player) {
  for (let i = 0; i < 40; i++) {
    const r = await form.show(player);
    if (r.cancelationReason !== "UserBusy") return r;
    await system.waitTicks(5);
  }
  return { canceled: true };
}

export async function openMenu(player, game) {
  if (openMenus.has(player.id)) return; // 已經開著，避免重複跳出
  openMenus.add(player.id);
  try { await menu(player, game); } finally { openMenus.delete(player.id); }
}

async function menu(player, game) {
  const playing = game.isPlaying(player);
  const entries = [
    ["按鍵：鍵盤滑鼠", () => bindForm(player, "keyboard")],
    ["按鍵：手把", () => bindForm(player, "gamepad")],
    ["持槍視角", () => viewForm(player)],
    ["裝置與頭像", () => generalForm(player)],
    ["操作說明（第一次請先看）", () => helpForm(player)],
    playing ? ["離開比賽", () => game.stop("比賽已結束")] : ["開始 1v1", () => game.startDuel(player)],
    ...(playing ? [] : [["單人練習", () => game.startPractice(player)]]),
  ];
  const form = new ActionFormData().title(`我的挑戰者 MineChallenger v${VERSION}`);
  entries.forEach(([label]) => form.button(label));
  const r = await show(form, player);
  if (!r.canceled) await entries[r.selection][1]();
}

/** 射擊用「使用鍵」：只有它能知道按住與放開。實體左右鍵請在麥塊的設定裡對調。 */
export const SWAP_HELP =
  "想用滑鼠左鍵射擊，請先在麥塊的「設定 → 鍵盤與滑鼠」對調兩個按鍵：\n" +
  "・使用物品／放置方塊 → 滑鼠左鍵\n・攻擊／破壞 → 滑鼠右鍵\n\n" +
  "對調後：左鍵點一下單發、按住連射；右鍵點一下開鏡，再點一下關鏡。\n沒有對調時，左右鍵的功能相反。手把同理。";

async function helpForm(player) {
  const form = new MessageFormData().title("操作說明").button1("知道了").button2("關閉")
    .body(SWAP_HELP + "\n\n蹲下鍵：滑鏟\n丟棄鍵：換彈\n第 3 格拳頭：在空中再按一次跳躍\n第 4 格炸彈：往腳邊丟，把自己炸飛");
  await show(form, player);
}

async function bindForm(player, device) {
  const s = getSettings(player), names = Object.keys(BUTTONS).filter((b) => BUTTONS[b][device]);
  const values = ["none", ...names], labels = ["不使用", ...names.map((b) => BUTTONS[b][device])];
  const form = new ModalFormData().title(`按鍵：${DEVICES[device]}`);
  for (const [a, label] of Object.entries(ACTIONS))
    form.dropdown(label, labels, { defaultValueIndex: Math.max(0, values.indexOf(s.binds[device][a])) });
  const r = await show(form, player);
  if (r.canceled) return;
  const binds = Object.fromEntries(Object.keys(ACTIONS).map((a, i) => [a, values[r.formValues[i]]]));
  const twice = duplicateButton(binds);
  if (twice) return player.sendMessage(`§e「${BUTTONS[twice][device]}」同時指定給兩個動作，這次沒有儲存，請再調整一次。`);
  if (binds.fire === "none") return player.sendMessage("§e射擊需要指定一顆按鈕，這次沒有儲存。");
  save(player, { ...s, binds: { ...s.binds, [device]: binds } });
  player.sendMessage("§a按鍵設定已儲存。");
}

async function viewForm(player) {
  const s = getSettings(player), v = s.view;
  const form = new ModalFormData().title("持槍視角")
    .dropdown("持槍的手", ["右手", "左手"], { defaultValueIndex: v.left ? 1 : 0 })
    .slider("槍的位置：左 － 右", -5, 5, { defaultValue: v.x, valueStep: 1 })
    .slider("槍的位置：下 － 上", -5, 5, { defaultValue: v.y, valueStep: 1 })
    .slider("槍的位置：近 － 遠", -5, 5, { defaultValue: v.z, valueStep: 1 })
    .toggle("自訂視野大小（關閉時使用遊戲設定）", { defaultValue: v.fov > 0 })
    .slider("視野大小", 40, 110, { defaultValue: v.fov || 70, valueStep: 5 });
  const r = await show(form, player);
  if (r.canceled) return;
  const [hand, x, y, z, custom, fov] = r.formValues;
  save(player, { ...s, view: { left: hand === 1, x, y, z, fov: custom ? fov : 0 } });
  player.sendMessage("§a持槍視角已儲存。");
}

async function generalForm(player) {
  const s = getSettings(player), devices = Object.keys(DEVICES);
  const form = new ModalFormData().title("裝置與頭像")
    .dropdown("使用的裝置", Object.values(DEVICES), { defaultValueIndex: devices.indexOf(s.device) })
    .dropdown("分數條頭像", ["頭像 1", "頭像 2", "頭像 3", "頭像 4"], { defaultValueIndex: s.avatar });
  const r = await show(form, player);
  if (r.canceled) return;
  const [d, avatar] = r.formValues;
  save(player, { ...s, device: devices[d], avatar });
  player.sendMessage("§a設定已儲存。");
}
