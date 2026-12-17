// The command palette (Ctrl+K). Type what you're after and it searches games, open tabs, pages, settings, history and
// commands at once. It forgives typos, remembers what you open, and does quick maths.
import { SOURCES, mergeGames, loadCatalog } from "../lib/games.js";
import { loadCover } from "../lib/covers.js";
import { history } from "../lib/history.js";
import { read, write } from "../lib/store.js";
import { settings, SEARCH_ENGINES } from "../lib/settings.js";
import { ROUTES, resolveInput, routeUrl } from "../lib/url.js";
import { icon } from "../lib/icons.js";

const PAGE_ICONS = { home: "home", games: "gamepad", watch: "m-tv", music: "m-note", chat: "chat", extensions: "puzzle", history: "history", settings: "gear" };

// [label, section, words people might type instead]
const SETTINGS = [
    ["theme", "appearance", "colors colours dark light look style custom editor"],
    ["particles", "appearance", "snow stars flakes background"],
    ["custom cursor", "appearance", "mouse pointer"],
    ["home message", "appearance", "quote subtitle text"],
    ["reduce motion", "appearance", "animations twinkle"],
    ["search engine", "preferences", "google duckduckgo bing brave default"],
    ["search suggestions", "preferences", "autocomplete"],
    ["prevent closing", "preferences", "confirm close"],
    ["game names", "preferences", "overlay hover covers"],
    ["export and import data", "preferences", "backup restore game saves progress transfer move domain"],
    ["save history", "privacy", "stop saving private incognito off"],
    ["clear browsing history", "privacy", "delete wipe"],
    ["reset all settings", "privacy", "defaults"],
    ["tab cloak", "tab identity", "disguise title icon favicon google classroom docs"],
    ["about:blank cloak", "tab identity", "hide address blank"],
    ["panic key", "tab identity", "hide boss shortcut redirect teacher"],
    ["not loading", "advanced", "check blocked school wifi network diagnose"],
    ["proxy servers", "advanced", "wisp transport connection add server"],
];

const MODES = [["all", ""], ["games", "g"], ["tabs", "t"], ["pages", "p"], ["settings", "s"], ["commands", ">"], ["history", "h"]];
const KIND_OF_MODE = { games: "game", tabs: "tab", pages: "page", settings: "setting", commands: "command", history: "history" };
const KIND_TITLES = { tab: "open tabs", game: "games", page: "pages", setting: "settings", command: "commands", history: "history", calc: "answer", go: "web" };
const LIMITS = { game: 8, tab: 5, page: 4, setting: 4, command: 5, history: 4 };
const KIND_BOOST = { tab: 12, page: 6, setting: 2, command: 4, game: 0, history: -4 };

// ---------- matching ----------

const normalize = (text) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Edit distance between two short words, counting a swapped pair of letters as one slip. Gives up early past `limit`. */
function distance(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let previous2 = [];
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
        const row = [i];
        let best = i;
        for (let j = 1; j <= b.length; j += 1) {
            let cell = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cell = Math.min(cell, previous2[j - 2] + 1);
            row.push(cell);
            best = Math.min(best, cell);
        }
        if (best > limit) return limit + 1;
        previous2 = previous;
        previous = row;
    }
    return previous[b.length];
}

/** How well one typed word fits a list of words: 0 for no fit, 100 for an exact one. */
function wordScore(token, words) {
    const digits = /^\d+$/.test(token);
    let best = 0;
    for (let index = 0; index < words.length; index += 1) {
        const word = words[index];
        let score = 0;
        if (word === token) score = 100;
        else if (digits) score = 0; // "2" is not "20": numbers in a name matter
        else if (word.startsWith(token)) score = 82 - Math.min(20, word.length - token.length);
        else if (token.length >= 3 && word.includes(token)) score = 48;
        else if (token.length >= 4) {
            const limit = token.length >= 8 ? 2 : 1;
            // typos, including ones in a half-typed word
            const slips = Math.min(distance(token, word, limit), distance(token, word.slice(0, token.length), limit));
            if (slips <= limit) score = 62 - slips * 14;
        }
        best = Math.max(best, score - Math.min(index, 6) * 2);
    }
    return best;
}

/** Scores an item against the typed words; 0 means it doesn't match. */
function scoreItem(item, tokens, whole) {
    const fields = item.fields ??= {
        label: normalize(item.label).split(" ").filter(Boolean),
        keywords: normalize(item.keywords ?? "").split(" ").filter(Boolean),
        sub: normalize(item.sub ?? "").split(" ").filter(Boolean),
    };
    const joined = (item.joined ??= fields.label.join(""));
    const initials = (item.initials ??= fields.label.map((word) => word[0]).join(""));
    let total = 0;
    for (const token of tokens) {
        let best = Math.max(wordScore(token, fields.label), wordScore(token, fields.keywords) * 0.7, wordScore(token, fields.sub) * 0.35);
        if (!best && token.length >= 2 && !/^\d+$/.test(token) && initials.startsWith(token)) best = 58; // "bb" finds basketball bros
        if (!best) return 0;
        total += best;
    }
    let score = total / tokens.length;
    const label = fields.label.join(" ");
    if (label === whole) score += 80;
    else if (label.startsWith(whole)) score += 40;
    else if (label.includes(whole)) score += 22;
    if (tokens.length > 1 && joined.includes(whole.replace(/ /g, ""))) score += 12; // "basketballbros" with no space
    return score - Math.min(label.length, 40) / 8;
}

// ---------- tiny calculator: numbers, + - * / % ^ and brackets, no eval ----------

function calculate(text) {
    if (!/^[\d\s+\-*/().%^,]+$/.test(text) || !/\d\s*[+\-*/%^]/.test(text)) return null;
    const tokens = text.replace(/,/g, "").match(/\d+\.?\d*|\.\d+|[+\-*/%^()]/g);
    if (!tokens) return null;
    let position = 0;
    const peek = () => tokens[position];
    function primary() {
        const token = tokens[position++];
        if (token === "(") { const value = sum(); if (tokens[position++] !== ")") throw new Error("bracket"); return value; }
        if (token === "-") return -primary();
        if (token === "+") return primary();
        const number = Number(token);
        if (Number.isNaN(number)) throw new Error("number");
        return number;
    }
    function power() { const base = primary(); if (peek() === "^") { position += 1; return base ** power(); } return base; }
    function product() {
        let value = power();
        while (["*", "/", "%"].includes(peek())) {
            const op = tokens[position++];
            const right = power();
            value = op === "*" ? value * right : op === "/" ? value / right : value % right;
        }
        return value;
    }
    function sum() {
        let value = product();
        while (peek() === "+" || peek() === "-") value = tokens[position++] === "+" ? value + product() : value - product();
        return value;
    }
    try {
        const value = sum();
        if (position !== tokens.length || !Number.isFinite(value)) return null;
        return Number(value.toPrecision(12));
    } catch { return null; }
}

// ---------- the palette ----------

export function createPalette(tabs, actions) {
    let root = null;
    let rows = []; // what's on screen, in order, headers excluded
    let selected = 0;
    let resting = 0; // the keyboard's row; the highlight goes back to it when the pointer leaves
    let games = null;
    let mode = "all";
    let before = null;
    let loading = false;

    const usage = () => read("paletteUsage", {});
    const remember = (item) => {
        if (!settings.get("saveHistory") || !item.id) return;
        const all = usage();
        const now = all[item.id] ?? { n: 0 };
        all[item.id] = { n: now.n + 1, t: Date.now() };
        const kept = Object.entries(all).sort((a, b) => b[1].t - a[1].t).slice(0, 200);
        write("paletteUsage", Object.fromEntries(kept));
    };
    const habit = (id) => {
        const entry = id && usage()[id];
        if (!entry) return 0;
        const fresh = Date.now() - entry.t < 14 * 86_400_000 ? 1 : 0.6;
        return Math.min(30, 8 * Math.log2(1 + entry.n)) * fresh;
    };

    let stamp = "";
    function catalog() {
        // the lists are re-read when another tab or a background refresh has changed them
        const caches = SOURCES.map((source) => read(`games:${source.key}`, null));
        const now = caches.map((cache) => cache?.time ?? 0).join(",");
        if (now !== stamp) {
            stamp = now;
            const lists = caches.map((cache) => cache?.games).filter(Boolean);
            games = lists.length ? mergeGames(lists) : null;
        }
        return games ?? [];
    }

    /** Fetches the game list in the background if this device doesn't have one yet. */
    function warm() {
        if (catalog().length || loading) return;
        loading = true;
        loadCatalog({ onUpdate: () => { if (root) refresh(); } }).catch(() => {}).finally(() => { loading = false; if (root) refresh(); });
    }

    function playGame(game) {
        if (settings.get("saveHistory")) {
            const recent = read("gameRecent", []);
            write("gameRecent", [game.id, ...recent.filter((id) => id !== game.id)].slice(0, 30));
        }
        tabs.create(game.url, { game });
    }

    function everything() {
        const items = [];
        for (const tab of tabs.list) {
            const route = tab.entry?.kind === "route" ? tab.entry.route : "";
            items.push({ id: `tab:${tab.id}`, kind: "tab", icon: PAGE_ICONS[route] ?? "window", label: tab.title || "new tab", sub: tab.entry?.url ?? "", hint: tab === tabs.active ? "this tab" : "switch", run: () => tabs.activate(tab), nomemory: true });
        }
        for (const [route, info] of Object.entries(ROUTES)) {
            if (!info.page || route === "notfound") continue;
            items.push({ id: `page:${route}`, kind: "page", icon: PAGE_ICONS[route] ?? "window", label: info.label ?? route, keywords: route === "watch" ? "watch movies shows" : "", hint: "open", run: () => tabs.create(routeUrl(route)) });
        }
        for (const [label, section, keywords] of SETTINGS) {
            items.push({ id: `setting:${label}`, kind: "setting", icon: "gear", label, keywords, sub: `settings ${section}`, hint: section, run: () => tabs.create(`${routeUrl("settings")}#${encodeURIComponent(section)}`) });
        }
        const split = tabs.splitting;
        const commands = [
            ["new tab", "plus", actions.newTab, "Ctrl+T", "open blank"],
            ["close tab", "close", actions.closeTab, "Ctrl+W", ""],
            ["reopen closed tab", "history", actions.reopenTab, "Ctrl+Shift+T", "undo"],
            ["duplicate tab", "copy", actions.duplicateTab, "", "clone"],
            [split ? "close split screen" : "split screen", "split", actions.toggleSplit, "Ctrl+\\", "side by side unsplit two tabs"],
            ["fullscreen", "fullscreen", actions.fullscreen, "F11", "full screen"],
            ["reload", "reload", actions.reload, "F5", "refresh"],
            ["copy link", "copy", actions.copyLink, "", "url address"],
            ["new cloaked window", "window", actions.openBlank, "", "about:blank hide"],
            ["devtools", "devtools", actions.devtools, "F12", "inspect console"],
            ["panic", "close", actions.panic, "", "hide boss teacher"],
            ["play a random game", "gamepad", () => { const all = catalog(); if (all.length) playGame(all[Math.floor(Math.random() * all.length)]); }, "", "surprise me bored"],
        ];
        for (const [label, iconName, run, shortcut, keywords] of commands) items.push({ id: `command:${label}`, kind: "command", icon: iconName, label, keywords, hint: shortcut || "command", run });
        for (const game of catalog()) items.push({ id: `game:${game.id}`, kind: "game", icon: "gamepad", label: game.name, hint: "play", game, run: () => playGame(game) });
        return items;
    }

    /** Pulls a mode prefix off what was typed ("g slope" means games only). */
    function parse(raw) {
        const match = raw.match(/^(>|[gtphs]\s)\s*/i);
        if (match) {
            const found = MODES.find(([, key]) => key === match[1].trim().toLowerCase());
            if (found) return { mode: found[0], text: raw.slice(match[0].length) };
        }
        return { mode, text: raw };
    }

    function search(raw) {
        const parsed = parse(raw);
        const text = parsed.text.trim();
        const only = KIND_OF_MODE[parsed.mode];
        let items = everything().filter((item) => !only || item.kind === only);
        const groups = [];

        if (only === "history" || (!only && text)) {
            for (const entry of history.list()) {
                let host = "";
                try { host = new URL(entry.url).hostname; } catch { continue; }
                items.push({ id: `history:${entry.url}`, kind: "history", icon: "history", label: entry.title || host, sub: entry.url, hint: host, run: () => tabs.create(entry.url) });
            }
            if (only === "history") items = items.filter((item) => item.kind === "history");
        }

        if (!text) {
            // nothing typed: what's open, games you play, then the rest
            const recent = read("gameRecent", []);
            const favorites = read("gameFavorites", []);
            const byId = new Map(catalog().map((game) => [game.id, game]));
            const pick = (ids, limit) => ids.map((id) => byId.get(id)).filter(Boolean).slice(0, limit).map((game) => items.find((item) => item.id === `game:${game.id}`)).filter(Boolean);
            const sections = [
                ["tab", items.filter((item) => item.kind === "tab")],
                ["game", [...pick(recent, 5), ...pick(favorites, 4).filter((item) => !recent.includes(item.game.id))].slice(0, 7)],
                ["page", items.filter((item) => item.kind === "page")],
                ["command", items.filter((item) => item.kind === "command").slice(0, 6)],
            ];
            if (only === "game") {
                const first = [...pick(recent, 6), ...pick(favorites, 6)];
                const seen = new Set(first.map((item) => item.id));
                return [{ kind: "game", list: [...first, ...items.filter((item) => !seen.has(item.id))].slice(0, 30) }];
            }
            if (only) return [{ kind: only, list: items.filter((item) => item.kind === only).slice(0, 40) }];
            return sections.filter(([, list]) => list.length).map(([kind, list]) => ({ kind, list }));
        }

        const calculated = calculate(text);
        if (calculated !== null) groups.push({ kind: "calc", list: [{ kind: "calc", icon: "copy", label: `${text} = ${calculated.toLocaleString("en-US", { maximumFractionDigits: 10 })}`, hint: "copy answer", run: () => navigator.clipboard?.writeText(String(calculated)).catch(() => {}) }] });

        const words = normalize(text).split(" ").filter(Boolean);
        const whole = words.join(" ");
        if (words.length) {
            const scored = [];
            for (const item of items) {
                const base = scoreItem(item, words, whole);
                if (base > 0) scored.push({ item, score: base + KIND_BOOST[item.kind] + habit(item.id) });
            }
            scored.sort((a, b) => b.score - a.score);
            const byKind = new Map();
            for (const entry of scored) {
                const list = byKind.get(entry.item.kind) ?? [];
                if (list.length < (only ? 40 : LIMITS[entry.item.kind])) list.push(entry);
                byKind.set(entry.item.kind, list);
            }
            // groups run in order of their best match, so the strongest result is always at the top
            for (const [kind, list] of [...byKind].sort((a, b) => b[1][0].score - a[1][0].score)) groups.push({ kind, list: list.map((entry) => entry.item) });
        }

        if (!only) {
            const target = resolveInput(text);
            const address = target.kind === "web" && !target.searched;
            const go = address
                ? { kind: "go", icon: "external", label: `go to ${text}`, hint: "open site", run: () => tabs.create(text) }
                : { kind: "go", icon: "search", label: `search ${SEARCH_ENGINES[settings.get("searchEngine")].name} for "${text}"`, hint: "search", run: () => tabs.create(text) };
            if (address) groups.unshift({ kind: "go", list: [go] }); else groups.push({ kind: "go", list: [go] });
        }
        return groups;
    }

    // ---------- drawing ----------

    function highlight(element, label, query) {
        const words = normalize(query).split(" ").filter((word) => word.length > 0);
        const lower = label.toLowerCase();
        const marks = new Array(label.length).fill(false);
        for (const word of words) {
            let at = lower.indexOf(word);
            while (at >= 0) { for (let i = at; i < at + word.length; i += 1) marks[i] = true; at = lower.indexOf(word, at + word.length); }
        }
        element.replaceChildren();
        let start = 0;
        while (start < label.length) {
            let end = start;
            while (end < label.length && marks[end] === marks[start]) end += 1;
            const part = label.slice(start, end);
            if (marks[start]) element.append(Object.assign(document.createElement("mark"), { textContent: part })); else element.append(part);
            start = end;
        }
    }

    function paint(groups, query) {
        const list = root.querySelector(".palette-list");
        if (!list.dataset.bound) { list.dataset.bound = "1"; list.addEventListener("pointerleave", () => { if (selected !== resting) { selected = resting; mark(false); } }); }
        list.replaceChildren();
        rows = [];
        for (const { kind, list: items } of groups) {
            if (!items.length) continue;
            list.append(Object.assign(document.createElement("p"), { className: "palette-group", textContent: KIND_TITLES[kind] }));
            for (const item of items) {
                const index = rows.length;
                const row = Object.assign(document.createElement("button"), { type: "button", className: `palette-row ${item.kind}` });
                row.setAttribute("role", "option");
                const lead = Object.assign(document.createElement("span"), { className: "palette-lead" });
                if (item.game && (item.game.cover || item.game.covers?.length)) {
                    const image = Object.assign(new Image(), { alt: "", decoding: "async", referrerPolicy: "no-referrer", draggable: false });
                    lead.append(image);
                    loadCover(image, lead, item.game);
                } else lead.innerHTML = icon(item.icon);
                const label = Object.assign(document.createElement("span"), { className: "palette-label" });
                highlight(label, item.label, parse(query).text);
                const hint = Object.assign(document.createElement("span"), { className: "palette-hint", textContent: item.hint });
                row.append(lead, label, hint);
                row.addEventListener("pointermove", () => { if (selected !== index) { selected = index; mark(false); } });
                row.addEventListener("click", () => choose(index));
                list.append(row);
                rows.push({ item, row });
            }
        }
        if (!rows.length) {
            const loadingGames = loading && !catalog().length;
            list.append(Object.assign(document.createElement("p"), { className: "palette-empty", textContent: loadingGames ? "loading games..." : "nothing found" }));
        }
        mark(true);
    }

    function mark(scroll) {
        rows.forEach(({ row }, index) => {
            const on = index === selected;
            row.setAttribute("aria-selected", String(on));
            if (on && scroll) row.scrollIntoView({ block: "nearest" });
        });
    }

    function drawChips() {
        root.querySelectorAll(".palette-chip").forEach((chip) => chip.setAttribute("aria-pressed", String(chip.dataset.mode === mode)));
    }

    function refresh() {
        const input = root.querySelector("input");
        const parsed = parse(input.value);
        if (parsed.mode !== mode) { mode = parsed.mode; drawChips(); }
        selected = 0; resting = 0;
        paint(search(input.value), input.value);
    }

    function choose(index) {
        const entry = rows[index];
        if (!entry) return;
        const { item } = entry;
        if (!item.nomemory) remember(item);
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

    function setMode(next) {
        const input = root.querySelector("input");
        input.value = parse(input.value).text; // a typed prefix gives way to the chip
        mode = next;
        drawChips();
        refresh();
        input.focus();
    }

    function open() {
        if (root) return close();
        before = tabs.active;
        mode = "all";
        root = document.createElement("div");
        root.className = "palette";
        root.innerHTML = `<div class="palette-card" role="dialog" aria-label="command palette">
            <label class="palette-input">${icon("search")}<input type="text" placeholder="search games, tabs, settings, sites" spellcheck="false" autocomplete="off" aria-label="command palette"></label>
            <div class="palette-chips">${MODES.map(([name]) => `<button type="button" class="palette-chip" data-mode="${name}" aria-pressed="false">${name}</button>`).join("")}</div>
            <div class="palette-list" role="listbox"></div>
            <p class="palette-foot"><kbd>↑</kbd><kbd>↓</kbd> move <kbd>enter</kbd> open <kbd>tab</kbd> filter <kbd>esc</kbd> close</p>
        </div>`;
        document.body.append(root);
        const input = root.querySelector("input");
        root.querySelectorAll(".palette-chip").forEach((chip) => chip.addEventListener("click", () => setMode(chip.dataset.mode)));
        input.addEventListener("input", refresh);
        root.addEventListener("pointerdown", (event) => { if (event.target === root) close(); });
        root.addEventListener("keydown", (event) => {
            if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
            else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (rows.length) { selected = (selected + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length; resting = selected; }
                mark(true);
            } else if (event.key === "Enter") { event.preventDefault(); choose(selected); }
            else if (event.key === "Tab") {
                event.preventDefault();
                const at = MODES.findIndex(([name]) => name === mode);
                setMode(MODES[(at + (event.shiftKey ? -1 : 1) + MODES.length) % MODES.length][0]);
            }
        });
        drawChips();
        refresh();
        input.focus();
        warm();
    }

    return { open, close, toggle: open, warm, get isOpen() { return Boolean(root); } };
}
