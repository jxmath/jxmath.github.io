// Add-ons for proxied pages: a few built in, plus your own scripts and styles. They run when a page finishes loading.
import { read, watch, write } from "./store.js";
import { hostOf } from "./url.js";

const KEY = "extensions";

const addStyle = (doc, css) => doc.head?.append(Object.assign(doc.createElement("style"), { textContent: css }));

export const BUILT_IN = [
    {
        id: "dark",
        name: "dark mode",
        about: "Flips bright sites to dark. Images and video keep their real colors.",
        run: (win) => addStyle(win.document, "html{filter:invert(.92) hue-rotate(180deg);background:#fff}img,video,canvas,picture>img,svg image{filter:invert(1) hue-rotate(180deg)}"),
    },
    {
        id: "allow-copy",
        name: "allow copy and right click",
        about: "Undoes sites that block selecting text, copying or the right click menu.",
        run(win) {
            addStyle(win.document, "*{-webkit-user-select:text!important;user-select:text!important}");
            for (const name of ["contextmenu", "copy", "cut", "paste", "selectstart", "dragstart"]) {
                win.addEventListener(name, (event) => event.stopImmediatePropagation(), true);
            }
        },
    },
    {
        id: "unstick",
        name: "remove sticky bars",
        about: "Stops headers and popups from following you down the page.",
        run(win) {
            for (const node of win.document.querySelectorAll("body *")) {
                const { position } = win.getComputedStyle(node);
                if (position === "fixed" || position === "sticky") node.style.setProperty("position", "static", "important");
            }
        },
    },
    {
        id: "video-keys",
        name: "video controls",
        about: "Alt+. speeds a video up, Alt+, slows it down, Alt+P pops it out.",
        run(win) {
            win.addEventListener("keydown", (event) => {
                const video = [...win.document.querySelectorAll("video")].sort((a, b) => b.clientWidth - a.clientWidth)[0];
                if (!video || !event.altKey) return;
                if (event.code === "Period") video.playbackRate = Math.min(4, video.playbackRate + 0.25);
                else if (event.code === "Comma") video.playbackRate = Math.max(0.25, video.playbackRate - 0.25);
                else if (event.code === "KeyP") video.requestPictureInPicture?.().catch(() => {});
                else return;
                event.preventDefault();
            }, true);
        },
    },
    {
        id: "no-images",
        name: "hide images",
        about: "Text only. Handy on slow wifi or when someone is looking over your shoulder.",
        run: (win) => addStyle(win.document, "img,picture,video,svg image{visibility:hidden!important}*{background-image:none!important}"),
    },
    {
        id: "youtube-focus",
        name: "youtube without shorts",
        about: "Hides shorts shelves and comments on YouTube.",
        match: "youtube.com",
        run: (win) => addStyle(win.document, "ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts],ytd-comments{display:none!important}"),
    },
];

const load = () => ({ on: [], custom: [], ...read(KEY, {}) });

/** "*" or blank is every site; otherwise a site name, which also covers its subdomains. */
export function matches(pattern, url) {
    const wanted = (pattern ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^\*\./, "").replace(/\/.*$/, "");
    if (!wanted || wanted === "*") return true;
    const host = hostOf(url);
    return host === wanted || host.endsWith(`.${wanted}`);
}

export const extensions = {
    list: load,
    watch: (callback) => watch(KEY, callback),
    toggle(id) {
        const data = load();
        data.on = data.on.includes(id) ? data.on.filter((other) => other !== id) : [...data.on, id];
        write(KEY, data);
    },
    save(item) {
        const data = load();
        const at = data.custom.findIndex((other) => other.id === item.id);
        if (at < 0) data.custom.push(item);
        else data.custom[at] = item;
        return write(KEY, data);
    },
    remove(id) {
        const data = load();
        write(KEY, { on: data.on.filter((other) => other !== id), custom: data.custom.filter((item) => item.id !== id) });
    },
};

export function applyExtensions(win, url) {
    const { on, custom } = load();
    const active = [...BUILT_IN.filter((item) => on.includes(item.id)), ...custom.filter((item) => on.includes(item.id))];
    for (const item of active) {
        if (!matches(item.match, url)) continue;
        try {
            if (item.run) { item.run(win); continue; }
            if (item.css) addStyle(win.document, item.css);
            if (item.js) win.document.body?.append(Object.assign(win.document.createElement("script"), { textContent: `(() => {\n${item.js}\n})();` }));
        } catch (error) {
            console.warn(`extension "${item.name}" failed on this page: ${error.message}`);
        }
    }
}
