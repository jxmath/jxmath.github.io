// Lyra's loading indicator: the oneko cat sits idle, and grooms while something loads.
export function createCat() {
    const element = document.createElement("div");
    element.className = "cat-status";
    element.innerHTML = '<span class="cat" aria-hidden="true"></span><span class="cat-text" role="status"></span>';
    const text = element.querySelector(".cat-text");

    return {
        element,
        /** state: "idle" | "loading" | "error" */
        set(state, message = "") {
            element.classList.toggle("loading", state === "loading");
            element.classList.toggle("error", state === "error");
            text.textContent = message;
        },
    };
}
