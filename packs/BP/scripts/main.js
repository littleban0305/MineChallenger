import { world, system, GameMode, InputButton, InputPermissionCategory, EntitySwingSource, CommandPermissionLevel, CustomCommandStatus, Player } from "@minecraft/server";
import { MATCH, RIFLE } from "./config.js";
import { roundWinner } from "./logic.js";
import { Fighter, buttonEvent } from "./fighter.js";
import { openMenu, forget } from "./settings.js";
import { ensureArena, spawnPoint } from "./arena.js";

const RETURN_KEY = "mch:return";
const DUMMY = "mch:dummy";

/** 練習模式的靶子，介面和 Fighter 相同的部分才實作。 */
class Dummy {
  constructor(spawn) {
    this.entity = spawn.dimension.spawnEntity(DUMMY, spawn.location);
    this.entity.setRotation(spawn.rotation);
    this.avatar = 3;
    this.score = 0;
    this.health = MATCH.maxHealth;
  }
  get valid() { return this.entity.isValid; }
  get stance() { return "stand"; }
}

class Game {
  match = undefined;
  starting = false;

  isPlaying(player) { return !!this.fighter(player); }
  fighter(player) { return this.match?.fighters.find((f) => f.player.id === player?.id); }

  // ------------------------------------------------------------ 開始與結束
  async startDuel(host) {
    const players = world.getAllPlayers();
    if (players.length < 2) return host.sendMessage("§e1v1 需要兩位玩家在同一個世界。想先試手感，可以選「單人練習」。");
    const rival = players.filter((p) => p.id !== host.id)
      .sort((a, b) => distance(a, host) - distance(b, host))[0]; // 超過兩人時，選離主辦人最近的一位
    await this.start([host, rival], false);
  }

  startPractice(player) { return this.start([player], true); }

  async start(players, practice) {
    const tell = (text) => players.forEach((p) => p.isValid && p.sendMessage(text));
    if (this.match || this.starting) return tell("§e目前已經有一場比賽在進行。");
    for (const p of players) {
      if (!hasForeignItems(p)) continue;
      return tell(`§e比賽中只能帶自製武器。為了不弄丟東西，請 ${p.name} 先把身上的物品和裝備放進箱子再開始。`);
    }
    this.starting = true;
    try {
      const arena = await ensureArena(players[0]);
      if (players.some((p) => !p.isValid)) return tell("§e有玩家離開了，比賽取消。");
      for (const p of players) {
        const { x, y, z } = p.location;
        p.setDynamicProperty(RETURN_KEY, JSON.stringify({ x, y, z, dimension: p.dimension.id, mode: p.getGameMode() }));
        p.setGameMode(GameMode.Adventure);
        p.teleport(spawnPoint(arena, players.indexOf(p)).location, { dimension: spawnPoint(arena, 0).dimension });
      }
      await system.waitTicks(20); // 等傳送後的區塊載入
      if (players.some((p) => !p.isValid)) {
        players.filter((p) => p.isValid).forEach(sendHome);
        return tell("§e有玩家離開了，比賽取消。");
      }
      const match = { practice, arena, fighters: players.map((p, i) => new Fighter(p, i)) };
      match.sides = practice ? [match.fighters[0], new Dummy(spawnPoint(arena, 1))] : match.fighters;
      this.match = match;
      match.fighters.forEach((f) => f.enter());
      this.startRound();
      if (practice) tell("§a單人練習：靶子倒下後會自動恢復。輸入 /mch:menu 可以離開或調整設定。");
    } catch (e) {
      console.error(`[MineChallenger] ${e}\n${e?.stack ?? ""}`);
      if (this.match) this.stop();
      else players.filter((p) => p.isValid).forEach(sendHome);
      tell(`§e無法開始：${e?.message ?? e}`);
    } finally {
      this.starting = false;
    }
  }

  stop(message) {
    const m = this.match;
    if (!m) return;
    this.match = undefined;
    for (const f of m.fighters) {
      if (!f.valid) continue;
      try { f.leave(); } catch (e) { console.warn(`[MineChallenger] ${e}`); }
      sendHome(f.player);
      if (message) f.player.sendMessage(message);
    }
    if (m.practice && m.sides[1].valid) m.sides[1].entity.remove();
  }

  // ------------------------------------------------------------ 回合
  startRound() {
    const m = this.match;
    m.phase = "countdown";
    m.phaseEnd = system.currentTick + MATCH.countdownSeconds * 20;
    m.time = MATCH.roundSeconds;
    m.fighters.forEach((f, i) => {
      const s = spawnPoint(m.arena, i);
      f.player.teleport(s.location, { dimension: s.dimension, rotation: s.rotation });
      f.player.clearVelocity();
      f.resetRound();
      f.selectSlot(0);
      setFrozen(f.player, true);
    });
  }

  announce(text) { this.match.fighters.forEach((f) => f.player.onScreenDisplay.setActionBar(text)); }

  endRound(winner, reason) {
    const m = this.match, w = m.sides[winner];
    w.score++;
    m.phase = "roundEnd";
    m.phaseEnd = system.currentTick + MATCH.roundEndSeconds * 20;
    m.finished = w.score >= MATCH.roundsToWin;
    this.announce(`${reason}§a${w.player.name}§r ${m.finished ? "贏得整場比賽！" : "拿下這一小局！"}  ${m.sides[0].score} : ${m.sides[1].score}`);
  }

  tick() {
    const m = this.match, now = system.currentTick;
    if (!m) return;
    if (m.fighters.some((f) => !f.valid)) return this.stop("§e對手離開了，比賽結束。");
    if (!m.sides[1].valid) return this.stop("§e練習靶不見了，練習結束。");

    const live = m.phase === "live";
    for (const f of m.fighters) {
      const actions = [f.updateLoadout(), f.updateSlot()];
      if (actions.includes("menu")) openMenu(f.player, this).catch((e) => console.error(e));
    }
    if (live) this.tickLive(m);
    else for (const f of m.fighters) { f.aiming = false; f.triggerHeld = false; }

    if (m.phase === "countdown") {
      const left = Math.ceil((m.phaseEnd - now) / 20);
      if (left > 0) this.announce(`§l${left}`);
      else {
        m.phase = "live";
        m.liveStart = now;
        m.fighters.forEach((f) => { setFrozen(f.player, false); f.attack.reset(); f.singleShots = 0; });
        this.announce("§l開始！");
      }
    } else if (m.phase === "roundEnd" && now >= m.phaseEnd) {
      if (m.finished) return this.stop(`§a比賽結束，最終比分 ${m.sides[0].score} : ${m.sides[1].score}`);
      return this.startRound();
    }

    m.fighters.forEach((f) => {
      f.updateView();
      f.updatePose(m.fighters.filter((o) => o !== f).map((o) => o.player));
      f.updateHud(m.time, m.sides.find((s) => s !== f));
    });
  }

  tickLive(m) {
    const now = system.currentTick;
    const bodies = m.sides.map((s) => ({ ref: s, feet: (s.entity ?? s.player).location, stance: s.stance }));
    const hits = [];
    for (const f of m.fighters) {
      f.updateReload();
      f.updateAim();
      f.updateMovement();
      const hit = f.updateFire(bodies.filter((b) => b.ref !== f));
      if (hit) hits.push({ ...hit, from: f });
    }
    // 雙方都算完才扣血，同一瞬間互相擊倒時才公平。
    for (const h of hits) {
      h.target.health = Math.max(0, h.target.health - h.damage);
      h.from.player.playSound(h.head ? "random.orb" : "random.pop", { volume: 0.6, pitch: h.head ? 1.6 : 1.2 });
      if (m.practice) this.announce(`${h.head ? "§e頭部" : "身體"} -${Math.round(h.damage * 10) / 10}`);
      else h.target.player.playSound("game.player.hurt", { volume: 0.5 });
    }
    if (m.practice) {
      const d = m.sides[1];
      if (d.health <= 0 && !d.reviveAt) {
        m.sides[0].score = Math.min(9, m.sides[0].score + 1);
        d.reviveAt = now + 30;
      } else if (d.reviveAt && now >= d.reviveAt) [d.health, d.reviveAt] = [MATCH.maxHealth, undefined];
      if (m.sides[0].reserve === 0 && m.sides[0].mag === 0) m.sides[0].reserve = RIFLE.reserve; // 練習時補充備彈
      return;
    }
    m.time = Math.max(0, MATCH.roundSeconds - (now - m.liveStart) / 20);
    const [a, b] = m.sides, timeUp = m.time <= 0;
    const winner = roundWinner(a.health, b.health, timeUp);
    if (winner === undefined) return;
    const draw = a.health === b.health || (a.health <= 0 && b.health <= 0);
    this.endRound(winner, draw ? "平手，隨機選出：" : timeUp ? "時間到，" : "");
  }
}

// ---------------------------------------------------------------- 工具
const distance = (a, b) => a.dimension.id !== b.dimension.id ? Infinity
  : Math.hypot(a.location.x - b.location.x, a.location.y - b.location.y, a.location.z - b.location.z);

function hasForeignItems(player) {
  const c = player.getComponent("minecraft:inventory")?.container;
  for (let i = 0; c && i < c.size; i++) {
    const item = c.getItem(i);
    if (item && item.typeId !== RIFLE.item) return true;
  }
  const eq = player.getComponent("minecraft:equippable");
  return ["Head", "Chest", "Legs", "Feet", "Offhand"].some((s) => { const i = eq?.getEquipment(s); return i && i.typeId !== RIFLE.item; });
}

function setFrozen(player, frozen) {
  for (const c of [InputPermissionCategory.Movement, InputPermissionCategory.Jump]) player.inputPermissions.setPermissionCategory(c, !frozen);
}

/** 回到比賽前的位置與遊戲模式。 */
function sendHome(player) {
  setFrozen(player, false);
  const saved = player.getDynamicProperty(RETURN_KEY);
  if (!saved) return;
  const { x, y, z, dimension, mode } = JSON.parse(saved);
  player.setDynamicProperty(RETURN_KEY, undefined);
  player.setGameMode(mode);
  player.teleport({ x, y, z }, { dimension: world.getDimension(dimension) });
}

// ---------------------------------------------------------------- 事件
const game = new Game();
system.runInterval(() => {
  try { game.tick(); } catch (e) {
    console.error(`[MineChallenger] ${e}\n${e?.stack ?? ""}`);
    game.stop("§e比賽發生錯誤，已經中止。請把內容記錄（Content Log）的訊息提供給製作者。");
  }
}, 1);

const pressFor = (player, button) => {
  const f = game.fighter(player);
  if (f?.press(button) === "menu") openMenu(player, game).catch((e) => console.error(e));
};

const SHOOT_SWINGS = [EntitySwingSource.Attack, EntitySwingSource.Mine, EntitySwingSource.None];
world.afterEvents.playerSwingStart.subscribe((e) => { if (SHOOT_SWINGS.includes(e.swingSource)) pressFor(e.player, "attack"); });
world.afterEvents.playerButtonInput.subscribe((e) => {
  const [button, pressed] = buttonEvent(e);
  if (pressed) pressFor(e.player, button);
  else game.fighter(e.player)?.release(button);
}, { buttons: [InputButton.Sneak] });
world.afterEvents.itemStartUse.subscribe((e) => {
  const f = game.fighter(e.source);
  if (f) f.useStartedAt = system.currentTick;
  pressFor(e.source, "use");
});
// 備援：若某個版本只通知「使用一次」而沒有「開始使用」，就改成點一下切換。
world.afterEvents.itemUse.subscribe((e) => {
  const at = system.currentTick, f = game.fighter(e.source);
  if (!f) return;
  system.runTimeout(() => {
    if (f.useStartedAt >= at - 1 || !game.isPlaying(e.source)) return;
    if (f.down.has("use")) f.release("use");
    else pressFor(e.source, "use");
  }, 2);
});
for (const signal of [world.afterEvents.itemReleaseUse, world.afterEvents.itemStopUse])
  signal.subscribe((e) => game.fighter(e.source)?.release("use"));

// 比賽中所有原版傷害都不算，血量只由槍決定。
world.beforeEvents.entityHurt.subscribe((e) => {
  if (e.hurtEntity.typeId === DUMMY || game.isPlaying(e.hurtEntity)) e.cancel = true;
});
// 按丟棄鍵掉在地上的槍直接收走（槍會自動補回手上）。
world.afterEvents.entitySpawn.subscribe((e) => {
  if (e.entity.isValid && e.entity.typeId === "minecraft:item" && e.entity.getComponent("minecraft:item")?.itemStack.typeId === RIFLE.item) e.entity.remove();
});
// 比賽途中斷線的玩家，下次進來時送回原位。
world.afterEvents.playerSpawn.subscribe((e) => {
  if (!e.initialSpawn || game.isPlaying(e.player) || !e.player.getDynamicProperty(RETURN_KEY)) return;
  new Fighter(e.player, 0).leave();
  sendHome(e.player);
});
world.afterEvents.playerLeave.subscribe((e) => forget(e.playerId));

system.beforeEvents.startup.subscribe((e) => {
  e.customCommandRegistry.registerCommand(
    { name: "mch:menu", description: "開啟我的挑戰者選單", permissionLevel: CommandPermissionLevel.Any, cheatsRequired: false },
    (origin) => {
      const player = origin.sourceEntity;
      if (!(player instanceof Player)) return { status: CustomCommandStatus.Failure, message: "請由玩家使用這個指令。" };
      system.run(() => openMenu(player, game).catch((err) => console.error(err)));
      return { status: CustomCommandStatus.Success };
    });
});
