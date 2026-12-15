import { bootPage, go } from "./boot.js";
import { createCat } from "../lib/cat.js";

bootPage({ stars: false });

const SERVER = "1562304871661576252";
const CHANNEL = "1563766828403134524";
const GIVE_UP_MS = 12_000;
const INVITE = "https://discord.gg/7C8ykGV3YT";
const SCRIPT = "https://cdn.jsdelivr.net/npm/@widgetbot/html-embed";

const box = document.getElementById("embed");

function overlay(state, message) {
    const cat = createCat();
    cat.set(state, message);
    const element = Object.assign(document.createElement("div"), { className: "overlay" });
    element.append(cat.element);
    if (state === "error") {
        const retry = Object.assign(document.createElement("button"), { className: "btn primary", textContent: "retry" });
        retry.addEventListener("click", () => {
            // the widget's script may be what failed, so fetch it again as well
            if (!customElements.get("widgetbot")) document.head.append(Object.assign(document.createElement("script"), { src: SCRIPT }));
            mount();
        });
        const open = Object.assign(document.createElement("button"), { className: "btn", textContent: "open discord" });
        open.addEventListener("click", () => go(INVITE, { newTab: true }));
        element.append(retry, open);
    }
    return element;
}

function mount() {
    box.replaceChildren();
    const embed = document.createElement("widgetbot");
    for (const [name, value] of [["server", SERVER], ["channel", CHANNEL], ["width", "100%"], ["height", "100%"]]) embed.setAttribute(name, value);
    const loading = overlay("loading", "loading chat...");
    box.append(embed, loading);

    // the embed builds its iframe asynchronously; lift the cover once that iframe has loaded
    const started = Date.now();
    const watcher = setInterval(() => {
        const frame = embed.shadowRoot?.querySelector("iframe") ?? embed.querySelector("iframe");
        if (frame) {
            loading.querySelector(".cat-text")?.replaceChildren("almost there...");
            clearInterval(watcher);
            frame.addEventListener("load", () => loading.remove(), { once: true });
            setTimeout(() => loading.remove(), 4000);
        } else if (Date.now() - started > GIVE_UP_MS) {
            clearInterval(watcher);
            loading.replaceWith(overlay("error", "chat couldn't load."));
        }
    }, 250);
}

mount();
