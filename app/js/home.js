const embedded = new URLSearchParams(window.location.search).has("embed");

document.getElementById("title").textContent = "jaxsons math";

document.getElementById("searchbar2").addEventListener("keydown", (event) => {
    const query = event.target.value.trim();
    if (event.key !== "Enter" || !query) return;
    if (embedded) {
        // Running as a new-tab page inside the proxy browser: hand the query to the parent tab.
        window.parent.postMessage({ type: "navigate", value: query }, window.location.origin);
    } else {
        window.location.href = `search.html?q=${encodeURIComponent(query)}`;
    }
});
