// Themes: the built-in ones live in tokens.css; custom ones are generated here from a background and an accent colour.
const TOKENS = ["bg", "strip", "chrome", "field", "surface", "surface-2", "surface-3", "line", "text", "soft", "muted", "accent", "on-accent", "danger", "star", "title"];

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));

function hexToHsl(hex) {
    const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, s, l];
}

function hsl(h, s, l) {
    const channel = (n) => {
        const k = (n + h * 12) % 12;
        const value = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        return Math.round(clamp(value) * 255).toString(16).padStart(2, "0");
    };
    return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/** Derives the whole token set from two colours. A light background produces a light theme. */
export function buildPalette({ bg, accent }) {
    const [h, s, l] = hexToHsl(bg);
    const [accentHue, , accentLight] = hexToHsl(accent);
    const light = l > 0.5;
    const sat = clamp(s, 0, 0.45);
    const shade = (step) => hsl(h, sat, clamp(l + (light ? -step : step)));
    return {
        bg,
        strip: hsl(h, sat, clamp(l - (light ? 0.06 : 0.03))),
        chrome: shade(0.045),
        field: shade(0.012),
        surface: shade(0.04),
        "surface-2": shade(0.07),
        "surface-3": shade(0.115),
        line: light ? "rgba(0, 0, 0, 0.1)" : "rgba(255, 255, 255, 0.08)",
        text: hsl(h, 0.3, light ? 0.12 : 0.93),
        soft: hsl(accentHue, 0.5, light ? 0.25 : 0.86),
        muted: hsl(h, 0.16, light ? 0.38 : 0.6),
        accent,
        "on-accent": hsl(accentHue, 0.45, accentLight > 0.55 ? 0.1 : 0.97),
        danger: light ? "#d93a4f" : "#ff7a8a",
        star: light ? hsl(accentHue, 0.5, 0.4) : hsl(accentHue, 0.8, 0.95),
        title: accent,
        scheme: light ? "light" : "dark",
    };
}

/** Writes a token set onto an element as CSS variables (a page root, or a preview box). */
export function setTokens(element, tokens) {
    for (const name of TOKENS) element.style.setProperty(`--${name}`, tokens[name]);
    element.style.colorScheme = tokens.scheme;
}

function clearTokens(element) {
    for (const name of TOKENS) element.style.removeProperty(`--${name}`);
    element.style.colorScheme = "";
}

export const customThemeId = (theme) => (theme.startsWith("custom:") ? theme.slice(7) : null);

/** The token values in effect on an element, so a built-in theme can be opened in the editor. */
export function readTokens(element) {
    const style = getComputedStyle(element);
    return { ...Object.fromEntries(TOKENS.map((name) => [name, style.getPropertyValue(`--${name}`).trim()])), scheme: "dark" };
}

/** A miniature of the browser, painted by whatever tokens apply to it. */
export function mockup() {
    const preview = document.createElement("span");
    preview.className = "preview";
    preview.innerHTML = '<span class="pv-strip"><i></i></span><span class="pv-bar"><i></i></span><span class="pv-title"></span><span class="pv-search"></span><span class="pv-tiles"><i></i><i></i><i></i><i></i></span>';
    return preview;
}

/** Puts the chosen theme (built-in, edited or custom) on a document's root element. */
export function applyTheme(doc, { theme, customThemes, themeEdits = {} }) {
    const root = doc.documentElement;
    clearTokens(root);
    const custom = customThemes.find((candidate) => candidate.id === customThemeId(theme));
    root.dataset.theme = custom ? "custom" : theme;
    const tokens = (custom ?? themeEdits[theme])?.tokens;
    if (tokens) setTokens(root, tokens);
}
