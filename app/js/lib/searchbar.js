import { attachSearchLight } from "./searchlight.js";

/** Gives every `.search-bar` under `root` Lyra's three light layers and wires up the cursor-following light. */
export function enhanceSearchBars(root = document) {
    for (const bar of root.querySelectorAll(".search-bar:not([data-light])")) {
        bar.dataset.light = "";
        bar.prepend(
            Object.assign(document.createElement("div"), { className: "light-border" }),
            Object.assign(document.createElement("div"), { className: "light-inset" }),
            Object.assign(document.createElement("div"), { className: "light" }),
        );
        attachSearchLight(bar);
    }
}
