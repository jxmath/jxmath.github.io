// The command palette (Ctrl+K): type a few letters to open a game, jump to a tab or a setting, or run a command.
import { SOURCES, mergeGames, loadCatalog } from "../lib/games.js";
import { history } from "../lib/history.js";
import { read } from "../lib/store.js";
import { settings, SEARCH_ENGINES } from "../lib/settings.js";
import { ROUTES, resolveInput, routeUrl } from "../lib/url.js";
import { enhanceSearchBars } from "../lib/searchbar.js";
import { icon } from "../lib/icons.js";

const MAX_SHOWN = 30;
const SETTINGS_SECTIONS = ["preferences", "appearance", "tab identity", "privacy", "advanced", "credits"];
const PAGE_ICONS = { home: "home", games: "gamepad", watch: "m-tv", music: "m-note", chat: "chat", extensions: "puzzle", history: "history", settings: "gear" };

/** How well `query` matches `text`: higher is better, -1 means no match. Letters have to appear in order. */
export function score(query, text) {
    const q = query.toLowerCase();
    const t = text.toLowerCase();
    if (!q) return 0;
    if (t === q) return 1000;
    if (t.startsWith(q)) return 800 - t.length;
    const word = t.search(new RegExp(`(^|[^a-z0-9])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
    if (word >= 0) return 600 - word - t.length / 10;
    const inside = t.indexOf(q);
    if (inside >= 0) return 400 - inside - t.length / 10;
    // every letter in order, rewarding runs and word starts
    let position = 0;
    let total = 0;
    let run = 0;
    for (const char of q) {
        const found = t.indexOf(char, position);
        if (found < 0) return -1;
        run = found === position ? run + 1 : 0;
        total += 10 + run * 5 + (found === 0 || /[^a-z0-9]/.test(t[found - 1]) ? 15 : 0);
        position = found + 1;
    }
    return 100 + total / 2 - t.length / 10;
}

export function createPalette(tabs, actions) {
    let root = null;
    let results = [];
    let selected = 0;
    let games = null;
    let before = null;

    function catalog() {
        if (games) return games;
        const lists = SOURCES.map((source) => read(`games:${source.key}`, null)?.games).filter(Boolean);
        if (lists.length) games = mergeGames(lists);
        return games ?? [];
    }

    /** Everything that can be picked, rebuilt each time the palette opens so it reflects the tabs and settings right now. */
    function everything() {
        const items = [];
        for (const tab of tabs.list) {
            items.push({ kind: "tab", icon: tab.isRoute ? PAGE_ICONS[tab.entry.route] ?? "window" : "window", label: tab.title || "new tab", hint: tab === tabs.active ? "this tab" : "switch to tab", run: () => tabs.activate(tab), rank: 3 });
        }
        for (const [route, { label, page }] of Object.entries(ROUTES)) {
            if (!page || route === "notfound") continue;
            items.push({ kind: "page", icon: PAGE_ICONS[route] ?? "window", label: route, hint: "open page", run: () => tabs.create(routeUrl(route)), rank: 2 });
        }
        for (const section of SETTINGS_SECTIONS) {
            items.push({ kind: "setting", icon: "gear", label: `settings ${section}`, hint: "open settings", run: () => tabs.create(`${routeUrl("settings")}#${section}`), rank: 1 });
        }
        const split = tabs.splitting;
        const commands = [
            ["new tab", "plus", actions.newTab, "Ctrl+T"],
            ["close tab", "close", actions.closeTab, "Ctrl+W"],
            ["reopen closed tab", "history", actions.reopenTab, "Ctrl+Shift+T"],
            ["duplicate tab", "copy", actions.duplicateTab],
            [split ? "close split screen" : "split screen", "split", actions.toggleSplit, "Ctrl+\\"],
            ["fullscreen", "fullscreen", actions.fullscreen, "F11"],
            ["reload", "reload", actions.reload, "F5"],
            ["copy link", "copy", actions.copyLink],
            ["new cloaked window", "window", actions.openBlank],
            ["devtools", "devtools", actions.devtools, "F12"],
            ["panic", "close", actions.panic],
            ["export and import data", "copy", () => tabs.create(`${routeUrl("settings")}#preferences`)],
        ];
        for (const [label, iconName, run, shortcut] of commands) items.push({ kind: "command", icon: iconName, label, hint: shortcut ?? "command", run, rank: 1 });
        for (const game of catalog()) items.push({ kind: "game", icon: "gamepad", label: game.name, hint: "play", run: () => tabs.create(game.url, { game }), rank: 0 });
        return items;
    }

    function search(query) {
        const text = query.trim();
        let list = everything();
        if (!text) {
            // nothing typed yet: what you already have open, then the pages and commands
            list = list.filter((item) => item.kind !== "game" && item.kind !== "setting").sort((a, b) => b.rank - a.rank);
        } else {
            list = list.map((item) => ({ item, s: score(text, item.label) })).filter(({ s }) => s >= 0)
                .sort((a, b) => b.s + b.item.rank * 4 - (a.s + a.item.rank * 4)).map(({ item }) => item);
            for (const entry of history.list()) {
                if (list.length > 60) break;
                const s = Math.max(score(text, entry.title || ""), score(text, entry.url));
                if (s >= 300) list.push({ kind: "history", icon: "history", label: entry.title || entry.url, hint: new URL(entry.url).hostname, run: () => tabs.create(entry.url), rank: 0 });
            }
            const target = resolveInput(text);
            const go = target.kind === "web" && !target.searched
                ? { kind: "go", icon: "external", label: `go to ${text}`, hint: "open site", run: () => tabs.create(text) }
                : { kind: "go", icon: "search", label: `search ${SEARCH_ENGINES[settings.get("searchEngine")].name} for "${text}"`, hint: "search", run: () => tabs.create(text) };
            if (target.kind === "web" && !target.searched) list.unshift(go); else list.push(go);
        }
        return list.slice(0, MAX_SHOWN);
    }

    function paint() {
        const list = root.querySelector(".palette-list");
        list.replaceChildren(...results.map((item, index) => {
            const row = Object.assign(document.createElement("button"), { type: "button", className: "palette-row" });
            row.setAttribute("role", "option");
            row.setAttribute("aria-selected", String(index === selected));
            row.innerHTML = `${icon(item.icon)}<span class="palette-label"></span><span class="palette-hint"></span>`;
            row.querySelector(".palette-label").textContent = item.label;
            row.querySelector(".palette-hint").textContent = item.hint;
            row.addEventListener("pointermove", () => { if (selected !== index) { selected = index; mark(); } });
            row.addEventListener("click", () => choose(index));
            return row;
        }));
        if (!results.length) list.append(Object.assign(document.createElement("p"), { className: "palette-empty", textContent: "nothing found" }));
        mark();
    }

    function mark() {
        root.querySelectorAll(".palette-row").forEach((row, index) => {
            const on = index === selected;
            row.setAttribute("aria-selected", String(on));
            if (on) row.scrollIntoView({ block: "nearest" });
        });
    }

    function choose(index) {
        const item = results[index];
        if (!item) return;
        close(false);
        // a beat later, so the page that was focused hasn't taken the keyboard back from what we just opened
        setTimeout(() => item.run(), 0);
    }

    function close(restore = true) {
        if (!root) return;
        root.remove();
        root = null;
        if (restore) (before ?? tabs.active)?.focusPage?.();
    }

    function open() {
        if (root) return close();
        before = tabs.active;
        root = document.createElement("div");
        root.className = "palette";
        root.innerHTML = `<div class="palette-card" role="dialog" aria-label="command palette"><label class="search-bar">${icon("search")}<input type="text" placeholder="open a game, tab, setting or site" spellcheck="false" autocomplete="off" aria-label="command palette"></label><div class="palette-list" role="listbox"></div><p class="palette-foot">↑ ↓ to move · enter to open · esc to close</p></div>`;
        document.body.append(root);
        enhanceSearchBars(root);
        const input = root.querySelector("input");
        const refresh = () => { results = search(input.value); selected = 0; paint(); };
        input.addEventListener("input", refresh);
        root.addEventListener("pointerdown", (event) => { if (event.target === root) close(); });
        root.addEventListener("keydown", (event) => {
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
            else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (results.length) selected = (selected + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
                mark();
            } else if (event.key === "Enter") { event.preventDefault(); choose(selected); }
        });
        refresh();
        input.focus();
        // first visit: the game list may not be cached yet, so fetch it and update the list when it lands
        if (!catalog().length) loadCatalog({ onUpdate: ({ games: loaded }) => { if (root && loaded.length) { games = loaded; refresh(); } } }).catch(() => {});
    }

    return { open, close, toggle: open, get isOpen() { return Boolean(root); } };
}
