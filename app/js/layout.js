// Injects the shared top bar and footer so every page uses one source of truth.
(() => {
    if (new URLSearchParams(location.search).has("embed")) return;

    const DISCORD = "https://discord.gg/7C8ykGV3YT";
    const GITHUB = "https://github.com/jxmath";
    const NAV = [
        { href: "g.html", label: "games" },
        { href: "chat.html", label: "chat" },
        { href: "s.html", label: "settings" },
    ];

    const here = location.pathname.split("/").pop() || "index.html";
    const icon = (name) => `<svg class="i" aria-hidden="true"><use href="images/icons.svg#${name}"/></svg>`;
    const navLink = ({ href, label }) =>
        `<a class="nav-link${href === here ? " current" : ""}" href="${href}"${href === here ? ' aria-current="page"' : ""}>${label}</a>`;
    const external = (href, name, label, extra = "") =>
        `<a class="icon-btn ${extra}" href="${href}" target="_blank" rel="noopener noreferrer" aria-label="${label}" title="${label}">${icon(name)}</a>`;

    const navbar = document.getElementById("navbar");
    if (navbar) {
        navbar.className = "topbar";
        navbar.innerHTML = `
            <div class="bar-left">
                <a class="wordmark" href="index.html"><span>jaxsons math</span><span class="oneko" aria-hidden="true"></span></a>
                <nav class="nav-links" aria-label="main">${NAV.map(navLink).join("")}</nav>
            </div>
            <div class="bar-right">
                ${external(DISCORD, "discord", "discord")}
                ${external(GITHUB, "github", "github", "hide-sm")}
            </div>`;
    }

    const footer = document.getElementById("footer");
    if (footer) {
        footer.className = "footer";
        footer.innerHTML = `
            <span>jaxsons math does not host any copyrighted content</span>
            <span class="footer-links">
                <a href="${DISCORD}" target="_blank" rel="noopener noreferrer">discord</a>
                <a href="${GITHUB}" target="_blank" rel="noopener noreferrer">github</a>
            </span>`;
    }
})();
