const iframe = document.getElementById("frame");
const status = document.getElementById("status");
const params = new URLSearchParams(window.location.search);

const gameUrl = params.get("url") || sessionStorage.getItem("lastGameUrl");
if (params.get("url")) sessionStorage.setItem("lastGameUrl", params.get("url"));

const container = iframe.parentElement;
let frame;

iframe.addEventListener("load", () => window.loader.hide(container));

async function load() {
    if (!gameUrl) {
        status.textContent = "no game selected";
        return;
    }
    status.textContent = "";
    window.loader.show(container);
    try {
        frame ??= await window.proxy.createFrame(iframe);
        frame.go(gameUrl);
    } catch (error) {
        console.error(error);
        window.loader.hide(container);
        status.textContent = "the proxy couldn't start. check the proxy server in settings.";
    }
}

function openInAboutBlank() {
    if (!iframe.src) return;
    const tab = window.open("about:blank", "_blank");
    if (!tab) return;

    const view = tab.document.createElement("iframe");
    view.src = iframe.src;
    view.allow = "fullscreen; autoplay; gamepad";
    view.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;background:#000";
    tab.document.body.style.cssText = "margin:0;overflow:hidden;background:#000";
    tab.document.title = document.title;
    tab.document.body.append(view);
}

document.getElementById("f").addEventListener("click", () => iframe.requestFullscreen?.());
document.getElementById("r").addEventListener("click", load);
document.getElementById("b").addEventListener("click", openInAboutBlank);

load();
