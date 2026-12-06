const SERVER = "1562304871661576252";
const CHANNEL = "1563766828403134524";
const EMBED_SCRIPT = "https://cdn.jsdelivr.net/npm/@widgetbot/html-embed";

const FALLBACK_HIDE_MS = 4000;
const GIVE_UP_MS = 10000;

const box = document.getElementById("embed");
let watcher;

function mount() {
    clearInterval(watcher);
    box.replaceChildren();
    const embed = document.createElement("widgetbot");
    embed.setAttribute("server", SERVER);
    embed.setAttribute("channel", CHANNEL);
    embed.setAttribute("width", "100%");
    embed.setAttribute("height", "100%");
    box.append(embed);

    window.loader.show(box);
    const hide = () => window.loader.hide(box);

    // The embed builds its iframe asynchronously; hide the loader once that iframe has loaded.
    watcher = setInterval(() => {
        const frame = embed.shadowRoot?.querySelector("iframe") ?? embed.querySelector("iframe");
        if (!frame) return;
        clearInterval(watcher);
        frame.addEventListener("load", hide, { once: true });
        setTimeout(hide, FALLBACK_HIDE_MS);
    }, 250);
    setTimeout(() => { clearInterval(watcher); hide(); }, GIVE_UP_MS);
}

function openInAboutBlank() {
    const tab = window.open("about:blank", "_blank");
    if (!tab) return;
    tab.document.write(`<!DOCTYPE html><html><head><style>
        html, body { margin: 0; height: 100%; overflow: hidden; background: #000; }
        widgetbot { display: block; width: 100vw !important; height: 100vh !important; }
    </style></head><body>
        <widgetbot server="${SERVER}" channel="${CHANNEL}" width="100%" height="100%"></widgetbot>
        <script src="${EMBED_SCRIPT}"><\/script>
    </body></html>`);
    tab.document.close();
}

document.getElementById("f").addEventListener("click", () => box.requestFullscreen?.());
document.getElementById("r").addEventListener("click", mount);
document.getElementById("b").addEventListener("click", openInAboutBlank);

mount();
