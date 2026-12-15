import { searchUrl } from "./settings.js";

export const ROUTES = {
    home: { label: "jaxsons math", page: "pages/home.html" },
    games: { label: "games", page: "pages/games.html" },
    watch: { label: "watch", page: "pages/watch.html" },
    music: { label: "music", page: "pages/music.html" },
    chat: { label: "chat", page: "pages/chat.html" },
    extensions: { label: "extensions", page: "pages/extensions.html" },
    settings: { label: "settings", page: "pages/settings.html" },
    history: { label: "history", page: "pages/history.html" },
    devtools: { label: "devtools" }, // a docked panel on the current tab, not a page
    notfound: { label: "not found", page: "pages/notfound.html" },
};

const ALIASES = { new: "home", newtab: "home", blank: "home" };
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const LOCAL_HOST = /^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d+)?([/?#]|$)/i;
const DOMAIN = /^[^\s/?#@]+\.(\p{L}{2,}|xn--[a-z0-9-]+)\.?(:\d+)?([/?#]|$)/iu;
const PROXY_PATH = /^\/~\/sj\/[^/]+\/[^/]+\/(.+)$/;

export const routeUrl = (route) => `jxmath://${route}`;
export const pageUrl = (route) => new URL(`../../${ROUTES[route].page}`, import.meta.url).href;

/** Maps address-bar text to either an internal route or a web address (searching when it isn't one). */
export function resolveInput(value) {
    const text = value.trim();
    const internal = text.match(/^(?:jxmath:\/\/|about:)([a-z]*)/i);
    if (internal) {
        const name = ALIASES[internal[1].toLowerCase()] ?? (internal[1].toLowerCase() || "home");
        if (ROUTES[name] && name !== "notfound") return { kind: "route", route: name, url: routeUrl(name) };
        if (/^jxmath:\/\//i.test(text)) return { kind: "route", route: "notfound", url: text };
    }
    const search = () => ({ kind: "web", url: searchUrl(text), searched: true });
    const web = (address) => { try { return { kind: "web", url: new URL(address) && address }; } catch { return search(); } };
    if (/^(javascript|data|file|blob):/i.test(text)) return search();
    // only web addresses can go through the proxy; ftp://, chrome:// and friends get searched instead
    if (SCHEME.test(text)) return /^https?:\/\//i.test(text) ? web(text) : search();
    if (!/\s/.test(text)) {
        if (LOCAL_HOST.test(text)) return web(`http://${text}`);
        if (DOMAIN.test(text)) return web(`https://${text}`);
    }
    return search();
}

// Sites that need DRM to play anything. They load, but their video player won't work through any web proxy.
const DRM = /(^|\.)(netflix\.com|disneyplus\.com|hulu\.com|primevideo\.com|max\.com|peacocktv\.com|paramountplus\.com)$/;
export const needsDrm = (url) => { try { return DRM.test(new URL(url).hostname); } catch { return false; } };

/** The proxy serves pages under /~/sj/<id>/<id>/<encoded real url>; this recovers the real one. */
export function realUrlFromPath(pathname) {
    const match = pathname.match(PROXY_PATH);
    if (!match) return "";
    try { return decodeURIComponent(match[1]); } catch { return match[1]; }
}

/** Game links that point at a folder get /index.html added, as Lyra does. */
export function gameUrl(url) {
    try {
        const parsed = new URL(url);
        if (parsed.search || parsed.pathname.split("/").pop().includes(".")) return url;
        parsed.pathname = parsed.pathname.replace(/\/?$/, "/index.html");
        return parsed.href;
    } catch {
        return url;
    }
}

export const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ""; } };
export const originOf = (url) => { try { return new URL(url).origin; } catch { return ""; } };
export const isWeb = (url) => /^https?:\/\//i.test(url);

/** Two addresses count as the same bookmark if they only differ by hash, trailing slash or host case. */
export function canonical(url) {
    try {
        const parsed = new URL(url);
        parsed.hash = "";
        return parsed.href.replace(/\/$/, "");
    } catch {
        return url;
    }
}
