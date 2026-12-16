import { Tab } from "./tab.js";
import { icon } from "../lib/icons.js";
import { read, write, remove } from "../lib/store.js";
import { originOf, routeUrl } from "../lib/url.js";
import { settings } from "../lib/settings.js";
import { asset } from "../lib/icons.js";

const MAX_CLOSED = 15;
const DRAG_THRESHOLD = 5;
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
        this.contextMenu = onContextMenu;
        this.keydown = onKey;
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
        if (tab.pending && !this.restoring) tab.load();
        for (const other of this.list) {
            const on = other === tab;
            other.el.classList.toggle("active", on);
            other.el.setAttribute("aria-selected", on);
            other.pane.classList.toggle("active", on);
        }
        tab.el.scrollIntoView({ inline: "nearest", block: "nearest" });
        this.emit("activate", tab);
        this.changed(tab);
        setTimeout(() => tab.focusPage(), 0); // after the click that picked the tab has finished moving focus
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
        write(SESSION_KEY, { tabs: this.list.map((tab) => tab.snapshot()).filter(Boolean), active: this.list.indexOf(this.active) });
    }

    restoreSession() {
        const saved = read(SESSION_KEY, null);
        if (!settings.get("saveHistory") || !settings.get("restoreTabs") || !saved?.tabs?.length) return false;
        this.restoring = true;
        const restored = saved.tabs.map((item) => this.create(item.url, { ...item, activate: false, after: null }));
        this.restoring = false;
        this.activate(restored[saved.active] ?? restored[0]);
        return true;
    }
}
