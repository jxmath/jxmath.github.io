import { followSettings } from "../lib/settings.js";
import { enhanceSearchBars } from "../lib/searchbar.js";
import { proxy } from "../lib/proxy.js";
import { routeUrl, ROUTES } from "../lib/url.js";
import { mountAds } from "../lib/ads.js";
import { Tabs } from "./tabs.js";
import { createActions } from "./actions.js";
import { createKeyHandler } from "./shortcuts.js";
import { createToolbar } from "./toolbar.js";
import { showMenu } from "./menu.js";
import { createDevtools } from "./devtools.js";
import { toast } from "../lib/ui.js";
import { startCloak } from "./cloak.js";
import { createPlayer } from "./player.js";
import { createPalette } from "./palette.js";

setTimeout(() => proxy.warm(), 0); // the engine starts first thing; everything else can wait for it
followSettings();
enhanceSearchBars();
startCloak();
mountAds();

const holder = {};
const tabs = new Tabs({
    strip: document.getElementById("tabs"),
    viewport: document.getElementById("viewport"),
    newTabButton: document.getElementById("new-tab"),
    onKey: (event) => holder.onKey(event),
    onContextMenu: (tab, event) => showMenu([
        { label: "reload", icon: "reload", run: () => tab.reload() },
        { label: "duplicate", icon: "copy", run: () => tabs.duplicate(tab) },
        tabs.group?.includes(tab)
            ? { label: "close split screen", icon: "split", run: () => tabs.unsplit() }
            : { label: "split with this tab", icon: "split", run: () => tabs.split(tab), disabled: tab === tabs.active },
        { label: tab.pinned ? "unpin" : "pin", icon: "pin", run: () => tabs.togglePin(tab) },
        "-",
        { label: "close", icon: "close", shortcut: "Ctrl+W", run: () => tabs.close(tab) },
        { label: "close other tabs", icon: "close", run: () => tabs.closeOthers(tab), disabled: tabs.list.length < 2 },
        { label: "close tabs to the right", icon: "close", run: () => tabs.closeToRight(tab), disabled: tabs.list.at(-1) === tab },
    ], { point: { x: event.clientX, y: event.clientY } }),
});

tabs.devtools = createDevtools(tabs);
const actions = createActions(tabs, tabs.devtools);
const palette = createPalette(tabs, actions);
actions.palette = palette.toggle;
// get the game list ready so searching for a game works the first time
setTimeout(() => palette.warm(), 4000);
holder.onKey = createKeyHandler(tabs, actions);
document.addEventListener("keydown", holder.onKey, true);
createToolbar(tabs, actions);

/** What pages inside the browser can call. */
const player = createPlayer();

// music belongs to the music tab: when no tab is showing it any more, it stops
const musicOpen = () => tabs.list.some((tab) => tab.entry?.kind === "route" && tab.entry.route === "music");
const stopOrphanedMusic = () => { if (!musicOpen()) player.stop(); };
tabs.on("close", stopOrphanedMusic);
tabs.on("change", stopOrphanedMusic);

window.jx = {
    player,
    proxy,
    tabs,
    /** Navigates the tab that owns `from` (a page's window), or the active tab. */
    navigate(input, { from, newTab = false, background = false } = {}) {
        if (newTab) return tabs.create(input, { activate: !background });
        (tabs.owning(from) ?? tabs.active).open(input);
    },
    /** True while any tab is loading: background work (prefetching, suggestions) holds off so real loads get the connection. */
    busy: () => tabs.list.some((tab) => tab.loading),
    openGame(game, { background = false } = {}) {
        tabs.create(game.url, { game, activate: !background });
    },
};

window.addEventListener("error", (event) => console.error(event.message));

const PREFETCH_PAGES = ["games", "watch", "music", "settings", "history", "chat"];
const CATALOG_DELAY_MS = 8000;
const CATALOG_RETRY_MS = 5000;

/** When the browser is idle: fetch the other pages and their code, and fill the games cache, so none of them wait later. */
function warmApp() {
    const idle = window.requestIdleCallback ?? ((callback) => setTimeout(callback, 1500));
    idle(() => {
        for (const name of PREFETCH_PAGES) {
            for (const [rel, path] of [["prefetch", `pages/${name}.html`], ["prefetch", `css/pages/${name}.css`], ["modulepreload", `js/pages/${name}.js`]]) {
                document.head.append(Object.assign(document.createElement("link"), { rel, href: path }));
            }
        }
        // the games list is cached for next time, but never while a page is loading
        const warmCatalog = () => {
            if (tabs.list.some((tab) => tab.loading)) return setTimeout(warmCatalog, CATALOG_RETRY_MS);
            import("../lib/games.js").then(({ loadCatalog }) => loadCatalog()).catch(() => {});
        };
        setTimeout(warmCatalog, CATALOG_DELAY_MS);
    }, { timeout: 4000 });
}

const params = new URLSearchParams(location.search);
const hashRoute = location.hash.slice(1);
const initial = params.get("q") ?? (ROUTES[hashRoute] ? routeUrl(hashRoute) : null);
const restored = tabs.restoreSession();
if (initial) {
    tabs.create(initial);
    window.history.replaceState(null, "", location.pathname); // a refresh shouldn't open it a second time
} else if (!restored) tabs.create(routeUrl("home"));
document.documentElement.classList.add("ready");

// start the proxy engine in the background, then lift the boot loader once fonts are ready
proxy.servers.onSwitch(() => toast("proxy server changed. it dropped, so we moved to another one"));
warmApp();
const bootLoader = document.getElementById("boot-loader");
// a font that never finishes loading must not keep the loading screen up
const lift = () => {
    if (!bootLoader.isConnected) return;
    bootLoader.classList.add("leaving");
    setTimeout(() => bootLoader.remove(), 350);
};
Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 2500))]).then(() => setTimeout(lift, 250));
