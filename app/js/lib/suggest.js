// Suggestions under a search bar: matches from your bookmarks and history first, then DuckDuckGo's free autocomplete.
// Suggestions are fetched directly when the endpoint allows it, otherwise through the proxy transport.
import { bookmarks } from "./bookmarks.js";
import { quickFavicon } from "./favicons.js";
import { history } from "./history.js";
import { icon } from "./icons.js";
import { proxy } from "./proxy.js";
import { settings } from "./settings.js";
import { hostOf } from "./url.js";

const ENDPOINT = "https://duckduckgo.com/ac/?type=list&q=";
const DEBOUNCE_MS = 250;
const DIRECT_TIMEOUT_MS = 1500;
const MAX_LOCAL = 3;
const MAX_REMOTE = 6;

const cache = new Map();
let directBlocked = false; // once the endpoint refuses direct requests (no CORS), don't wait for it again

const pageBusy = () => {
    try { return Boolean((window.jx ?? window.parent?.jx)?.busy?.()); } catch { return false; }
};

async function remoteSuggestions(query) {
    if (cache.has(query)) return cache.get(query);
    const url = ENDPOINT + encodeURIComponent(query);
    let body;
    try {
        if (directBlocked) throw new Error("direct requests are blocked");
        const response = await fetch(url, { signal: AbortSignal.timeout(DIRECT_TIMEOUT_MS) });
        if (!response.ok) throw new Error(`autocomplete responded ${response.status}`);
        body = await response.json();
    } catch {
        directBlocked = true;
        if (pageBusy()) throw new Error("a page is loading"); // don't compete with it for the connection
        body = JSON.parse(await proxy.fetchText(url));
    }
    const suggestions = Array.isArray(body?.[1]) ? body[1].filter((entry) => typeof entry === "string") : [];
    cache.set(query, suggestions);
    return suggestions;
}

function localMatches(query) {
    const needle = query.toLowerCase();
    const seen = new Set();
    const sites = [
        ...bookmarks.list().map((item) => ({ title: item.name, url: item.url })),
        ...history.list().map((item) => ({ title: item.title, url: item.url })),
    ];
    const matches = [];
    for (const site of sites) {
        if (matches.length >= MAX_LOCAL) break;
        if (seen.has(site.url) || !(`${site.title} ${site.url}`.toLowerCase().includes(needle))) continue;
        seen.add(site.url);
        matches.push({ kind: "site", label: site.title || hostOf(site.url), hint: hostOf(site.url), value: site.url });
    }
    return matches;
}

const searchIcon = () => {
    const wrapper = document.createElement("span");
    wrapper.innerHTML = icon("search");
    return wrapper.firstElementChild;
};

/** A search suggestion gets the search icon; a site gets its own favicon (and the search icon if that can't load). */
function iconFor(item) {
    if (item.kind !== "site") return searchIcon();
    const image = Object.assign(new Image(), { className: "suggestion-icon", alt: "", src: quickFavicon(item.value) });
    image.addEventListener("error", () => image.replaceWith(searchIcon()), { once: true });
    return image;
}

/** Adds a suggestion dropdown to `bar` for `input`. `onPick(text)` runs when a suggestion is chosen. */
export function attachSuggestions({ input, bar, onPick }) {
    const box = Object.assign(document.createElement("div"), { className: "suggestions", hidden: true });
    box.setAttribute("role", "listbox");
    bar.append(box);

    let items = [];
    let active = -1;
    let token = 0;
    let timer = 0;

    function render() {
        box.hidden = !items.length;
        box.replaceChildren(...items.map((item, index) => {
            const row = Object.assign(document.createElement("button"), { type: "button", className: `suggestion${index === active ? " active" : ""}` });
            row.setAttribute("role", "option");
            row.append(iconFor(item), Object.assign(document.createElement("span"), { textContent: item.label }));
            if (item.hint) row.append(Object.assign(document.createElement("span"), { className: "hint", textContent: item.hint }));
            row.addEventListener("mousedown", (event) => event.preventDefault()); // keep focus in the input
            row.addEventListener("click", () => pick(item.value));
            return row;
        }));
    }

    function close() {
        token += 1;
        items = [];
        active = -1;
        render();
    }

    function pick(value) {
        close();
        onPick(value);
    }

    async function fetchRemote(query, mine) {
        try {
            const suggestions = await remoteSuggestions(query);
            if (mine !== token) return;
            items = [...items, ...suggestions.slice(0, MAX_REMOTE).map((text) => ({ kind: "search", label: text, value: text }))];
            render();
        } catch { /* offline or blocked: the local matches are enough */ }
    }

    input.addEventListener("input", () => {
        clearTimeout(timer);
        const query = input.value.trim();
        if (!settings.get("suggestions") || !query || /^jxmath:/i.test(query)) return close();
        token += 1;
        active = -1;
        items = localMatches(query);
        render();
        const mine = token;
        timer = setTimeout(() => fetchRemote(query, mine), DEBOUNCE_MS);
    });

    input.addEventListener("keydown", (event) => {
        if (box.hidden) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            // cycles through the items and back to "nothing selected" (-1)
            const slots = items.length + 1;
            const next = (active + 1 + (event.key === "ArrowDown" ? 1 : -1) + slots) % slots;
            active = next - 1;
            render();
        } else if (event.key === "Enter" && active >= 0) {
            event.preventDefault();
            event.stopImmediatePropagation();
            pick(items[active].value);
        } else if (event.key === "Escape") {
            event.stopImmediatePropagation();
            close();
        }
    }, true);

    input.addEventListener("blur", () => setTimeout(close, 120));
}
