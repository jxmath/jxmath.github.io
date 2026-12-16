import { handlePanicKey } from "./cloak.js";

const isMac = /mac/i.test(navigator.platform);

/** Returns a keydown handler for the shell and every page frame. Browsers reserve a few combos (Ctrl+T, Ctrl+W); the rest work everywhere. */
export function createKeyHandler(tabs, actions) {
    // an internal page reports each key twice (its own forwarder and the one the shell attaches), and a toggle must only run once
    const seen = new WeakSet();
    return function onKey(event) {
        if (seen.has(event)) return;
        seen.add(event);
        if (handlePanicKey(event)) return;
        const mod = isMac ? event.metaKey : event.ctrlKey;
        const key = event.key.toLowerCase();
        const run = (action) => { event.preventDefault(); action(); };

        if (event.key === "F11") return run(actions.fullscreen);
        if (event.key === "F12") return run(actions.devtools);
        if (event.key === "F5") return run(actions.reload);
        if (event.altKey && event.key === "ArrowLeft") return run(actions.back);
        if (event.altKey && event.key === "ArrowRight") return run(actions.forward);
        if (!mod) return;

        if (event.shiftKey && key === "t") return run(actions.reopenTab);
        if (event.shiftKey && event.key === "PageUp") return run(() => tabs.move(tabs.active, -1));
        if (event.shiftKey && event.key === "PageDown") return run(() => tabs.move(tabs.active, 1));
        if (event.key === "Tab") return run(() => tabs.step(event.shiftKey ? -1 : 1));
        if (event.key === "PageUp") return run(() => tabs.step(-1));
        if (event.key === "PageDown") return run(() => tabs.step(1));
        if (/^[1-9]$/.test(event.key)) {
            return run(() => tabs.activate(event.key === "9" ? tabs.list.at(-1) : tabs.list[Number(event.key) - 1] ?? tabs.active));
        }

        const simple = {
            t: actions.newTab, w: actions.closeTab, l: actions.focusAddress, r: actions.reload,
            h: () => actions.openRoute("history"), p: actions.print, k: actions.palette, "\\": actions.toggleSplit,
            "=": () => actions.zoom(0.1), "+": () => actions.zoom(0.1), "-": () => actions.zoom(-0.1), 0: () => actions.zoom(0),
        };
        if (simple[key]) run(simple[key]);
    };
}
