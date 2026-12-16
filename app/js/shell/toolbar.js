import { icon } from "../lib/icons.js";
import { attachSuggestions } from "../lib/suggest.js";
import { showMenu } from "./menu.js";

const use = (element, name) => element.querySelector("use").setAttribute("href", element.querySelector("use").getAttribute("href").replace(/#.*$/, `#${name}`));

export function createToolbar(tabs, actions) {
    const $ = (id) => document.getElementById(id);
    const back = $("back"), forward = $("forward"), reload = $("reload"), address = $("address");
    const security = $("security"), more = $("more"), progress = $("progress");
    actions.focusAddress = () => { address.focus(); address.select(); };

    function refresh() {
        const tab = tabs.active;
        if (!tab?.entry) return;
        back.disabled = !tab.canGoBack;
        forward.disabled = !tab.canGoForward;
        use(reload, tab.loading ? "close" : "reload");
        reload.setAttribute("aria-label", tab.loading ? "stop loading" : "reload");
        if (document.activeElement !== address) address.value = tab.url;

        const insecure = tab.entry.kind === "web" && !tab.entry.url.startsWith("https:");
        use(security, insecure ? "warn" : "lock");
        security.classList.toggle("warn", insecure);

        progress.classList.toggle("run", tab.loading);
    }

    tabs.on("change", (tab) => { if (tab === tabs.active) refresh(); });
    tabs.on("activate", refresh);

    back.addEventListener("click", actions.back);
    forward.addEventListener("click", actions.forward);
    reload.addEventListener("click", actions.reloadOrStop);
    $("home").addEventListener("click", () => actions.goTo("home"));
    $("fullscreen").addEventListener("click", actions.fullscreen);
    // while two tabs share the window there's a button right in the toolbar to end that
    $("unsplit").addEventListener("click", () => tabs.unsplit());
    const showUnsplit = () => { $("unsplit").hidden = !tabs.splitting; };
    tabs.on("activate", showUnsplit);
    tabs.on("change", showUnsplit);
    tabs.on("close", showUnsplit);

    attachSuggestions({
        input: address,
        bar: address.closest(".search-bar"),
        onPick(text) {
            tabs.active.open(text);
            address.blur();
            refresh();
        },
    });

    address.addEventListener("focus", () => address.select());
    address.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && address.value.trim()) {
            tabs.active.open(address.value);
            address.blur();
            refresh();
        } else if (event.key === "Escape") {
            address.value = tabs.active.url;
            address.blur();
        }
    });

    more.addEventListener("click", () => {
        const tab = tabs.active;
        const zoom = document.createElement("div");
        zoom.className = "zoom-row";
        zoom.innerHTML = `${icon("zoom-in")}<span>zoom</span><button class="tool" aria-label="zoom out">${icon("minus")}</button><output>${Math.round(tab.zoom * 100)}%</output><button class="tool" aria-label="zoom in">${icon("plus")}</button>`;
        const [out, plus] = zoom.querySelectorAll("button");
        const label = zoom.querySelector("output");
        const step = (delta) => { actions.zoom(delta); label.textContent = `${Math.round(tab.zoom * 100)}%`; };
        out.addEventListener("click", () => step(-0.1));
        plus.addEventListener("click", () => step(0.1));
        label.addEventListener("click", () => step(0));

        showMenu([
            { label: "home", icon: "home", run: () => actions.goTo("home") },
            { label: "games", icon: "gamepad", run: () => actions.goTo("games") },
            { label: "watch", icon: "m-tv", run: () => actions.goTo("watch") },
            { label: "music", icon: "m-note", run: () => actions.goTo("music") },
            { label: "chat", icon: "chat", run: () => actions.goTo("chat") },
            { label: "extensions", icon: "puzzle", run: () => actions.goTo("extensions") },
            { label: "history", icon: "history", shortcut: "Ctrl+H", run: () => actions.goTo("history") },
            { label: "settings", icon: "gear", run: () => actions.goTo("settings") },
            "-",
            { label: "new tab", icon: "plus", shortcut: "Ctrl+T", run: actions.newTab },
            { label: "new cloaked window", icon: "window", run: actions.openBlank },
            { label: "reopen closed tab", icon: "history", shortcut: "Ctrl+Shift+T", run: actions.reopenTab, disabled: !tabs.closed.length },
            "-",
            { label: "copy link", icon: "copy", run: actions.copyLink },
            { label: "duplicate tab", icon: "copy", run: actions.duplicateTab },
            { label: tabs.splitting ? "close split screen" : "split screen", icon: "split", shortcut: "Ctrl+\\", run: actions.toggleSplit },
            { node: zoom },
            { label: "fullscreen", icon: "fullscreen", shortcut: "F11", run: actions.fullscreen },
            { label: "print", icon: "print", shortcut: "Ctrl+P", run: actions.print },
            "-",
            { label: tab.devtools ? "close devtools" : "devtools", icon: "devtools", shortcut: "F12", run: actions.devtools },
            { label: "open in about:blank", icon: "external", run: actions.openBlank },
            { label: "panic", icon: "close", run: actions.panic },
        ], { anchor: more, align: "right" });
    });

    refresh();
}
