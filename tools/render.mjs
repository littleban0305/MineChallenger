// Renders the shipped geometry + animation files outside the game.
// usage: node tools/render.mjs <out dir> [path to three.module.js folder]
import fs from "node:fs"; import path from "node:path"; import http from "node:http"; import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const outDir = path.resolve(process.argv[2] ?? "."), three = path.resolve(process.argv[3] ?? "node_modules/three/build");
fs.mkdirSync(outDir, { recursive: true });
const RP = path.join(root, "packs/RP"), json = p => JSON.parse(fs.readFileSync(path.join(RP, p), "utf8"));
const data = {
  geo: json("models/entity/mch/rifle.geo.json")["minecraft:geometry"][0],
  rifle: json("animations/mch_rifle.animation.json").animations, player: json("animations/mch_player.animation.json").animations,
  tex: "data:image/png;base64," + fs.readFileSync(path.join(RP, "textures/entity/mch/rifle.png")).toString("base64"),
};
const server = http.createServer((q, r) => {
  if (q.url === "/") { r.setHeader("content-type", "text/html"); return r.end("<body></body>"); }
  r.setHeader("content-type", "text/javascript"); r.end(fs.readFileSync(path.join(three, path.basename(q.url))));
}).listen(0);
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage(); page.on("pageerror", e => { console.error(e); process.exitCode = 1; });
await page.goto(`http://127.0.0.1:${server.address().port}/`);
const shots = await page.evaluate(async data => {
  const T = await import("/three.module.js"); const rad = Math.PI / 180;
  // Bedrock files mirror X compared to a right-handed scene, hence the sign flips.
  const P = v => new T.Vector3(-v[0], v[1], v[2]), E = r => new T.Euler(-r[0] * rad, -r[1] * rad, r[2] * rad, "ZYX");
  const tex = await new T.TextureLoader().loadAsync(data.tex); tex.magFilter = T.NearestFilter; tex.minFilter = T.NearestFilter; tex.colorSpace = T.SRGBColorSpace;
  function molang(e, vars, q) {
    if (typeof e === "number") return e;
    const m = { lerp: (a, b, t) => a + (b - a) * t, abs: Math.abs, sin: d => Math.sin(d * rad), min: Math.min };
    return +new Function("v", "math", "q", `return (${e})`)(vars, m, q);
  }
  function build(bones, anims, vars = {}, q = {}) {
    const map = {}, scene = new T.Group();
    for (const b of bones) {
      const g = new T.Group(), parent = b.parent && map[b.parent.toLowerCase()], piv = b.pivot ?? [0, 0, 0];
      const rel = P(piv).sub(P(parent?.piv ?? [0, 0, 0])), rot = [...(b.rotation ?? [0, 0, 0])], pos = [0, 0, 0]; let scale = 1;
      for (const a of anims) {
        const k = Object.keys(a.bones).find(n => n.toLowerCase() === b.name.toLowerCase()); if (!k) continue; const t = a.bones[k];
        const val = x => (Array.isArray(x) ? x : [x, x, x]).map(e => molang(e, vars, q));
        if (t.rotation) val(t.rotation).forEach((x, i) => rot[i] += x); if (t.position) val(t.position).forEach((x, i) => pos[i] += x);
        if (t.scale !== undefined) scale *= val(t.scale)[0];
      }
      g.position.copy(rel.add(P(pos))); g.rotation.copy(E(rot)); if (scale === 0) g.visible = false;
      map[b.name.toLowerCase()] = { g, piv }; (parent?.g ?? scene).add(g);
      for (const c of b.cubes ?? []) {
        const geo = new T.BoxGeometry(...c.size), cp = c.pivot ?? piv, holder = new T.Group();
        const order = ["west", "east", "up", "down", "south", "north"], uv = geo.attributes.uv;  // +x in scene is west in file space
        if (c.uv) order.forEach((f, i) => { const { uv: [x, y], uv_size: [w, h] } = c.uv[f];
          [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].forEach(([a, b], j) => uv.setXY(i * 4 + j, a / 64, 1 - b / 64)); });
        const mesh = new T.Mesh(geo, new T.MeshLambertMaterial(c.color ? { color: c.color } : { map: tex }));
        mesh.position.copy(P(c.origin.map((o, i) => o + c.size[i] / 2)).sub(P(cp)));
        holder.position.copy(P(cp).sub(P(piv))); holder.rotation.copy(E(c.rotation ?? [0, 0, 0])); holder.add(mesh); g.add(holder);
      }
    }
    return scene;
  }
  const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  function shot(objs, cam, w, h, bg) {
    const s = new T.Scene(); if (bg) s.background = new T.Color(bg); objs.forEach(o => s.add(o));
    s.add(new T.AmbientLight(0xffffff, 1.9)); const l = new T.DirectionalLight(0xffffff, 1.8); l.position.set(3, 8, -4); s.add(l);
    r.setSize(w, h); r.render(s, cam); return r.domElement.toDataURL("image/png");
  }
  const vars = o => ({ hand: 0, px: 0, py: 0, pz: 0, aim: 0, reload: 0, reload_t: .4, kick: 0, ...o });
  const eye = (w, h) => { const c = new T.PerspectiveCamera(70, w / h, .05, 500); c.position.set(0, 24, 0); c.lookAt(0, 24, 10); return c; };
  const fp = v => { const s = [data.rifle["animation.mch.rifle.first_person"]]; return shot([build(data.geo.bones, s, vars(v))], eye(960, 540), 960, 540, "#888a99"); };
  const res = { fp_right: fp({}), fp_left: fp({ hand: 1 }), fp_aim: fp({ aim: 1 }), fp_reload: fp({ reload: 1 }) };
  const only = n => data.geo.bones.map(b => n.includes(b.name) || !b.cubes ? b : { ...b, cubes: [] });
  const still = [{ bones: { tp_gun: { scale: 0 } } }], gunOnly = () => build(only(["fp_gun", "fp_mag"]), still);
  const grip = data.geo.bones.find(b => b.name === "fp_gun").pivot, c0 = new T.Vector3(-grip[0], grip[1] + 3, grip[2] + 7);
  { const c = new T.OrthographicCamera(-20, 20, 11, -11, .1, 200); c.position.copy(c0).add(new T.Vector3(60, 0, 0)); c.lookAt(c0); res.side = shot([gunOnly()], c, 1200, 660, "#888a99"); }
  { const c = new T.PerspectiveCamera(36, 1, .1, 400); c.position.copy(c0).add(new T.Vector3(25, 13, 56)); c.lookAt(c0); res.icon = shot([gunOnly()], c, 1024, 1024, null); }
  // third person: a plain humanoid with the pose from the pack
  const H = [["root", null, [0, 0, 0]], ["waist", "root", [0, 12, 0]], ["body", "waist", [0, 24, 0], [-4, 12, -2, 8, 12, 4]], ["head", "body", [0, 24, 0], [-4, 24, -4, 8, 8, 8]],
    ["rightArm", "body", [-5, 22, 0], [-8, 12, -2, 4, 12, 4]], ["leftArm", "body", [5, 22, 0], [4, 12, -2, 4, 12, 4]], ["rightLeg", "root", [-1.9, 12, 0], [-3.9, 0, -2, 4, 12, 4]], ["leftLeg", "root", [1.9, 12, 0], [-.1, 0, -2, 4, 12, 4]]]
    .map(([name, parent, pivot, c]) => ({ name, parent, pivot, cubes: c ? [{ origin: c.slice(0, 3), size: c.slice(3), color: name === "head" ? "#c8a07a" : "#55607a" }] : [] }));
  for (const n of ["aim", "slide"]) {
    const a = data.player["animation.mch.player." + n], q = { target_x_rotation: 0, target_y_rotation: 0 };
    const c = new T.PerspectiveCamera(35, 1, .1, 400); c.position.set(70, 34, -60); c.lookAt(0, 16, -6);
    res["tp_" + n] = shot([build(H, [a], {}, q), build(data.geo.bones, [a, data.rifle["animation.mch.rifle.third_person"]], {}, q)], c, 640, 640, "#888a99");
  }
  return res;
}, data);
for (const [n, u] of Object.entries(shots)) fs.writeFileSync(n === "icon" ? path.join(root, "tools/icon_rifle.png") : path.join(outDir, n + ".png"), Buffer.from(u.split(",")[1], "base64"));
await browser.close(); server.close(); console.log("rendered", Object.keys(shots).join(" "));
