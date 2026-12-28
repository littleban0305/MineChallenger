// 一位玩家在比賽中的狀態：輸入、武器、移動、畫面。
import { system, ButtonState, InputButton, HudElement, HudVisibility, ItemStack, EquipmentSlot, EasingType } from "@minecraft/server";
import { RIFLE, MOVE, MATCH, SLOPE_BLOCK } from "./config.js";
import { AttackTrigger, damageAt, spread, rayHitsBody, slideSpeed, encodeHud, HUD_OFF } from "./logic.js";
import { getSettings, actionFor, applyView, BUTTONS } from "./settings.js";

const RELOAD_TICKS = Math.ceil(RIFLE.reloadSeconds * 20 - 1e-6), DRAW_TICKS = Math.round(RIFLE.drawSeconds * 20);
const HIDDEN_HUD = [HudElement.PaperDoll, HudElement.Armor, HudElement.ToolTips, HudElement.Hotbar, HudElement.Health, HudElement.ProgressBar,
  HudElement.Hunger, HudElement.AirBubbles, HudElement.HorseHealth, HudElement.StatusEffects, HudElement.ItemText];
const DEFAULT_FOV = 70;

export class Fighter {
  constructor(player, index) {
    this.player = player;
    this.index = index;
    this.score = 0;
    this.attack = new AttackTrigger();
    this.down = new Set(); //     目前按住的（可偵測放開的）按鈕
    this.toggles = new Set(); //  用「點一下」切換的動作，例如把開鏡綁在 Q
    this.slot = 0;
    this.sentHud = "";
    this.sent = {};
    this.resetRound();
  }

  resetRound() {
    this.health = MATCH.maxHealth;
    this.mag = RIFLE.magazine;
    this.reserve = RIFLE.reserve;
    this.reloadEnd = 0;
    this.readyAt = system.currentTick + DRAW_TICKS;
    this.nextShot = 0;
    this.singleShots = 0;
    this.slide = undefined;
    this.slideReadyAt = 0;
    this.lastSlope = undefined;
    this.wasGrounded = true;
    this.attack.reset();
    this.toggles.clear();
  }

  get valid() { return this.player.isValid; }
  get hasGun() { return this.slot === 0; }
  get stance() { return this.slide ? "slide" : this.player.isSneaking ? "sneak" : "stand"; }

  // ------------------------------------------------------------ 進出場
  enter() {
    const p = this.player;
    this.giveRifle();
    p.selectedSlotIndex = 0;
    p.onScreenDisplay.setHudVisibility(HudVisibility.Hide, HIDDEN_HUD);
    applyView(p);
    this.applyFov(true);
  }

  leave() {
    const p = this.player;
    if (!p.isValid) return;
    for (const k of ["aiming", "reloading", "firing"]) p.setProperty(`mch:${k}`, false);
    p.onScreenDisplay.setTitle(HUD_OFF, { fadeInDuration: 0, stayDuration: 1, fadeOutDuration: 0 });
    p.onScreenDisplay.resetHudElementsVisibility();
    p.getComponent("minecraft:movement")?.resetToDefaultValue();
    p.camera.setFov();
    p.playAnimation("animation.mch.player.aim", { controller: "mch.pose", stopExpression: "1", blendOutTime: 0 });
    this.clearRifles();
  }

  inventory() { return this.player.getComponent("minecraft:inventory")?.container; }

  clearRifles(keepSlot = -1) {
    const c = this.inventory();
    for (let i = 0; c && i < c.size; i++) if (i !== keepSlot && c.getItem(i)?.typeId === RIFLE.item) c.setItem(i);
    const eq = this.player.getComponent("minecraft:equippable");
    if (eq?.getEquipment(EquipmentSlot.Offhand)?.typeId === RIFLE.item) eq.setEquipment(EquipmentSlot.Offhand);
  }

  giveRifle() { this.inventory()?.setItem(0, new ItemStack(RIFLE.item, 1)); }

  // ------------------------------------------------------------ 輸入
  press(button) {
    const action = actionFor(this.player, button);
    if (!action) return undefined;
    if (BUTTONS[button].hold) this.down.add(button);
    else if (action === "aim") this.toggles.has("aim") ? this.toggles.delete("aim") : this.toggles.add("aim");
    else if (action === "fire") {
      if (getSettings(this.player).tapFire === "single") this.singleShots = 1;
      else this.attack.swing(system.currentTick);
    }
    if (action === "reload") this.startReload();
    if (action === "slide") this.startSlide();
    return action;
  }

  release(button) { this.down.delete(button); }

  isHolding(action) {
    for (const b of this.down) if (actionFor(this.player, b) === action) return true;
    return this.toggles.has(action);
  }

  /** 換格子。5～9 號格沒有開放，所以數字鍵 5～9 拿來當可設定的按鈕。 */
  updateSlot() {
    const now = this.player.selectedSlotIndex;
    if (now === this.slot) return undefined;
    if (now <= 3) return void this.selectSlot(now);
    // 滾輪從第 4 格往下或第 1 格往上時，要在四格之間循環。
    if (this.slot === 3 && now === 4) return void this.selectSlot(0);
    if (this.slot === 0 && now === 8 && actionFor(this.player, "key9") === undefined) return void this.selectSlot(3);
    this.player.selectedSlotIndex = this.slot;
    return this.press(`key${now + 1}`);
  }

  selectSlot(i) {
    this.slot = i;
    this.player.selectedSlotIndex = i;
    this.reloadEnd = 0;
    this.attack.reset();
    this.toggles.clear();
    this.down.delete("use"); // 換手上的東西會中斷「使用」，而且不一定有放開通知
    this.readyAt = system.currentTick + DRAW_TICKS;
  }

  /** 第一格的槍不見了 = 玩家按了丟棄鍵。把槍補回來並觸發對應動作。 */
  updateLoadout() {
    if (this.inventory()?.getItem(0)?.typeId === RIFLE.item) return undefined;
    this.clearRifles();
    this.giveRifle();
    this.down.delete("use");
    return this.press("drop");
  }

  // ------------------------------------------------------------ 武器
  get reloading() { return this.reloadEnd > 0; }

  startReload() {
    if (!this.hasGun || this.reloading || this.mag >= RIFLE.magazine || this.reserve <= 0) return;
    this.reloadEnd = Math.max(system.currentTick, this.readyAt) + RELOAD_TICKS;
    this.player.playSound("random.click", { pitch: 0.8 });
  }

  updateReload() {
    if (!this.reloading || system.currentTick < this.reloadEnd) return;
    const n = Math.min(RIFLE.magazine - this.mag, this.reserve);
    this.mag += n;
    this.reserve -= n;
    this.reloadEnd = 0;
    this.player.playSound("random.click", { pitch: 1.4 });
  }

  /** 這個 tick 要不要開槍；回傳命中結果（可能為空）。targets: [{ feet, stance, ref }] */
  updateFire(targets) {
    const now = system.currentTick;
    const auto = this.attack.update(now) || this.isHolding("fire");
    this.triggerHeld = this.hasGun && (auto || this.singleShots > 0);
    if (!this.triggerHeld || this.reloading || now < this.readyAt || now < this.nextShot) return undefined;
    this.singleShots = 0;
    if (this.mag <= 0) {
      this.startReload();
      return undefined;
    }
    this.mag--;
    this.nextShot = now + RIFLE.fireIntervalTicks;
    const hit = this.shoot(targets);
    if (this.mag === 0) this.startReload(); // 打空自動換彈
    return hit;
  }

  shoot(targets) {
    const p = this.player, dim = p.dimension, from = p.getHeadLocation();
    const dir = spread(p.getViewDirection(), this.aiming ? RIFLE.aimSpreadDegrees : RIFLE.hipSpreadDegrees);
    const wall = dim.getBlockFromRay(from, dir, { maxDistance: RIFLE.range, includePassableBlocks: false });
    let reach = RIFLE.range, best;
    if (wall) {
      const b = wall.block.location, f = wall.faceLocation;
      reach = Math.hypot(b.x + f.x - from.x, b.y + f.y - from.y, b.z + f.z - from.z);
    }
    for (const t of targets) {
      const h = rayHitsBody(from, dir, t.feet, t.stance);
      if (h && h.distance < reach) [reach, best] = [h.distance, { target: t.ref, head: h.head, damage: damageAt(h.distance, h.head) }];
    }
    dim.playSound("firework.blast", from, { volume: 0.7, pitch: 1.6 });
    if (wall || best) {
      const at = { x: from.x + dir.x * (reach - 0.05), y: from.y + dir.y * (reach - 0.05), z: from.z + dir.z * (reach - 0.05) };
      try { dim.spawnParticle("minecraft:basic_crit_particle", at); } catch { /* 該處未載入 */ }
    }
    return best;
  }

  // ------------------------------------------------------------ 移動
  startSlide() {
    const p = this.player, now = system.currentTick;
    if (this.slide || now < this.slideReadyAt || !p.isOnGround) return;
    const v = p.getVelocity(), speed = Math.hypot(v.x, v.z), look = p.getViewDirection(), flat = Math.hypot(look.x, look.z) || 1;
    // 往移動方向滑；站著不動時往面前滑。
    const dir = speed > 0.05 ? { x: v.x / speed, z: v.z / speed } : { x: look.x / flat, z: look.z / flat };
    this.slide = { dir, tick: 0 };
  }

  endSlide() {
    this.slide = undefined;
    this.slideReadyAt = system.currentTick + MOVE.slide.cooldownTicks;
  }

  updateMovement() {
    const p = this.player, now = system.currentTick, v = p.getVelocity(), grounded = p.isOnGround;
    // 斜坡上緣起跳：剛離地、往上、而且幾個 tick 內踩過斜坡最上面那一段。
    const jumped = this.wasGrounded && !grounded && v.y > 0.1;
    if (jumped && this.lastSlope && now - this.lastSlope.tick <= MOVE.slopeJump.graceTicks) {
      const { dir } = this.lastSlope, j = MOVE.slopeJump;
      p.applyKnockback({ x: dir.x * j.forward, z: dir.z * j.forward }, j.up);
      this.lastSlope = undefined;
      if (this.slide) this.endSlide();
    } else if (jumped && this.slide) this.endSlide(); // 滑鏟中跳起，保留衝刺的速度
    if (grounded) this.noteSlope(v, now);
    this.wasGrounded = grounded;

    if (this.slide) {
      const s = slideSpeed(this.slide.tick), { dir } = this.slide;
      p.applyKnockback({ x: dir.x * s, z: dir.z * s }, grounded ? 0 : Math.min(v.y, 0));
      if (++this.slide.tick >= MOVE.slide.ticks) this.endSlide();
    }

    // 只有跑步：把走路速度直接設成跑步速度；若玩家又按了疾跑，除回去避免重複加成。
    let speed = MOVE.baseWalk * MOVE.sprintMultiplier;
    if (this.hasGun) speed *= RIFLE.moveMultiplier;
    if (this.aiming) speed *= RIFLE.aimMoveMultiplier;
    if (p.isSprinting) speed /= MOVE.sprintMultiplier;
    this.once("speed", speed.toFixed(4), () => p.getComponent("minecraft:movement")?.setCurrentValue(speed));
  }

  noteSlope(v, now) {
    const speed = Math.hypot(v.x, v.z);
    if (speed < 0.05) return;
    const p = this.player, { x, y, z } = p.location, dir = { x: v.x / speed, z: v.z / speed };
    const isSlope = (at) => {
      const id = p.dimension.getBlock(at)?.typeId ?? "";
      return id === SLOPE_BLOCK || id.endsWith("_stairs");
    };
    const under = { x: Math.floor(x), y: Math.floor(y - 0.1), z: Math.floor(z) };
    if (!isSlope(under) || y - under.y < 0.5) return; //                               還在斜坡下半段
    const ahead = { x: Math.floor(x + dir.x), y: under.y + 1, z: Math.floor(z + dir.z) };
    if (isSlope(ahead)) return; //                                                      前面還有更高的斜坡，不是上緣
    this.lastSlope = { tick: now, dir };
  }

  // ------------------------------------------------------------ 畫面
  once(key, value, apply) {
    if (this.sent[key] === value) return;
    this.sent[key] = value;
    apply();
  }

  updateAim() {
    this.aiming = this.hasGun && !this.reloading && system.currentTick >= this.readyAt && this.isHolding("aim");
  }

  applyFov(force = false) {
    const own = getSettings(this.player).view.fov, base = own || DEFAULT_FOV;
    const zoomed = (2 * Math.atan(Math.tan((base * Math.PI) / 360) / RIFLE.aimZoom) * 180) / Math.PI;
    const fov = this.aiming ? Math.max(30, zoomed) : own || undefined;
    if (force) delete this.sent.fov;
    this.once("fov", fov ?? "game", () =>
      this.player.camera.setFov(fov ? { fov, easeOptions: { easeTime: 0.1, easeType: EasingType.Linear } } : undefined));
  }

  updateView() {
    const p = this.player;
    this.once("aiming", this.aiming, () => {
      p.setProperty("mch:aiming", this.aiming);
      // 開鏡時用槍上的準星瞄準，收起十字準星。
      p.onScreenDisplay.setHudVisibility(this.aiming ? HudVisibility.Hide : HudVisibility.Reset, [HudElement.Crosshair]);
    });
    this.applyFov();
    this.once("reloading", this.reloading, () => p.setProperty("mch:reloading", this.reloading));
    const firing = !!this.triggerHeld && !this.reloading && this.mag > 0 && system.currentTick >= this.readyAt;
    this.once("firing", firing, () => p.setProperty("mch:firing", firing));
  }

  /** 讓對手看到持槍／滑鏟姿勢。每 2 秒重送一次，避免對方剛載入時漏掉。 */
  updatePose(others) {
    const pose = this.slide ? "slide" : this.hasGun ? "aim" : "none";
    if (!others.length || (this.sent.pose === pose && system.currentTick % 40 !== 0)) return;
    this.sent.pose = pose;
    this.player.playAnimation(`animation.mch.player.${pose === "none" ? "aim" : pose}`, {
      controller: "mch.pose", players: others, blendOutTime: 0, stopExpression: pose === "none" ? "1" : "0",
    });
  }

  updateHud(time, enemy) {
    const text = encodeHud({
      hp: this.health, enemyHp: enemy.health, score: this.score, enemyScore: enemy.score, time, slot: this.slot,
      gun: this.hasGun, mag: this.mag, reserve: this.reserve, avatar: getSettings(this.player).avatar, enemyAvatar: enemy.avatar,
    });
    if (text === this.sentHud) return;
    this.sentHud = text;
    this.player.onScreenDisplay.setTitle(text, { fadeInDuration: 0, stayDuration: 100, fadeOutDuration: 0 });
  }

  get avatar() { return getSettings(this.player).avatar; }
}

export const buttonEvent = (e) => [e.button === InputButton.Sneak ? "sneak" : undefined, e.newButtonState === ButtonState.Pressed];
