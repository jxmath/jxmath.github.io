import { Tab } from "./tab.js";
import { icon } from "../lib/icons.js";
import { read, write, remove } from "../lib/store.js";
import { originOf, routeUrl } from "../lib/url.js";
import { settings } from "../lib/settings.js";
import { asset } from "../lib/icons.js";
import { toast } from "../lib/ui.js";

const MAX_CLOSED = 15;
const DRAG_THRESHOLD = 5;
const MIN_SPLIT = 640; // narrower than this and the two sides would be unusable
const SESSION_KEY = "session";
const GLOBE = asset("images/globe.svg");

/** Owns the tab strip and the tabs behind it: creating, switching, closing, pinning and drag-reordering. */
export class Tabs extends EventTarget {
    constructor({ strip, viewport, newTabButton, onContextMenu, onKey }) {
        super();
        this.strip = strip;
        this.viewport = viewport;
        this.list = [];
        this.active = null;
        this.closed = [];
        this.group = null; // two tabs shown side by side: [left, right]
        this.activatedAt = 0;
        this.ratio = 0.5; // how much of the width the left one gets
        this.contextMenu = onContextMenu;
        this.keydown = onKey;
        this.divider = Object.assign(document.createElement("div"), { className: "split-divider", hidden: true, tabIndex: 0 });
        this.divider.setAttribute("role", "separator");
        this.divider.setAttribute("aria-orientation", "vertical");
        this.divider.setAttribute("aria-label", "resize split screen");
        this.divider.addEventListener("pointerdown", (event) => this.dragDivider(event));
        this.divider.addEventListener("keydown", (event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            this.setRatio(this.ratio + (event.key === "ArrowLeft" ? -0.03 : 0.03));
            this.saveSession();
        });
        this.divider.addEventListener("dblclick", () => this.setRatio(0.5));
        const end = Object.assign(document.createElement("button"), { type: "button", className: "split-end", innerHTML: icon("close") });
        end.setAttribute("aria-label", "close split screen");
        end.title = "close split screen";
        end.addEventListener("pointerdown", (event) => event.stopPropagation());
        end.addEventListener("click", () => this.unsplit());
        this.divider.append(end);
        viewport.append(this.divider);
        // a click inside a page frame never reaches this document, but the window losing focus tells us which side was used
        window.addEventListener("blur", () => setTimeout(() => {
            if (performance.now() - this.activatedAt < 500) return; // focus is still settling after we switched tabs ourselves
            const side = this.group?.find((tab) => tab.iframe === document.activeElement);
            if (side && side !== this.active) this.activate(side);
        }, 0));
        // a window made too narrow shows just the active side, and the split comes back when it's wide again
        new ResizeObserver(() => { if (this.group) { this.layout(); this.emit("change", this.active); } }).observe(viewport);
        window.addEventListener("pagehide", () => this.saveSession());
        newTabButton.addEventListener("click", () => this.create(routeUrl("home")));
        strip.addEventListener("dblclick", (event) => { if (event.target === strip) this.create(routeUrl("home")); });
    }

    emit(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })); }
    /** Subscribes to a manager event and returns a function that unsubscribes. */
    on(name, callback) {
        const listener = (event) => callback(event.detail);
        this.addEventListener(name, listener);
        return () => this.removeEventListener(name, listener);
    }

    // ---------- lifecycle ----------

    create(input, { game, activate = true, pinned = false, after = this.active, stack, index = 0 } = {}) {
        const tab = new Tab(this, { pinned });
        tab.el = this.buildTabElement(tab);

        const at = after ? this.list.indexOf(after) + 1 : this.list.length;
        const position = pinned ? this.list.filter((other) => other.pinned).length : Math.max(at, this.list.filter((other) => other.pinned).length);
        this.list.splice(position, 0, tab);
        this.strip.insertBefore(tab.el, this.strip.children[position] ?? null);
        this.viewport.append(tab.pane);

        if (stack?.length > 1) tab.restore(stack, index);
        else tab.open(input, { game, defer: this.restoring });
        if (activate || !this.active) this.activate(tab);
        this.emit("create", tab);
        return tab;
    }

    close(tab) {
        const index = this.list.indexOf(tab);
        if (index < 0) return;
        const snapshot = tab.snapshot();
        if (snapshot) this.closed.unshift(snapshot);
        this.closed.length = Math.min(this.closed.length, MAX_CLOSED);

        if (this.group?.includes(tab)) this.group = null;
        this.list.splice(index, 1);
        tab.destroy();
        tab.el.remove();
        this.emit("close", tab);

        if (!this.list.length) return this.create(routeUrl("home"));
        if (tab === this.active) this.activate(this.list[Math.min(index, this.list.length - 1)]);
        this.saveSession();
    }

    closeOthers(keep) { this.list.filter((tab) => tab !== keep && !tab.pinned).forEach((tab) => this.close(tab)); }
    closeToRight(from) { this.list.slice(this.list.indexOf(from) + 1).filter((tab) => !tab.pinned).forEach((tab) => this.close(tab)); }

    reopen() {
        const last = this.closed.shift();
        if (last) this.create(last.url, last);
    }

    duplicate(tab) {
        const entry = tab.entry;
        this.create(entry?.url ?? routeUrl("home"), { game: entry?.game, after: tab });
    }

    activate(tab) {
        this.active = tab;
        this.activatedAt = performance.now();
        if (tab.pending && !this.restoring) tab.load();
        this.layout();
        tab.el.scrollIntoView({ inline: "nearest", block: "nearest" });
        this.emit("activate", tab);
        this.changed(tab);
        setTimeout(() => tab.focusPage(), 0); // after the click that picked the tab has finished moving focus
    }

    // ---------- split screen ----------

    get splitting() { return Boolean(this.group?.includes(this.active)) && this.viewport.clientWidth >= MIN_SPLIT; }

    /** A page in the split was clicked or focused: that side becomes the active tab. */
    paneUsed(tab) {
        if (this.group?.includes(tab) && tab !== this.active && this.splitting) this.activate(tab);
    }

    /** Shows which panes are visible: the active tab, plus its partner while a split is on. */
    layout() {
        const showing = this.splitting ? this.group : null;
        this.viewport.style.setProperty("--split", this.ratio);
        for (const tab of this.list) {
            const on = tab === this.active;
            const side = showing ? showing.indexOf(tab) : -1;
            tab.el.classList.toggle("active", on);
            tab.el.classList.toggle("in-split", Boolean(this.group?.includes(tab)));
            tab.el.setAttribute("aria-selected", on);
            tab.pane.classList.toggle("active", on);
            tab.pane.classList.toggle("beside", side >= 0);
            tab.pane.classList.toggle("split-a", side === 0);
            tab.pane.classList.toggle("split-b", side === 1);
        }
        this.divider.hidden = !showing;
        if (showing && !this.restoring) for (const tab of showing) if (tab.pending) tab.load();
    }

    /** Puts `other` (or a new tab) beside the current one. */
    split(other) {
        if (this.viewport.clientWidth < MIN_SPLIT) return toast("the window is too narrow for split screen");
        const first = this.active;
        if (!first || other === first) return;
        other ??= this.create(routeUrl("home"), { activate: false, after: first });
        this.group = [first, other];
        this.ratio = 0.5;
        this.activate(other);
    }

    unsplit() {
        if (!this.group) return;
        this.group = null;
        this.layout();
        this.emit("change", this.active);
        this.saveSession();
        this.active?.focusPage();
    }

    toggleSplit() { this.splitting ? this.unsplit() : this.split(); }

    setRatio(value) {
        this.ratio = Math.min(0.8, Math.max(0.2, value));
        this.viewport.style.setProperty("--split", this.ratio);
    }

    dragDivider(event) {
        event.preventDefault();
        const box = this.viewport.getBoundingClientRect();
        this.viewport.classList.add("splitting"); // frames would swallow the pointer, so they ignore it while dragging
        const move = (e) => this.setRatio((e.clientX - box.left) / box.width);
        const stop = () => {
            this.viewport.classList.remove("splitting");
            this.saveSession();
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", stop);
            window.removeEventListener("pointercancel", stop);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", stop);
        window.addEventListener("pointercancel", stop);
    }

    step(direction) {
        if (this.list.length < 2) return;
        this.activate(this.list[(this.list.indexOf(this.active) + direction + this.list.length) % this.list.length]);
    }

    move(tab, offset) {
        const from = this.list.indexOf(tab);
        const to = Math.min(this.list.length - 1, Math.max(0, from + offset));
        if (to === from || this.list[to].pinned !== tab.pinned) return;
        this.list.splice(to, 0, this.list.splice(from, 1)[0]);
        this.strip.insertBefore(tab.el, this.strip.children[to + (to > from ? 1 : 0)] ?? null);
        this.saveSession();
    }

    togglePin(tab) {
        tab.pinned = !tab.pinned;
        const pinnedCount = this.list.filter((other) => other.pinned && other !== tab).length;
        this.list.splice(this.list.indexOf(tab), 1);
        this.list.splice(pinnedCount, 0, tab);
        this.strip.insertBefore(tab.el, this.strip.children[pinnedCount] ?? null);
        this.changed(tab);
    }

    /** The tab whose frame contains `win`, so a page can navigate the tab it lives in. */
    owning(win) { return this.list.find((tab) => { try { return tab.iframe.contentWindow === win; } catch { return false; } }); }

    // ---------- strip rendering ----------

    buildTabElement(tab) {
        const el = document.createElement("div");
        el.className = "tab";
        el.setAttribute("role", "tab");
        el.tabIndex = 0;
        el.innerHTML = `<span class="tab-logo"></span><img class="tab-icon" alt="" hidden><span class="tab-spinner"></span><span class="tab-title"></span><button class="tab-close" aria-label="close tab" tabindex="-1">${icon("close")}</button>`;

        const image = el.querySelector(".tab-icon");
        image.addEventListener("error", () => {
            if (image.getAttribute("src") === GLOBE) return;
            const origin = originOf(tab.entry?.url ?? "");
            if (tab.recoveredOrigin === origin) return void (image.src = GLOBE);
            tab.recoveredOrigin = origin; // try the page's own icon through the proxy once, then settle on the globe
            tab.recoverIcon().then((found) => { if (!found) image.src = GLOBE; });
        });
        el.addEventListener("pointerdown", (event) => this.pointerDown(tab, event));
        el.addEventListener("keydown", (event) => {
            if (event.key === "Enter" || event.key === " ") { event.preventDefault(); this.activate(tab); }
        });
        el.addEventListener("auxclick", (event) => { if (event.button === 1) { event.preventDefault(); this.close(tab); } });
        el.addEventListener("contextmenu", (event) => { event.preventDefault(); this.contextMenu(tab, event); });
        el.querySelector(".tab-close").addEventListener("click", (event) => { event.stopPropagation(); this.close(tab); });
        return el;
    }

    /** Called by a tab whenever its title, icon, address or loading state changes. */
    changed(tab) {
        if (tab.el) {
            tab.el.classList.toggle("loading", tab.loading);
            tab.el.classList.toggle("pinned", tab.pinned);
            tab.el.classList.toggle("internal", tab.isRoute);
            tab.el.querySelector(".tab-title").textContent = tab.title;
            tab.el.title = tab.title;
            const image = tab.el.querySelector(".tab-icon");
            image.hidden = tab.isRoute || !tab.icon;
            if (tab.icon && !tab.isRoute && image.getAttribute("src") !== tab.icon) image.src = tab.icon;
            else if (!tab.icon || tab.isRoute) image.removeAttribute("src");
        }
        this.emit("change", tab);
        this.saveSession();
    }

    // ---------- drag to reorder ----------

    pointerDown(tab, event) {
        if (event.button !== 0 || event.target.closest(".tab-close")) return;
        const el = tab.el;
        this.activate(tab);
        const startX = event.clientX;
        let origin = startX;
        let dragging = false;

        const onMove = (move) => {
            if (!dragging) {
                if (Math.abs(move.clientX - startX) < DRAG_THRESHOLD) return;
                dragging = true;
                el.classList.add("dragging");
                el.setPointerCapture(event.pointerId);
            }
            el.style.transform = `translateX(${move.clientX - origin}px)`;

            const box = el.getBoundingClientRect();
            const center = box.left + box.width / 2;
            const index = this.list.indexOf(tab);
            const next = this.list[index + 1];
            const previous = this.list[index - 1];

            if (next && next.pinned === tab.pinned) {
                const nextBox = next.el.getBoundingClientRect();
                if (center > nextBox.left + nextBox.width / 2) { this.swapForDrag(tab, 1); origin += nextBox.width; }
            }
            if (previous && previous.pinned === tab.pinned) {
                const previousBox = previous.el.getBoundingClientRect();
                if (center < previousBox.left + previousBox.width / 2) { this.swapForDrag(tab, -1); origin -= previousBox.width; }
            }
            el.style.transform = `translateX(${move.clientX - origin}px)`;
        };

        const onUp = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onUp);
            if (!dragging) return;
            el.classList.remove("dragging");
            el.style.transform = "";
            this.saveSession();
        };

        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onUp);
    }

    swapForDrag(tab, direction) {
        const from = this.list.indexOf(tab);
        this.list.splice(from + direction, 0, this.list.splice(from, 1)[0]);
        this.strip.insertBefore(tab.el, this.strip.children[from + direction + (direction > 0 ? 1 : 0)] ?? null);
    }

    // ---------- session ----------

    saveSession() {
        if (this.restoring) return;
        // with history off, nothing about where you've been is written down, open tabs included
        if (!settings.get("saveHistory")) return remove(SESSION_KEY);
        if (!settings.get("restoreTabs")) return;
        const saved = this.list.map((tab) => ({ tab, snapshot: tab.snapshot() })).filter((item) => item.snapshot);
        const at = (tab) => saved.findIndex((item) => item.tab === tab);
        const split = this.group?.map(at);
        write(SESSION_KEY, {
            tabs: saved.map((item) => item.snapshot),
            active: at(this.active),
            split: split?.length === 2 && split.every((index) => index >= 0) ? { tabs: split, ratio: this.ratio } : undefined,
        });
    }

    restoreSession() {
        const saved = read(SESSION_KEY, null);
        if (!settings.get("saveHistory") || !settings.get("restoreTabs") || !saved?.tabs?.length) return false;
        this.restoring = true;
        const restored = saved.tabs.map((item) => this.create(item.url, { ...item, activate: false, after: null }));
        this.restoring = false;
        const [left, right] = (saved.split?.tabs ?? []).map((index) => restored[index]);
        if (left && right) { this.group = [left, right]; this.ratio = Math.min(0.8, Math.max(0.2, Number(saved.split.ratio) || 0.5)); }
        this.activate(restored[saved.active] ?? restored[0]);
        return true;
    }
}
