import { read, write, watch } from "./store.js";
import { applyTheme, customThemeId } from "./theme.js";

export const THEMES = ["midnight", "nebula", "eclipse", "starlight", "aurora", "sunset", "ocean", "rose", "forest", "crimson", "mono", "amber"];

export const SEARCH_ENGINES = {
    duckduckgo: { name: "DuckDuckGo", url: "https://duckduckgo.com/?q=" },
    google: { name: "Google", url: "https://www.google.com/search?q=" },
    bing: { name: "Bing", url: "https://www.bing.com/search?q=" },
    brave: { name: "Brave", url: "https://search.brave.com/search?q=" },
    ecosia: { name: "Ecosia", url: "https://www.ecosia.org/search?q=" },
};

export const DEFAULTS = {
    theme: "midnight",
    customThemes: [],
    themeEdits: {},
    hiddenThemes: [],
    stars: true,
    cursor: true,
    messages: true,
    overlay: true,
    noise: false,
    motion: "full",
    searchEngine: "duckduckgo",
    suggestions: true,
    blockAds: true,
    restoreTabs: true,
    saveHistory: true,
    antiClose: false,
    autoBlank: false,
    panicKey: "",
    panicUrl: "https://classroom.google.com",
};

const KEY = "settings";

function load() {
    const saved = read(KEY, {});
    // settings written by the previous version of the site
    if ("particles" in saved && !("stars" in saved)) saved.stars = saved.particles;
    if ("deledao" in saved && !("noise" in saved)) saved.noise = saved.deledao;
    const merged = { ...DEFAULTS, ...saved };
    const known = THEMES.includes(merged.theme) || merged.customThemes.some((theme) => theme.id === customThemeId(merged.theme));
    if (!known) merged.theme = DEFAULTS.theme;
    if (!SEARCH_ENGINES[merged.searchEngine]) merged.searchEngine = DEFAULTS.searchEngine;
    return merged;
}

export const settings = {
    all: load,
    get: (key) => load()[key],
    set(key, value) {
        write(KEY, { ...load(), [key]: value });
    },
    watch(callback) {
        return watch(KEY, () => callback(load()));
    },
};

export const searchUrl = (query) => SEARCH_ENGINES[settings.get("searchEngine")].url + encodeURIComponent(query);

export const reducedMotion = () =>
    matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.motion === "reduced";

/** Writes the current settings onto a document so themes, cursor and toggles apply at once. */
function applySettings(doc = document) {
    const current = load();
    const root = doc.documentElement;
    applyTheme(doc, current);
    root.dataset.stars = current.stars ? "on" : "off";
    root.dataset.noise = current.noise ? "on" : "off";
    root.dataset.motion = current.motion;
    doc.body?.classList.toggle("custom-cursor", current.cursor);
    doc.body?.classList.toggle("hide-overlay", !current.overlay);
}

/** Applies settings now and again whenever they change anywhere. */
export function followSettings(doc = document) {
    applySettings(doc);
    return settings.watch(() => applySettings(doc));
}
