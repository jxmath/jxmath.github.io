// Small shared UI helpers: toasts and dialogs.
export function toast(message, ms = 2600) {
    document.querySelector(".toast")?.remove();
    const element = Object.assign(document.createElement("div"), { className: "toast", textContent: message });
    element.setAttribute("role", "status");
    document.body.append(element);
    setTimeout(() => element.remove(), ms);
}

/**
 * Shows `dialog` (a .modal element) over a dimmed backdrop and returns a function that closes it.
 * Escape and clicking outside close it too. The page behind can't scroll while it's open.
 */
export function openModal(dialog) {
    const backdrop = Object.assign(document.createElement("div"), { className: "modal-backdrop" });
    backdrop.append(dialog);

    // locking the body (not the root) stops the page scrolling without resetting its position
    document.body.style.overflow = "hidden";
    const close = () => {
        backdrop.remove();
        document.body.style.overflow = "";
        document.removeEventListener("keydown", onKey, true);
    };
    const onKey = (event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close();
    };
    document.addEventListener("keydown", onKey, true);
    backdrop.addEventListener("mousedown", (event) => { if (event.target === backdrop) close(); });

    document.body.append(backdrop);
    return close;
}

function dialogElement(tag, title) {
    const dialog = Object.assign(document.createElement(tag), { className: "modal" });
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.append(Object.assign(document.createElement("h2"), { textContent: title }));
    return dialog;
}

function button(text, className, onClick) {
    const element = Object.assign(document.createElement("button"), { type: "button", className: `btn ${className}`.trim(), textContent: text });
    element.addEventListener("click", onClick);
    return element;
}

/**
 * Opens a dialog with labelled text fields. `fields` is [{ name, label, value, placeholder }].
 * `onSave(values)` returns an error string to keep the dialog open, or nothing to close it.
 */
export function formDialog({ title, fields, save = "save", onSave }) {
    const form = dialogElement("form", title);
    for (const field of fields) {
        const input = Object.assign(document.createElement("input"), {
            className: "input", id: `f-${field.name}`, name: field.name, value: field.value ?? "", placeholder: field.placeholder ?? "", autocomplete: "off", spellcheck: false,
        });
        form.append(Object.assign(document.createElement("label"), { htmlFor: input.id, textContent: field.label }), input);
    }
    const error = Object.assign(document.createElement("p"), { className: "form-error", hidden: true });
    error.setAttribute("role", "alert");
    const actions = Object.assign(document.createElement("div"), { className: "modal-actions" });
    let close;
    actions.append(button("cancel", "", () => close()), Object.assign(document.createElement("button"), { className: "btn primary", textContent: save }));
    form.append(error, actions);

    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const values = Object.fromEntries(fields.map((field) => [field.name, form.elements[field.name].value.trim()]));
        const message = onSave(values);
        if (!message) return close();
        error.textContent = message;
        error.hidden = false;
    });

    close = openModal(form);
    form.elements[fields[0].name].focus({ preventScroll: true });
}

/** Asks for confirmation in-page (native confirm() is blocked inside some frames). */
export function confirmDialog({ title, message, confirm = "confirm", danger = false, onConfirm }) {
    const dialog = dialogElement("div", title);
    dialog.append(Object.assign(document.createElement("p"), { className: "modal-message", textContent: message }));
    const actions = Object.assign(document.createElement("div"), { className: "modal-actions" });
    const close = openModal(dialog);
    actions.append(
        button("cancel", "", close),
        button(confirm, danger ? "primary danger-fill" : "primary", () => { close(); onConfirm(); }),
    );
    dialog.append(actions);
    actions.lastChild.focus({ preventScroll: true });
}
