// 【暫定】測試場地：規格沒有寫地圖，所以蓋一個灰色格線房間，左右兩邊完全對稱。
import { world, system, BlockPermutation, BlockVolume } from "@minecraft/server";
import { FLOOR_BLOCK, SLOPE_BLOCK } from "./config.js";

const KEY = "mch:arena", HX = 20, HZ = 12, HEIGHT = 9, BASE_Y = 160;

/** 相對於場地中心地板的方塊配置；只寫一半，另一半旋轉 180 度產生。 */
export function layout() {
  const boxes = [
    { a: [-3, 1, -1], b: [-3, 2, 1] }, //     中央掩體
    { a: [-12, 1, 3], b: [-9, 2, 3] }, //     側邊矮牆
    { a: [-10, 1, -12], b: [-4, 2, -8] }, //  兩格高的平台
    { a: [-16, 1, 7], b: [-15, 3, 9] },
  ];
  const slopes = [];
  for (let z = -11; z <= -9; z++) {
    slopes.push({ at: [-12, 1, z], up: "east" }, { at: [-11, 2, z], up: "east" });
    boxes.push({ a: [-11, 1, z], b: [-11, 1, z] });
  }
  const flip = { east: "west", west: "east", north: "south", south: "north" };
  const turn = ([x, y, z]) => [-x, y, -z];
  return {
    boxes: [...boxes, ...boxes.map(({ a, b }) => ({ a: turn(a), b: turn(b) }))],
    slopes: [...slopes, ...slopes.map(({ at, up }) => ({ at: turn(at), up: flip[up] }))],
    spawns: [{ at: [-18, 1, 0], yaw: -90 }, { at: [18, 1, 0], yaw: 90 }],
  };
}

export function getArena() {
  const saved = world.getDynamicProperty(KEY);
  return saved ? JSON.parse(saved) : undefined;
}

export function spawnPoint(arena, index) {
  const { at, yaw } = layout().spawns[index];
  return {
    location: { x: arena.x + at[0] + 0.5, y: arena.y + at[1], z: arena.z + at[2] + 0.5 },
    rotation: { x: 0, y: yaw }, dimension: world.getDimension(arena.dimension),
  };
}

/** 在玩家上空蓋場地。只蓋在全空的地方，不會覆蓋任何現有建築。 */
export async function ensureArena(player) {
  const old = getArena();
  if (old) return old;
  const dimension = player.dimension;
  if (dimension.id !== "minecraft:overworld") throw new Error("第一次建立場地時，請先站在主世界。");
  const c = { x: Math.floor(player.location.x), y: BASE_Y, z: Math.floor(player.location.z) };
  const p = ([x, y, z]) => ({ x: c.x + x, y: c.y + y, z: c.z + z });
  const area = "mch_arena";
  dimension.runCommand(`tickingarea add ${c.x - HX} 0 ${c.z - HZ} ${c.x + HX} 0 ${c.z + HZ} ${area} true`);
  try {
    const whole = new BlockVolume(p([-HX, 0, -HZ]), p([HX, HEIGHT, HZ]));
    let empty;
    for (let i = 0; i < 40 && empty === undefined; i++) {
      try { empty = !dimension.containsBlock(whole, { excludeTypes: ["minecraft:air"] }); } catch { await system.waitTicks(5); }
    }
    if (empty === undefined) throw new Error("場地區域還沒載入完成，請稍後再試一次。");
    if (!empty) throw new Error("上空已經有建築，請換一個空曠的位置再試。");
    const fill = (a, b) => dimension.fillBlocks(new BlockVolume(p(a), p(b)), FLOOR_BLOCK);
    fill([-HX, 0, -HZ], [HX, 0, HZ]);
    fill([-HX, HEIGHT, -HZ], [HX, HEIGHT, HZ]);
    for (const s of [-1, 1]) {
      fill([s * HX, 1, -HZ], [s * HX, HEIGHT - 1, HZ]);
      fill([-HX, 1, s * HZ], [HX, HEIGHT - 1, s * HZ]);
    }
    const { boxes, slopes } = layout();
    for (const { a, b } of boxes) fill(a, b);
    for (const { at, up } of slopes)
      dimension.setBlockPermutation(p(at), BlockPermutation.resolve(SLOPE_BLOCK, { "minecraft:cardinal_direction": up }));
  } finally {
    dimension.runCommand(`tickingarea remove ${area}`);
  }
  const arena = { ...c, dimension: dimension.id };
  world.setDynamicProperty(KEY, JSON.stringify(arena));
  return arena;
}
