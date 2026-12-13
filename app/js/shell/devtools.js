// Chrome-style devtools as a docked side panel. Eruda (the same panel Arsenic uses) is loaded into the page being
// inspected, so Console, Elements, Network, Resources and Sources all see that page directly.
import { read, write } from "../lib/store.js";
import { toast } from "../lib/ui.js";

const ERUDA = "https://cdn.jsdelivr.net/npm/eruda@3.4.3";
const WIDTH_KEY = "devtoolsWidth";
const DEFAULT_WIDTH = 440;
const MIN_WIDTH = 300;
const MAX_SHARE = 0.8; // of the window
const BAR_HEIGHT = 30;
const LOAD_TIMEOUT_MS = 15_000;

const DOCK_CSS = `
.eruda-entry-btn { display: none !important; }
.eruda-dev-tools {
    left: auto !important; right: 0 !important; bottom: 0 !important;
    top: ${BAR_HEIGHT}px !important; height: calc(100% - ${BAR_HEIGHT}px) !important;
    width: var(--jx-width) !important;
}
.jx-bar {
    position: fixed; top: 0; right: 0; z-index: 2147483647; box-sizing: border-box;
    display: flex; align-items: center; justify-content: space-between;
    width: var(--jx-width); height: ${BAR_HEIGHT}px; padding: 0 6px 0 12px;
    background: #242424; border-left: 1px solid rgba(255, 255, 255, 0.12); border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    color: #ddd; font: 500 12px system-ui, sans-serif;
}
.jx-close {
    width: 22px; height: 22px; padding: 0; background: none; border: 0; border-radius: 50%;
    color: inherit; font-size: 16px; line-height: 22px; cursor: pointer;
}
.jx-close:hover { background: rgba(255, 255, 255, 0.14); }
.jx-handle {
    position: fixed; top: 0; bottom: 0; right: calc(var(--jx-width) - 3px); z-index: 2147483647;
    width: 7px; cursor: ew-resize; touch-action: none;
}
.jx-handle:hover, .jx-handle.dragging { background: rgba(120, 140, 255, 0.5); }
`;

const clampWidth = (win, width) => Math.round(Math.min(Math.max(width, MIN_WIDTH), win.innerWidth * MAX_SHARE));

function loadEruda(win) {
    if (win.eruda) return Promise.resolve(win.eruda);
    return new Promise((resolve, reject) => {
        const script = win.document.createElement("script");
        const timer = setTimeout(() => reject(new Error("timed out")), LOAD_TIMEOUT_MS);
        script.src = ERUDA;
        script.onload = () => { clearTimeout(timer); resolve(win.eruda); };
        script.onerror = () => { clearTimeout(timer); reject(new Error("failed to load")); };
        win.document.head.append(script);
    });
}

/** Sets the panel width and shifts the page over so nothing sits underneath it. */
function setWidth(win, host, width) {
    host.style.setProperty("--jx-width", `${width}px`);
    win.document.documentElement.style.marginRight = `${width}px`;
}

/** Adds the title bar (with close button) and the drag handle that resizes the panel. */
function addChrome(win, host, onClose) {
    const root = host.shadowRoot;
    const doc = win.document;
    root.append(Object.assign(doc.createElement("style"), { textContent: DOCK_CSS }));

    const bar = Object.assign(doc.createElement("div"), { className: "jx-bar" });
    const close = Object.assign(doc.createElement("button"), { className: "jx-close", textContent: "×", title: "close devtools" });
    close.setAttribute("aria-label", "close devtools");
    close.addEventListener("click", onClose);
    bar.append(Object.assign(doc.createElement("span"), { textContent: "devtools" }), close);

    const handle = Object.assign(doc.createElement("div"), { className: "jx-handle" });
    handle.addEventListener("pointerdown", (event) => {
        handle.setPointerCapture(event.pointerId);
        handle.classList.add("dragging");
        doc.documentElement.style.userSelect = "none";
    });
    handle.addEventListener("pointermove", (event) => {
        if (handle.hasPointerCapture(event.pointerId)) setWidth(win, host, clampWidth(win, win.innerWidth - event.clientX));
    });
    handle.addEventListener("pointerup", (event) => {
        handle.releasePointerCapture(event.pointerId);
        handle.classList.remove("dragging");
        doc.documentElement.style.userSelect = "";
        write(WIDTH_KEY, clampWidth(win, win.innerWidth - event.clientX));
    });
    root.append(bar, handle);
}

async function show(tab, onClose) {
    const win = tab.window();
    if (!win) return toast("this page can't be inspected yet");
    try {
        const eruda = await loadEruda(win);
        if (!tab.devtools) return;
        if (!win.document.getElementById("eruda")) {
            eruda.init({ useShadowDom: true, defaults: { displaySize: 100, transparency: 1, theme: "Dark" } });
            addChrome(win, win.document.getElementById("eruda"), onClose);
        }
        eruda.show();
        setWidth(win, win.document.getElementById("eruda"), clampWidth(win, read(WIDTH_KEY, DEFAULT_WIDTH)));
    } catch {
        tab.devtools = false;
        toast("couldn't load devtools");
    }
}

function hide(tab) {
    const win = tab.window();
    if (!win) return;
    try { win.eruda?.destroy(); } catch { /* already gone */ }
    win.document.documentElement.style.marginRight = "";
}

export function createDevtools(tabs) {
    const api = {
        toggle(tab) {
            if (!tab) return;
            tab.devtools = !tab.devtools;
            if (tab.devtools) show(tab, () => api.toggle(tab));
            else hide(tab);
        },
    };
    // devtools stay open as the tab navigates, like in Chrome
    tabs.on("load", (tab) => { if (tab.devtools) show(tab, () => api.toggle(tab)); });
    return api;
}
