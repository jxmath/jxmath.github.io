// Game catalog, aggregated from several upstream sources and cached on this device.
// Each source returns [{ id, name, cover, url, source }]; a failing source never blocks the others.
import { proxy } from "./proxy.js";
import { read, write } from "./store.js";

const ORIGINS = {
    selenite: "https://selenite.cc",
    truffled: "https://truffled.lol",
    wasmRip: "https://wasm.rip",
};
const GN_COVERS = "https://cdn.jsdelivr.net/gh/freebuisness/covers@main";
const GN_HTML = "https://cdn.jsdelivr.net/gh/freebuisness/html@main";
const SOURCE_TTL_MS = 6 * 60 * 60 * 1000;
const ATTEMPTS = 2;
const ATTEMPT_TIMEOUT_MS = 12_000;

const text = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
const absolute = (path, base) => { try { return path ? new URL(path, base).href : ""; } catch { return ""; } };

// Direct fetch first (works when the source allows CORS), then through the proxy transport.
const withTimeout = (promise, ms) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), ms))]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getJson(url) {
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (response.ok) return await response.json();
    } catch { /* blocked by CORS or network: fall through to the proxy */ }
    return JSON.parse(await proxy.fetchText(url));
}

export const SOURCES = [
    {
        key: "gn-math",
        href: "https://github.com/gn-math/gn-math.github.io/",
        async load() {
            const zones = await getJson("https://cdn.jsdelivr.net/gh/freebuisness/assets@latest/zones.json");
            return zones
                .filter((zone) => text(zone.name) && !zone.name.includes("[!]") && !zone.name.startsWith("Chat Bot"))
                .map((zone) => ({
                    id: `gn-${zone.id}`,
                    name: text(zone.name),
                    source: "gn-math",
                    cover: text(zone.cover).replace("{COVER_URL}", GN_COVERS).replace("{HTML_URL}", GN_HTML),
                    url: absolute(text(zone.url).replace("{HTML_URL}", GN_HTML), "https://gn-math.dev"),
                }));
        },
    },
    {
        key: "selenite",
        href: "https://selenite.cc/",
        async load() {
            const games = await getJson(`${ORIGINS.selenite}/resources/games.json`);
            return games.filter((game) => text(game.directory) && text(game.name)).map((game) => {
                const directory = `${ORIGINS.selenite}/resources/semag/${encodeURIComponent(game.directory)}`;
                return {
                    id: `selenite-${game.id ?? game.directory}`,
                    name: text(game.name),
                    source: "selenite",
                    cover: absolute(game.cover ?? game.image, `${directory}/`),
                    url: directory,
                };
            });
        },
    },
    {
        key: "truffled",
        href: "https://truffled.lol/",
        async load() {
            const { games } = await getJson(`${ORIGINS.truffled}/js/json/g.json`);
            return games.filter((game) => text(game.name) && game.url).map((game) => ({
                id: `truffled-${game.id ?? game.url}`,
                name: text(game.name),
                source: "truffled",
                cover: absolute(game.thumbnail, ORIGINS.truffled),
                url: absolute(game.url, ORIGINS.truffled),
            }));
        },
    },
    {
        key: "wasm.rip",
        href: "https://wasm.rip/",
        async load() {
            const games = await getJson(`${ORIGINS.wasmRip}/games.json`);
            return games.filter((game) => text(game.name) && game.gameUrl).map((game) => ({
                id: `wasm-${game.id ?? game.gameUrl}`,
                name: text(game.name),
                source: "wasm.rip",
                cover: absolute(game.imageUrl, ORIGINS.wasmRip),
                url: absolute(game.gameUrl, ORIGINS.wasmRip),
            }));
        },
    },
];

// "Slope" on two sources is one game; "Slope 2" is not. Case, accents, spacing and punctuation don't count; digits and words do.
const identity = (name) =>
    name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, "") || name.toLowerCase();

/**
 * Combines every source into one list. The first source to list a game keeps its entry; the others are remembered as
 * `sources` (so filtering by source still finds it) and `alts` (mirrors to fall back to if the first fails to load).
 */
export function mergeGames(lists) {
    const byIdentity = new Map();
    for (const game of lists.flat()) {
        if (!game.url) continue;
        const key = identity(game.name);
        const existing = byIdentity.get(key);
        if (!existing) {
            byIdentity.set(key, { ...game, sources: [game.source], alts: [], covers: [] });
            continue;
        }
        // every source's artwork is kept, so a blocked or missing cover has stand-ins
        if (game.cover && game.cover !== existing.cover && !existing.covers.includes(game.cover)) existing.covers.push(game.cover);
        if (existing.url === game.url) continue;
        if (!existing.sources.includes(game.source)) existing.sources.push(game.source);
        existing.alts.push({ source: game.source, url: game.url });
        if (!existing.cover && game.cover) existing.cover = game.cover;
    }
    return [...byIdentity.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// One source: its own fresh cache, else the network (retried), else its stale cache, else an error.
async function loadSource(source, force) {
    const key = `games:${source.key}`;
    const cached = read(key, null);
    if (!force && cached && Date.now() - cached.time < SOURCE_TTL_MS) return cached.games;

    let failure;
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
        try {
            const games = await withTimeout(source.load(), ATTEMPT_TIMEOUT_MS);
            if (!games.length) throw new Error("returned no games");
            write(key, { time: Date.now(), games });
            return games;
        } catch (error) {
            failure = error;
            await sleep(500 * (attempt + 1));
        }
    }
    if (cached) return cached.games;
    throw failure;
}

/**
 * Loads every source in parallel and reports as each one lands, so games appear as soon as the first source answers
 * instead of waiting for the slowest. Resolves to { games, failed: [source keys] }.
 */
export async function loadCatalog({ force = false, onUpdate } = {}) {
    const lists = SOURCES.map(() => null);
    const failed = new Set();
    const snapshot = () => ({ games: mergeGames(lists.filter(Boolean)), failed: [...failed] });

    await Promise.all(SOURCES.map(async (source, index) => {
        try {
            lists[index] = await loadSource(source, force);
        } catch (error) {
            console.warn(`game source ${source.key} failed: ${error.message}`);
            failed.add(source.key);
        }
        onUpdate?.(snapshot());
    }));
    return snapshot();
}
