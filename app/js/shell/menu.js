import { icon } from "../lib/icons.js";

let current = null;

function closeMenu() {
    if (!current) return;
    current.element.remove();
    document.removeEventListener("pointerdown", current.outside, true);
    document.removeEventListener("keydown", current.keys, true);
    window.removeEventListener("blur", closeMenu);
    current = null;
}

/**
 * Pops a menu at `point` ({ x, y }) or under `anchor` (an element). Items are
 * { label, icon, shortcut, run, disabled }, a "-" separator, or { node } for a custom row.
 */
export function showMenu(items, { point, anchor, align = "left", closable = false }) {
    closeMenu();
    const element = document.createElement("div");
    element.className = "menu";
    element.setAttribute("role", "menu");

    if (closable) {
        const head = document.createElement("div");
        head.className = "menu-head";
        const close = document.createElement("button");
        close.className = "menu-x";
        close.setAttribute("aria-label", "close menu");
        close.innerHTML = icon("close");
        close.addEventListener("click", closeMenu);
        head.append(close);
        element.append(head);
    }

    for (const item of items) {
        if (item === "-") { element.append(document.createElement("hr")); continue; }
        if (item.node) { element.append(item.node); continue; }
        const button = document.createElement("button");
        button.setAttribute("role", "menuitem");
        button.disabled = Boolean(item.disabled);
        button.innerHTML = `${item.icon ? icon(item.icon) : '<span class="icon"></span>'}<span></span>${item.shortcut ? "<kbd></kbd>" : ""}`;
        button.children[1].textContent = item.label;
        if (item.shortcut) button.querySelector("kbd").textContent = item.shortcut;
        button.addEventListener("click", () => { closeMenu(); item.run(); });
        element.append(button);
    }

    document.body.append(element);
    let x = point?.x ?? 0;
    let y = point?.y ?? 0;
    const width = element.offsetWidth;
    if (anchor) {
        const rect = anchor.getBoundingClientRect();
        x = align === "right" ? rect.right - width : rect.left;
        y = rect.bottom + 6;
        // opens right under its button and runs down to the bottom of the page, scrolling if there's more than fits
        element.style.maxHeight = `${Math.max(120, innerHeight - y - 8)}px`;
    }
    const height = element.offsetHeight; // layout size, unaffected by the opening animation
    element.style.left = `${Math.max(8, Math.min(x, innerWidth - width - 8))}px`;
    element.style.top = `${Math.max(8, Math.min(y, innerHeight - height - 8))}px`;

    const buttons = () => [...element.querySelectorAll("button:not(:disabled)")];
    const keys = (event) => {
        if (event.key === "Escape") { event.preventDefault(); closeMenu(); }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const all = buttons();
            const next = all.indexOf(document.activeElement) + (event.key === "ArrowDown" ? 1 : -1);
            all[(next + all.length) % all.length]?.focus();
        }
    };
    const outside = (event) => { if (!element.contains(event.target)) closeMenu(); };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", keys, true);
    window.addEventListener("blur", closeMenu);
    current = { element, outside, keys };
    element.querySelector('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
}
