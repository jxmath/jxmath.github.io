const input = document.getElementById("search");
const searchFrame = document.getElementById("searchframe");

const toUrl = (value) => {
    const query = value.trim();
    if (/^https?:\/\//i.test(query)) return query;
    if (/^[^\s]+\.[^\s]+$/.test(query)) return `https://${query}`;
    return `https://duckduckgo.com/?q=${encodeURIComponent(query)}`;
};

function go(value) {
    if (!value.trim()) return;
    const url = toUrl(value);
    input.value = url;
    window.proxy.frame(searchFrame, url).catch((error) => {
        console.error(error);
        input.value = "the proxy couldn't start. check the proxy server in settings.";
    });
}

input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") go(input.value);
});

document.getElementById("back").addEventListener("click", () => searchFrame.contentWindow?.history.back());
document.getElementById("forward").addEventListener("click", () => searchFrame.contentWindow?.history.forward());
document.getElementById("refresh").addEventListener("click", () => searchFrame.contentWindow?.location.reload());

const initial = new URLSearchParams(window.location.search).get("q");
if (initial) go(initial);
