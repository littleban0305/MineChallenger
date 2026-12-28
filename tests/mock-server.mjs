// 最小的遊戲替身：平地、直線射線、可控制的玩家。只模擬本專案用到的介面。
const names = () => new Proxy({}, { get: (_, k) => k });
export const [ButtonState, InputButton, HudElement, HudVisibility, EquipmentSlot, EasingType, GameMode, InputPermissionCategory, EntitySwingSource, InputMode, CustomCommandStatus, CommandPermissionLevel] = Array.from({ length: 12 }, names);
export class ItemStack { constructor(typeId) { this.typeId = typeId; } }
export class BlockVolume { constructor(a, b) { this.a = a; this.b = b; } }
export const BlockPermutation = { resolve: (id, states) => ({ id, states }) };
const signal = () => { const s = { subs: [], subscribe: (f) => s.subs.push(f), fire: (e) => s.subs.forEach((f) => f(e)) }; return s; };
const signals = () => { const m = {}; return new Proxy(m, { get: (_, k) => (m[k] ??= signal()) }); };
const store = () => { const m = new Map(); return { getDynamicProperty: (k) => m.get(k), setDynamicProperty: (k, v) => (v === undefined ? m.delete(k) : m.set(k, v)) }; };

export const dimension = {
  id: "minecraft:overworld", blocks: new Map(), sounds: [], commands: [], fills: 0,
  runCommand(c) { this.commands.push(c); }, containsBlock: () => false, fillBlocks() { this.fills++; },
  setBlockPermutation(at, p) { this.blocks.set(`${at.x},${at.y},${at.z}`, p.id); },
  getBlock(at) { return { typeId: this.blocks.get(`${at.x},${at.y},${at.z}`) ?? "minecraft:air" }; },
  getBlockFromRay: () => undefined, playSound(id) { this.sounds.push(id); }, spawnParticle() {},
  spawned: [],
  spawnEntity: (typeId, location) => { const e = { typeId, location: { ...location }, isValid: true, setRotation() {}, dimension, v: { x: 0, y: 0, z: 0 }, isOnGround: false, applyImpulse(i) { this.v = i; }, getVelocity() { return this.v; }, remove() { this.isValid = false; } }; dimension.spawned.push(e); return e; },
};
export const world = { ...store(), afterEvents: signals(), beforeEvents: signals(), players: [], getAllPlayers: () => world.players, getDimension: () => dimension };
let timers = [], every = [];
export const system = {
  currentTick: 100, beforeEvents: signals(), run: (f) => system.runTimeout(f, 1),
  runInterval: (f) => every.push(f), runTimeout: (f, n) => timers.push([system.currentTick + n, f]),
  waitTicks: (n) => new Promise((r) => system.runTimeout(r, n)),
};
export async function step(n = 1, each = () => {}) {
  for (let i = 0; i < n; i++) {
    system.currentTick++;
    const due = timers.filter(([t]) => t <= system.currentTick);
    timers = timers.filter(([t]) => t > system.currentTick);
    due.forEach(([, f]) => f());
    for (let k = 0; k < 6; k++) await Promise.resolve();
    each(i);
    every.forEach((f) => f());
  }
}
export class Player {
  constructor(name) {
    const items = Array(36).fill(undefined);
    Object.assign(this, store(), {
      id: name, name, isValid: true, dimension, location: { x: 0, y: 64, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, view: { x: 1, y: 0, z: 0 },
      isOnGround: true, isSneaking: false, isSprinting: false, selectedSlotIndex: 0, props: {}, knocks: [], messages: [], bar: "", title: "", mode: "Survival", perms: {}, speed: 0.1, fov: undefined, hidden: new Set(),
      container: { size: 36, getItem: (i) => items[i], setItem: (i, v) => { items[i] = v; } },
    });
    this.inputInfo = { lastInputModeUsed: "KeyboardAndMouse" };
    this.inputPermissions = { setPermissionCategory: (c, on) => { this.perms[c] = on; } };
    this.camera = { setFov: (o) => { this.fov = o?.fov; } };
    this.onScreenDisplay = {
      setTitle: (t) => { this.title = t; }, setActionBar: (t) => { this.bar = t; }, resetHudElementsVisibility: () => this.hidden.clear(),
      setHudVisibility: (v, els) => els.forEach((e) => (v === "Hide" ? this.hidden.add(e) : this.hidden.delete(e))),
    };
  }
  getComponent(id) {
    if (id === "minecraft:inventory") return { container: this.container };
    if (id === "minecraft:movement") return { setCurrentValue: (v) => { this.speed = v; }, resetToDefaultValue: () => { this.speed = 0.1; } };
    if (id === "minecraft:equippable") return { getEquipment: () => undefined, setEquipment() {} };
  }
  getHeadLocation() { return { ...this.location, y: this.location.y + 1.62 }; }
  getViewDirection() { return this.view; }
  getVelocity() { return this.velocity; }
  clearVelocity() {}
  applyKnockback(h, v) { this.knocks.push({ ...h, v }); }
  applyImpulse(i) { this.impulses = (this.impulses ?? 0) + 1; }
  setProperty(k, v) { this.props[k] = v; }
  getGameMode() { return this.mode; }
  setGameMode(m) { this.mode = m; }
  teleport(l) { this.location = { ...l }; }
  playSound() {} playAnimation() {}
  sendMessage(m) { this.messages.push(m); }
}
