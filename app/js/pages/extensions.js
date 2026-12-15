import { bootPage } from "./boot.js";
import { BUILT_IN, extensions } from "../lib/extensions.js";
import { confirmDialog, openModal } from "../lib/ui.js";

bootPage({ stars: false });

const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
};
const button = (text, run, kind = "") => {
    const node = el("button", { className: `btn ${kind}`.trim(), textContent: text, type: "button" });
    node.addEventListener("click", run);
    return node;
};

function toggle(item) {
    const node = el("button", { className: "switch", role: "switch", ariaLabel: item.name });
    node.setAttribute("aria-checked", extensions.list().on.includes(item.id));
    node.addEventListener("click", () => extensions.toggle(item.id));
    return node;
}

const row = (item, about, ...controls) =>
    el("div", { className: "row" }, el("div", {}, el("h3", { textContent: item.name }), el("p", { textContent: about })), el("div", { className: "actions" }, ...controls));

function edit(item = { id: crypto.randomUUID(), name: "", match: "*", js: "", css: "" }) {
    const form = el("form", { className: "modal script" });
    const fields = {
        name: el("input", { className: "input", value: item.name, placeholder: "my script", required: true }),
        match: el("input", { className: "input", value: item.match, placeholder: "* or youtube.com" }),
        js: el("textarea", { value: item.js, spellcheck: false, placeholder: "document.body.style.background = 'pink';" }),
        css: el("textarea", { value: item.css, spellcheck: false, placeholder: "body { font-family: monospace; }" }),
    };
    const labels = { name: "name", match: "runs on", js: "javascript", css: "css" };
    let close;
    form.append(el("h2", { textContent: "your script" }));
    for (const [key, field] of Object.entries(fields)) form.append(el("label", {}, labels[key], field));
    form.append(
        el("p", { className: "hint", textContent: "A script can read anything on the pages it runs on. Only paste code you trust." }),
        el("div", { className: "modal-actions" }, button("cancel", () => close()), el("button", { className: "btn primary", textContent: "save" })),
    );
    form.addEventListener("submit", (event) => {
        event.preventDefault();
        const isNew = !extensions.list().custom.some((other) => other.id === item.id);
        extensions.save({ id: item.id, name: fields.name.value.trim() || "untitled", match: fields.match.value.trim() || "*", js: fields.js.value, css: fields.css.value });
        if (isNew) extensions.toggle(item.id);
        close();
    });
    close = openModal(form);
    fields.name.focus();
}

function render() {
    document.getElementById("built-in").replaceChildren(...BUILT_IN.map((item) => row(item, item.about, toggle(item))));
    const { custom } = extensions.list();
    document.getElementById("custom").replaceChildren(...(custom.length ? custom.map((item) => row(item, `runs on ${item.match === "*" ? "every site" : item.match}`,
        button("edit", () => edit(item)),
        button("delete", () => confirmDialog({ title: `delete "${item.name}"?`, message: "this can't be undone.", confirm: "delete", danger: true, onConfirm: () => extensions.remove(item.id) }), "danger"),
        toggle(item))) : [el("p", { className: "hint", textContent: "nothing here yet" })]));
}

document.getElementById("new").addEventListener("click", () => edit());
extensions.watch(render);
render();
