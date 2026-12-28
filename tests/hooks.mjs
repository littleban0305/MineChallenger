const map = { "@minecraft/server": "./mock-server.mjs", "@minecraft/server-ui": "./mock-ui.mjs" };
export const resolve = (s, c, next) => (map[s] ? { url: new URL(map[s], import.meta.url).href, shortCircuit: true } : next(s, c));
export async function load(url, c, next) { return next(url, url.includes("/packs/BP/scripts/") ? { ...c, format: "module" } : c); }
