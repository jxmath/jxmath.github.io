// One loading indicator for the whole site. Containers must be position: relative.
window.loader = {
    show(container, { plain = false } = {}) {
        if (container.querySelector(":scope > .loader")) return;
        const element = document.createElement("div");
        element.className = plain ? "loader plain" : "loader";
        element.innerHTML = '<div class="spinner"></div>';
        container.append(element);
    },
    hide(container) {
        container.querySelector(":scope > .loader")?.remove();
    },
};
