import { buildPalette, mockup, setTokens } from "../lib/theme.js";
import { openModal } from "../lib/ui.js";

const DEFAULT_COLORS = { bg: "#12141f", accent: "#9b8cff" };

/**
 * Dialog for making or editing a custom theme from a background and an accent colour, with a live preview.
 * `onSave` receives { id, name, bg, accent, tokens }.
 */
export function openThemeEditor({ theme, onSave }) {
    const form = Object.assign(document.createElement("form"), { className: "modal" });
    form.setAttribute("role", "dialog");
    form.setAttribute("aria-modal", "true");
    form.innerHTML = `
        <h2></h2>
        <div class="theme-preview"></div>
        <label for="theme-name">name</label>
        <input class="input" id="theme-name" maxlength="24" placeholder="my theme" autocomplete="off" spellcheck="false">
        <div class="color-row">
            <label>background<input type="color" name="bg"></label>
            <label>accent<input type="color" name="accent"></label>
        </div>
        <div class="modal-actions">
            <button type="button" class="btn" data-cancel>cancel</button>
            <button class="btn primary">save</button>
        </div>`;
    form.querySelector("h2").textContent = theme ? "edit theme" : "create theme";

    const name = form.querySelector("#theme-name");
    const preview = form.querySelector(".theme-preview");
    preview.append(mockup());
    const colors = { bg: form.elements.bg, accent: form.elements.accent };
    name.value = theme?.name ?? "";
    colors.bg.value = theme?.bg ?? DEFAULT_COLORS.bg;
    colors.accent.value = theme?.accent ?? DEFAULT_COLORS.accent;

    // until a colour is changed, a theme keeps its own hand-picked shades
    const palette = () => (theme?.tokens && colors.bg.value === theme.bg && colors.accent.value === theme.accent
        ? theme.tokens
        : buildPalette({ bg: colors.bg.value, accent: colors.accent.value }));
    const paint = () => setTokens(preview, palette());
    colors.bg.addEventListener("input", paint);
    colors.accent.addEventListener("input", paint);
    paint();

    const close = openModal(form);
    form.querySelector("[data-cancel]").addEventListener("click", close);
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        onSave({
            id: theme?.id ?? crypto.randomUUID().slice(0, 8),
            name: name.value.trim() || "my theme",
            bg: colors.bg.value,
            accent: colors.accent.value,
            tokens: palette(),
        });
        close();
    });
    name.focus({ preventScroll: true });
}
