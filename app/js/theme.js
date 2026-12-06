// Runs in <head> before first paint so the saved theme never flashes the default one.
(() => {
    const root = document.documentElement;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("settings")) || {}; } catch { /* storage blocked */ }
    root.dataset.theme = saved.theme || "violet";
    root.dataset.grid = saved.grid === false ? "off" : "on";
    root.dataset.fx = saved.particles === false ? "off" : "on";
})();
