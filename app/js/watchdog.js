// The loading screen must never be a dead end. If the browser doesn't start within a few seconds
// (a file that failed to load, or a mix of old cached files and new ones right after an update), say so and offer a way out.
(() => {
    const WAIT_MS = 10_000;
    let shown = false;

    function giveUp() {
        const loader = document.getElementById("boot-loader");
        if (shown || !loader || document.documentElement.classList.contains("ready")) return;
        shown = true;
        const row = loader.querySelector(".loader-row");
        row.replaceChildren();
        const box = Object.assign(document.createElement("div"), { className: "boot-failed", role: "alert" });
        const button = (text, run, kind = "") => {
            const node = Object.assign(document.createElement("button"), { className: `btn ${kind}`.trim(), textContent: text, type: "button" });
            node.addEventListener("click", run);
            return node;
        };
        const clearAndReload = async () => {
            try { for (const worker of await navigator.serviceWorker.getRegistrations()) await worker.unregister(); } catch { /* none */ }
            try { for (const name of await caches.keys()) await caches.delete(name); } catch { /* none */ }
            location.reload();
        };
        box.append(
            Object.assign(document.createElement("p"), { textContent: "jaxsons math didn't start. this usually clears up on its own a minute after an update." }),
            Object.assign(document.createElement("div"), { className: "row" }),
        );
        box.lastChild.append(button("reload", () => location.reload(), "primary"), button("clear the cache and reload", clearAndReload));
        row.replaceWith(box);
    }

    const timer = setTimeout(giveUp, WAIT_MS);
    // a module that fails to load fires an error on its script tag, so don't wait the full time for that
    document.addEventListener("error", (event) => {
        if (event.target?.tagName === "SCRIPT") { clearTimeout(timer); giveUp(); }
    }, true);
})();
