// Runs before first paint so the saved theme never flashes the default one.
(() => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem("settings")) || {}; } catch { /* storage blocked */ }
    const root = document.documentElement;
    const custom = String(saved.theme).startsWith("custom:") && (saved.customThemes || []).find((theme) => theme.id === saved.theme.slice(7));
    const edited = custom || saved.themeEdits?.[saved.theme];
    if (custom) root.dataset.theme = "custom";
    else root.dataset.theme = ["midnight", "nebula", "eclipse", "starlight", "aurora", "sunset", "ocean", "rose", "forest", "crimson", "mono", "amber"].includes(saved.theme) ? saved.theme : "starlight";
    if (edited) {
        for (const [name, value] of Object.entries(edited.tokens)) {
            if (name === "scheme") root.style.colorScheme = value;
            else root.style.setProperty(`--${name}`, value);
        }
    }
    root.dataset.stars = saved.stars === false || saved.particles === false ? "off" : "on";
})();
