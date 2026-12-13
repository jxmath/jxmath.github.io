// Everything that disguises or protects the outer browser tab: the tab cloak, about:blank launch,
// auto-launch, the panic key, and the leave-page confirmation.
import { settings } from "../lib/settings.js";
import { watch } from "../lib/store.js";
import { activeCloakType, cloakFor, cloakIconSrc } from "../lib/cloaks.js";
import { toast } from "../lib/ui.js";

const normalizeUrl = (value) => {
    const text = (value ?? "").trim();
    if (!text) return settings.get("panicUrl");
    return /^https?:\/\//i.test(text) ? text : `https://${text}`;
};

export const comboOf = (event) => [
    event.ctrlKey && "Ctrl", event.altKey && "Alt", event.metaKey && "Meta", event.shiftKey && "Shift",
    event.code.replace(/^Key|^Digit/, ""),
].filter(Boolean).join("+");

function applyCloak() {
    const cloak = cloakFor(activeCloakType());
    document.title = cloak.title;
    document.querySelectorAll("link[rel*='icon']").forEach((link) => link.remove());
    if (cloak.icon) document.head.append(Object.assign(document.createElement("link"), { rel: "icon", href: cloakIconSrc(cloak.icon) }));
}

/** Opens the whole browser inside an about:blank tab, titled and iconed like the current cloak. */
export function launchBlank() {
    const win = window.open("about:blank", "_blank");
    if (!win) { toast("popups are blocked. allow popups for this site and try again."); return null; }
    const cloak = cloakFor(activeCloakType());
    const doc = win.document;
    doc.title = cloak.title;
    if (cloak.icon) doc.head.append(Object.assign(doc.createElement("link"), { rel: "icon", href: cloakIconSrc(cloak.icon) }));
    doc.body.style.cssText = `margin:0;overflow:hidden;background:${getComputedStyle(document.body).backgroundColor}`;
    const view = doc.createElement("iframe");
    view.src = new URL("index.html", location.href).href;
    view.allow = "fullscreen; autoplay; gamepad; clipboard-read; clipboard-write";
    view.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
    doc.body.append(view);
    return win;
}

export function panic() {
    const target = normalizeUrl(settings.get("panicUrl"));
    try { window.top.location.replace(target); } catch { location.replace(target); }
}

/** True when the key press matches the panic shortcut (and was handled). */
export function handlePanicKey(event) {
    const key = settings.get("panicKey");
    if (!key || event.repeat || /^(Control|Alt|Shift|Meta)$/.test(event.key) || event.target?.classList?.contains("key-input")) return false;
    if (comboOf(event) !== key) return false;
    event.preventDefault();
    panic();
    return true;
}

function guardAgainstClose() {
    let interacted = false;
    for (const name of ["click", "keydown", "touchstart"]) document.addEventListener(name, () => { interacted = true; }, { once: true });
    window.addEventListener("beforeunload", (event) => {
        if (!settings.get("antiClose") || !interacted) return;
        event.preventDefault();
        event.returnValue = "";
    });
}

// On the first click, opens the cloak in a new tab and sends this one to the panic page.
function autoLaunch() {
    if (!settings.get("autoBlank") || window.top !== window || !/^https?:$/.test(location.protocol)) return;
    if (sessionStorage.getItem("blankLaunched")) return;
    const go = () => {
        ["click", "keydown"].forEach((name) => document.removeEventListener(name, go, true));
        if (!launchBlank()) return;
        try { sessionStorage.setItem("blankLaunched", "1"); } catch { /* ignore */ }
        location.replace(normalizeUrl(settings.get("panicUrl")));
    };
    ["click", "keydown"].forEach((name) => document.addEventListener(name, go, true));
}

export function startCloak() {
    applyCloak();
    watch("tabCloak", applyCloak);
    watch("customCloak", applyCloak);
    guardAgainstClose();
    autoLaunch();
    settings.watch((current) => { if (current.autoBlank) autoLaunch(); });
}

