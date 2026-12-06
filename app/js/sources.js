// Game catalogs, aggregated from several upstream sources. Each adapter returns
// [{ id, name, cover, url, source }]. A failing source never blocks the others.
(() => {
    const ORIGINS = {
        selenite: "https://selenite.cc",
        truffled: "https://truffled.lol",
        wasmRip: "https://wasm.rip",
    };
    const GN_COVERS = "https://cdn.jsdelivr.net/gh/freebuisness/covers@main";
    const GN_HTML = "https://cdn.jsdelivr.net/gh/freebuisness/html@main";

    const text = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");
    const absolute = (path, base) => {
        try { return path ? new URL(path, base).href : ""; } catch { return ""; }
    };

    // Direct fetch first (works when the source allows CORS), then through the proxy transport.
    async function getJson(url) {
        try {
            const response = await fetch(url);
            if (response.ok) return await response.json();
        } catch { /* blocked by CORS or network: fall through to the proxy */ }
        return JSON.parse(await window.proxy.fetchText(url));
    }

    const SOURCES = [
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

    async function loadAll() {
        const results = await Promise.allSettled(SOURCES.map((source) => source.load()));
        results.forEach((result, index) => {
            if (result.status === "rejected") console.warn(`${SOURCES[index].key} failed`, result.reason);
        });
        const seen = new Set();
        return results
            .flatMap((result) => (result.status === "fulfilled" ? result.value : []))
            .filter((game) => game.url && !seen.has(game.url) && seen.add(game.url))
            .sort((a, b) => a.name.localeCompare(b.name));
    }

    window.GameSources = { SOURCES, loadAll };
})();
