// A dropdown that opens under its button (the browser's own select list covers the field it belongs to).
// `name` is the accessible label. Call `.set(options, value)` to fill it and `onChange(value)` hears picks.
import { icon } from "./icons.js";

export function createDropdown({ name, onChange }) {
    const root = Object.assign(document.createElement("div"), { className: "dropdown" });
    root.dataset.name = name;
    const button = Object.assign(document.createElement("button"), { type: "button", className: "dropdown-button" });
    button.setAttribute("aria-haspopup", "listbox");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", name);
    const menu = Object.assign(document.createElement("div"), { className: "dropdown-menu", hidden: true });
    menu.setAttribute("role", "listbox");
    menu.setAttribute("aria-label", name);
    root.append(button, menu);

    let current = "";
    const options = () => [...menu.querySelectorAll(".dropdown-option")];

    function set(list, value) {
        current = value;
        const chosen = list.find((item) => item.value === value);
        button.replaceChildren(
            Object.assign(document.createElement("span"), { className: "dropdown-name", textContent: chosen?.name ?? "" }),
            Object.assign(document.createElement("span"), { className: "dropdown-caret", innerHTML: icon("down") }),
        );
        menu.replaceChildren(...list.map((item) => {
            const option = Object.assign(document.createElement("button"), { type: "button", className: "dropdown-option", textContent: item.name });
            option.setAttribute("role", "option");
            option.setAttribute("aria-selected", String(item.value === value));
            option.dataset.value = item.value;
            option.addEventListener("click", () => { close(); button.focus({ preventScroll: true }); if (item.value !== current) onChange(item.value); });
            return option;
        }));
    }

    const outside = (event) => { if (!root.contains(event.target)) close(); };
    function open() {
        menu.hidden = false;
        button.setAttribute("aria-expanded", "true");
        document.addEventListener("pointerdown", outside, true);
        const selected = menu.querySelector('[aria-selected="true"]');
        selected?.focus({ preventScroll: true });
        selected?.scrollIntoView({ block: "nearest" });
    }
    function close() {
        menu.hidden = true;
        button.setAttribute("aria-expanded", "false");
        document.removeEventListener("pointerdown", outside, true);
    }
    button.addEventListener("click", () => (menu.hidden ? open() : close()));
    root.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !menu.hidden) { event.stopPropagation(); close(); button.focus({ preventScroll: true }); }
        if ((event.key === "ArrowDown" || event.key === "ArrowUp") && menu.hidden && event.target === button) { event.preventDefault(); open(); return; }
        if ((event.key === "ArrowDown" || event.key === "ArrowUp") && !menu.hidden) {
            event.preventDefault();
            const all = options();
            const next = all.indexOf(document.activeElement) + (event.key === "ArrowDown" ? 1 : -1);
            all[(next + all.length) % all.length].focus({ preventScroll: true });
        }
    });
    return Object.assign(root, { set });
}
