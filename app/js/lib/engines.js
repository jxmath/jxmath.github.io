// The search engine picker: the engine's logo as a button, and a small list of the others under it.
// Used on the home page (just the logo) and in settings (logo and name).
import { SEARCH_ENGINES, settings } from "./settings.js";
import { icon } from "./icons.js";

const HOSTS = {
    duckduckgo: "duckduckgo.com",
    google: "google.com",
    bing: "bing.com",
    brave: "search.brave.com",
    ecosia: "ecosia.org",
};

/** The engine's own icon, or its first letter when the icon service can't be reached. */
export function engineLogo(id) {
    const wrap = Object.assign(document.createElement("span"), { className: "engine-logo" });
    const letter = () => { wrap.replaceChildren(Object.assign(document.createElement("b"), { textContent: SEARCH_ENGINES[id].name[0] })); };
    const image = Object.assign(new Image(), { alt: "", draggable: false, src: `https://www.google.com/s2/favicons?domain=${HOSTS[id]}&sz=64` });
    image.addEventListener("error", letter);
    image.addEventListener("load", () => { if (image.naturalWidth < 2) letter(); });
    wrap.append(image);
    return wrap;
}

/** `named` puts the engine's name beside its logo (the settings version). */
export function createEnginePicker({ named = false } = {}) {
    const root = Object.assign(document.createElement("div"), { className: `engine-picker${named ? " named" : ""}` });
    const button = Object.assign(document.createElement("button"), { type: "button", className: "engine-button" });
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    const menu = Object.assign(document.createElement("div"), { className: "engine-menu", hidden: true });
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", "search engine");
    root.append(button, menu);

    const choose = (id) => { settings.set("searchEngine", id); close(); button.focus(); };
    function paint() {
        const current = settings.get("searchEngine");
        const label = SEARCH_ENGINES[current].name;
        button.setAttribute("aria-label", `search engine: ${label}`);
        button.title = label;
        button.replaceChildren(engineLogo(current));
        if (named) button.append(Object.assign(document.createElement("span"), { className: "engine-name", textContent: label }), Object.assign(document.createElement("span"), { innerHTML: icon("down"), className: "engine-caret" }));
        menu.replaceChildren(...Object.entries(SEARCH_ENGINES).map(([id, { name }]) => {
            const option = Object.assign(document.createElement("button"), { type: "button", className: "engine-option" });
            option.setAttribute("role", "option");
            option.setAttribute("aria-selected", String(id === current));
            option.dataset.engine = id;
            option.append(engineLogo(id), Object.assign(document.createElement("span"), { textContent: name }));
            option.addEventListener("click", () => choose(id));
            return option;
        }));
    }

    const outside = (event) => { if (!root.contains(event.target)) close(); };
    function open() {
        menu.hidden = false;
        button.setAttribute("aria-expanded", "true");
        document.addEventListener("pointerdown", outside, true);
        menu.querySelector('[aria-selected="true"]')?.focus();
    }
    function close() {
        menu.hidden = true;
        button.setAttribute("aria-expanded", "false");
        document.removeEventListener("pointerdown", outside, true);
    }
    button.addEventListener("click", (event) => { event.preventDefault(); menu.hidden ? open() : close(); });
    root.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !menu.hidden) { event.stopPropagation(); close(); button.focus(); }
        if (event.key === "ArrowDown" && menu.hidden && event.target === button) { event.preventDefault(); open(); }
        if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !menu.hidden) {
            event.preventDefault();
            const all = [...menu.querySelectorAll("button")];
            const next = all.indexOf(document.activeElement) + (event.key === "ArrowDown" ? 1 : -1);
            all[(next + all.length) % all.length].focus();
        }
    });
    settings.watch(paint);
    paint();
    return root;
}
