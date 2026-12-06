// Renders the credits list: every game source plus the projects the site builds on.
(() => {
    const SUPPORT = [
        { label: "lyra", note: "game source logic", href: "https://github.com/selenesia/lyra" },
        { label: "oneko", note: "sleeping cat sprite", href: "https://github.com/adryd325/oneko.js" },
        { label: "widgetbot", note: "chat embed", href: "https://widgetbot.io/" },
        { label: "mercury workshop", note: "scramjet and epoxy proxy", href: "https://github.com/mercuryworkshop/" },
    ];

    const entries = [
        ...window.GameSources.SOURCES.map((source) => ({ label: source.key, note: "game source", href: source.href })),
        ...SUPPORT,
    ];

    document.getElementById("credits-list").append(...entries.map((entry) => {
        const link = Object.assign(document.createElement("a"), { href: entry.href, target: "_blank", rel: "noopener noreferrer" });
        link.innerHTML = '<h3></h3><p></p>';
        link.querySelector("h3").textContent = entry.label;
        link.querySelector("p").textContent = entry.note;
        return link;
    }));
})();
