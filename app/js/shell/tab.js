import { proxy } from "../lib/proxy.js";
import { ROUTES, gameUrl, hostOf, needsDrm, originOf, pageUrl, realUrlFromPath, resolveInput, routeUrl } from "../lib/url.js";
import { history } from "../lib/history.js";
import { declaredIcon, faviconFor, quickFavicon } from "../lib/favicons.js";
import { createCat } from "../lib/cat.js";
import { createLoader } from "../lib/loader.js";
import { read, write } from "../lib/store.js";
import { toast } from "../lib/ui.js";
import { applyExtensions } from "../lib/extensions.js";

const LOAD_TIMEOUT_MS = 45_000; // Lyra's game load timeout
const ERROR_TITLES = new Set(["404!!", "Folio", "Error"]); // pages game hosts serve when a game is missing
const POLL_MS = 500;
const MIN_LOADER_MS = 300; // the loading screen is always seen, never a flicker
const LEAVE_CHECK_MS = 15_000; // how long to wait for a page that announced it is leaving

let nextId = 1;

const copiesOf = (game) => [game.url, ...(game.alts ?? []).map((alt) => alt.url)];

function entryFor(input, game) {
    if (game) {
        // start with the copy that worked last time, if this game needed a different one
        const copy = Math.max(0, copiesOf(game).indexOf(read("gameCopies", {})[game.id]));
        const url = gameUrl(copiesOf(game)[copy]);
        return { kind: "web", url, display: url, title: game.name, game, copy, tried: 0 };
    }
    const target = resolveInput(input);
    if (target.kind === "route") return { kind: "route", route: target.route, url: target.url, display: target.url, title: ROUTES[target.route].label };
    return { kind: "web", url: target.url, display: target.url, title: hostOf(target.url) };
}

export class Tab {
    constructor(manager, { pinned = false } = {}) {
        this.manager = manager;
        this.id = nextId++;
        this.entries = [];
        this.index = -1;
        this.loading = false;
        this.error = "";
        this.pinned = pinned;
        this.zoom = 1;
        this.icon = "";
        this.devtools = false;
        this.loader = null;
        this.frame = null;
        this.token = 0;
        this.replaceNext = false;
        this.recoveredOrigin = "";
        this.terminal = null; // "success" or "error": the first outcome of a navigation is final, as in Lyra

        this.pane = document.createElement("div");
        this.pane.className = "pane";
        this.iframe = Object.assign(document.createElement("iframe"), { allowFullscreen: true });
        this.iframe.allow = "fullscreen; autoplay; gamepad; clipboard-read; clipboard-write";
        this.iframe.title = "page";
        this.overlay = Object.assign(document.createElement("div"), { className: "pane-overlay" });
        this.overlay.hidden = true;
        this.pane.append(this.iframe, this.overlay);

        this.iframe.addEventListener("load", () => this.onLoad());
        this.iframe.addEventListener("error", () => this.isGame && this.failGame("this game couldn't be loaded."));
        this.poll = setInterval(() => this.sync(), POLL_MS);
    }

    get entry() { return this.entries[this.index]; }
    get url() { return this.entry?.display ?? ""; }
    get title() { return this.entry?.title || hostOf(this.entry?.url ?? "") || "new tab"; }
    get canGoBack() { return this.index > 0; }
    get canGoForward() { return this.index < this.entries.length - 1; }
    get isGame() { return Boolean(this.entry?.game); }
    get isRoute() { return this.entry?.kind === "route"; }

    // ---------- navigation ----------

    /** Navigates this tab. Pass { game } to launch a game (shown as jxmath://games/<name>). */
    open(input, { game, replace = false, defer = false } = {}) {
        const entry = entryFor(input, game);
        if (entry.route === "devtools" && this.index >= 0) {
            this.manager.devtools.toggle(this);
            this.manager.changed(this);
            return Promise.resolve();
        }
        if (replace && this.index >= 0) {
            this.entries[this.index] = entry;
        } else {
            this.entries.splice(this.index + 1, Infinity, entry);
            this.index = this.entries.length - 1;
        }
        if (entry.kind === "web" && needsDrm(entry.url)) toast("this site uses DRM, so its videos won't play through a proxy", 4500);
        this.healed = false;
        // a restored tab waits until it's looked at, so a refresh doesn't load everything at once
        this.pending = defer;
        if (defer) return this.manager.changed(this);
        return this.load();
    }

    /** Puts back a saved back/forward list without loading the pages in it. */
    restore(stack, index) {
        this.entries = stack.map((url) => entryFor(url));
        this.index = Math.min(Math.max(index, 0), this.entries.length - 1);
        this.pending = true;
        this.manager.changed(this);
    }

    /** Reloads after a failure. Once every copy of a game has failed, retry starts around again. */
    retry() {
        if (this.error && this.isGame) {
            this.entry.tried = 0;
            this.nextCopy();
        }
        this.load();
    }

    /** Points a game at its copy on the next source, if there is one that hasn't been tried. */
    nextCopy() {
        const entry = this.entry;
        const copies = copiesOf(entry.game);
        if (copies.length < 2 || entry.tried + 1 >= copies.length) return false;
        entry.tried += 1;
        entry.copy = (entry.copy + 1) % copies.length;
        entry.url = entry.display = gameUrl(copies[entry.copy]);
        entry.title = entry.game.name; // not the failed copy's error page title
        return true;
    }

    /** A game didn't load: move on to another copy by itself, and only show the error when none are left. */
    failGame(message) {
        if (!this.nextCopy()) return this.fail(message);
        if (this.manager.active === this) toast("that copy didn't load. trying another one");
        this.load();
    }

    back() { if (this.canGoBack) { this.index -= 1; this.load(); } }
    forward() { if (this.canGoForward) { this.index += 1; this.load(); } }

    reload() {
        if (this.error || !this.frame || this.isRoute) return this.load();
        this.begin();
        this.frame.reload();
    }

    stop() {
        try { this.iframe.contentWindow.stop(); } catch { /* not reachable */ }
        this.finish();
    }

    /** Hands the keyboard to the page, so arrow keys and the space bar reach a game instead of going nowhere. */
    focusPage() {
        if (this.manager.active !== this) return;
        const held = document.activeElement;
        // someone typing in the address bar (or any field out here) keeps the keyboard
        if (held && held !== this.iframe && held.matches?.("input, textarea, select, [contenteditable]")) return;
        try {
            this.iframe.focus({ preventScroll: true });
            this.window()?.focus();
        } catch { /* the page is between loads */ }
    }

    /** Loads the current entry into the iframe. */
    async load() {
        const entry = this.entry;
        if (!entry) return;
        this.pending = false;
        const token = ++this.token;
        this.begin();
        this.replaceNext = entry.kind === "web";
        this.icon = entry.game?.cover || (entry.kind === "route" ? "" : quickFavicon(entry.url));

        if (entry.kind === "route") {
            this.iframe.contentWindow.location.replace(pageUrl(entry.route) + (entry.url.match(/#\S*$/)?.[0] ?? ""));
            return;
        }
        try {
            this.frame ??= await proxy.createFrame(this.iframe);
            if (token !== this.token) return;
            this.frame.go(entry.url);
        } catch (error) {
            console.error(error);
            if (token === this.token) this.fail("the proxy couldn't start. check the proxy server in settings.");
        }
    }

    begin() {
        this.loading = true;
        this.error = "";
        this.terminal = null;
        clearTimeout(this.timeout);
        this.timeout = setTimeout(() => {
            if (!this.loading) return;
            if (this.isGame) this.failGame("this game is taking too long to load.");
            else this.fail("this page is taking too long to load.");
        }, LOAD_TIMEOUT_MS);
        this.pane.classList.toggle("game", this.isGame);
        this.renderOverlay();
        this.manager.changed(this);
    }

    finish() {
        this.terminal = "success";
        clearTimeout(this.timeout);
        this.loading = false;
        this.renderOverlay();
        this.manager.changed(this);
    }

    fail(message) {
        this.terminal = "error";
        clearTimeout(this.timeout);
        this.loading = false;
        this.error = message;
        this.renderOverlay();
        this.manager.changed(this);
    }

    // ---------- the document inside the frame ----------

    window() {
        try { return this.iframe.contentWindow?.document ? this.iframe.contentWindow : null; } catch { return null; }
    }

    onLoad() {
        if (this.terminal === "error") return;
        const win = this.window();
        if (!win || win.location.href === "about:blank") return;

        // the service worker couldn't match this address to a tab: load it again with the live connection, once
        if (win.document.querySelector('meta[name="jx-lost"]')) {
            if (this.healed) return this.fail("the proxy lost this page. retry, or refresh the whole site.");
            this.healed = true;
            return this.load();
        }
        const errorBack = win.document.querySelector("[data-back]");
        if (errorBack && win.document.querySelector('meta[name="jx-error"]')) {
            errorBack.onclick = () => (this.canGoBack ? this.back() : this.open(routeUrl("home")));
            win.document.querySelector("[data-retry]").onclick = () => this.load();
        }

        const status = win.performance?.getEntriesByType?.("navigation")[0]?.responseStatus ?? 0;
        if (this.isGame && (status >= 400 || ERROR_TITLES.has(win.document.title?.trim()) || win.document.querySelector('meta[name="jx-error"], meta[name="jx-blocked"][content="porn"]'))) {
            return this.failGame("this game couldn't be loaded. the host may be down.");
        }

        win.addEventListener("keydown", (event) => this.manager.keydown(event), true);
        // in a split screen, using a page makes its side the active one (the window blur event only fires for the first switch)
        for (const type of ["pointerdown", "focusin"]) win.addEventListener(type, () => this.manager.paneUsed(this), true);
        win.addEventListener("beforeunload", () => this.leaving(win));
        if (this.zoom !== 1) win.document.documentElement.style.zoom = this.zoom;

        this.sync();
        this.finish();
        this.replaceNext = false;
        this.manager.emit("load", this);
        this.focusPage();

        const entry = this.entry;
        if (entry?.kind === "web" && !entry.game) applyExtensions(win, entry.url);
        if (entry?.game && entry.tried) {
            write("gameCopies", { ...read("gameCopies", {}), [entry.game.id]: copiesOf(entry.game)[entry.copy] });
            entry.tried = 0;
        }
        if (entry?.kind === "web" && !entry.game && !win.document.querySelector('meta[name="jx-blocked"]')) history.record(entry.url, this.title === hostOf(entry.url) ? "" : this.title);
    }

    /** Mirrors what the page is doing (address, title, icon) into the tab. Runs on a timer and after each load. */
    sync() {
        const win = this.window();
        const entry = this.entry;
        if (!win || !entry || entry.kind !== "web") return;

        const real = realUrlFromPath(win.location.pathname);
        if (!real) return; // still showing the previous (internal) page
        if (real !== entry.url) this.followNavigation(real, win);

        const title = win.document.title;
        if (title && title !== this.entry.title) {
            this.entry.title = title;
            if (!this.isGame) history.setTitle(this.entry.url, title);
            this.manager.changed(this);
        }
    }

    // The page moved itself (a link, a script, or a redirect). Redirects during our own load replace the entry; later moves add one.
    followNavigation(real, win) {
        const entry = this.entry;
        const traversed = win.performance?.getEntriesByType?.("navigation")[0]?.type === "back_forward";
        const step = traversed ? [-1, 1].find((offset) => this.entries[this.index + offset]?.url === real) : undefined;
        if (step) {
            this.index += step; // the browser's own back or forward button
        } else if (this.replaceNext || entry.game) {
            entry.url = real;
            entry.display = real;
        } else {
            this.entries.splice(this.index + 1, Infinity, { kind: "web", url: real, display: real, title: "" });
            this.index = this.entries.length - 1;
            if (this.manager.active === this) history.record(real);
        }
        this.manager.changed(this);
    }

    /** The direct icon didn't load: ask the proxy for the page's own icon. Resolves to whether one was found. */
    async recoverIcon() {
        const url = this.entry?.url;
        const win = this.window();
        if (!url || !win) return false;
        const icon = await faviconFor(url, declaredIcon(win.document, url));
        if (!icon || originOf(this.entry?.url ?? "") !== originOf(url)) return false;
        this.icon = icon;
        this.manager.changed(this);
        return true;
    }

    setZoom(value) {
        this.zoom = Math.min(3, Math.max(0.25, Math.round(value * 100) / 100));
        const win = this.window();
        if (win) win.document.documentElement.style.zoom = this.zoom === 1 ? "" : this.zoom;
        this.manager.changed(this);
    }

    // ---------- loading + error overlay ----------

    renderOverlay() {
        if (this.error) {
            this.removeLoader();
            return this.drawError();
        }
        this.overlay.hidden = true;
        this.overlay.replaceChildren();
        if (this.loading) return this.showLoader();
        this.dropLoader();
    }

    /** Covers the frame with the loading screen at once, so the old page or a half-painted new one is never seen. */
    showLoader() {
        clearTimeout(this.dropTimer);
        if (this.loader) return;
        this.loader = createLoader();
        this.loaderShownAt = performance.now();
        this.pane.append(this.loader);
    }

    /** Lifts the loading screen (after it has been up long enough to read) and fades the new page in. */
    dropLoader() {
        const loader = this.loader;
        if (!loader) return;
        const wait = Math.max(0, MIN_LOADER_MS - (performance.now() - this.loaderShownAt));
        clearTimeout(this.dropTimer);
        this.dropTimer = setTimeout(() => {
            if (this.loading || this.loader !== loader) return;
            this.loader = null;
            loader.classList.add("leaving");
            setTimeout(() => loader.remove(), 300);
            this.iframe.classList.remove("reveal");
            void this.iframe.offsetWidth; // restart the animation
            this.iframe.classList.add("reveal");
        }, wait);
    }

    removeLoader() {
        clearTimeout(this.dropTimer);
        this.loader?.remove();
        this.loader = null;
    }

    /** The page is about to navigate itself (a link or form): show the loading screen before it unloads. */
    leaving(win) {
        if (this.loading || this.error) return;
        const document = win.document;
        this.begin();
        // a page that cancels its own "leave site?" prompt never navigates, so don't leave the loader up forever
        setTimeout(() => { if (this.loading && this.window()?.document === document) this.finish(); }, LEAVE_CHECK_MS);
    }

    drawError() {
        const cat = createCat();
        cat.set("error");
        const message = Object.assign(document.createElement("p"), { textContent: this.error });
        const row = Object.assign(document.createElement("div"), { className: "row" });
        const extra = (text, run) => {
            const node = Object.assign(document.createElement("button"), { className: "btn", textContent: text });
            node.addEventListener("click", run);
            row.append(node);
        };
        const retry = Object.assign(document.createElement("button"), { className: "btn primary", textContent: "retry" });
        retry.addEventListener("click", () => this.retry());
        row.append(retry);
        if (this.isGame) {
            const games = Object.assign(document.createElement("button"), { className: "btn", textContent: "back to games" });
            games.addEventListener("click", () => this.open(routeUrl("games")));
            row.append(games);
        } else {
            if (this.canGoBack) extra("go back", () => this.back());
            extra("proxy settings", () => this.open(`${routeUrl("settings")}`));
        }
        this.overlay.replaceChildren(cat.element, message, row);
        this.overlay.hidden = false;
    }

    // ---------- teardown + serialisation ----------

    destroy() {
        clearInterval(this.poll);
        clearTimeout(this.dropTimer);
        clearTimeout(this.timeout);
        this.pane.remove();
    }

    snapshot() {
        const entry = this.entry;
        if (!entry) return null;
        const stack = entry.game ? undefined : this.entries.filter((item) => !item.game).map((item) => item.url);
        const index = entry.game ? 0 : this.entries.filter((item) => !item.game).indexOf(entry);
        return { url: entry.url, game: entry.game, pinned: this.pinned, stack, index };
    }
}
