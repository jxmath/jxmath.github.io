const list = document.getElementById("g-list");
const search = document.getElementById("searchbar");
const PAGE_SIZE = 120;

let allGames = [];
let visible = [];
let rendered = 0;

function tile(game) {
    const container = document.createElement("div");
    container.className = "g-container";

    const image = document.createElement("img");
    image.className = "gbtn";
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = "";
    image.src = game.cover;
    image.addEventListener("error", () => container.classList.add("no-cover"));

    const label = document.createElement("div");
    label.className = "g-text";
    label.textContent = game.name;

    container.append(image, label);
    container.addEventListener("click", () => {
        window.location.href = `iframe.html?url=${encodeURIComponent(game.url)}`;
    });
    return container;
}

function renderMore() {
    const next = visible.slice(rendered, rendered + PAGE_SIZE);
    list.append(...next.map(tile));
    rendered += next.length;
}

function applyFilter() {
    const query = search.value.trim().toLowerCase();
    visible = allGames.filter((game) => game.name.toLowerCase().includes(query));
    rendered = 0;
    list.replaceChildren();
    renderMore();
}

const sentinel = document.getElementById("g-sentinel");
new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && rendered < visible.length) renderMore();
}, { rootMargin: "600px" }).observe(sentinel);

search.addEventListener("input", applyFilter);

window.loader.show(list, { plain: true });

window.GameSources.loadAll().then((games) => {
    window.loader.hide(list);
    allGames = games;
    search.placeholder = `search through ${games.length.toLocaleString("en-US")} games`;
    applyFilter();
    if (!games.length) {
        document.getElementById("game-error").textContent = "couldn't load games. check your proxy server in settings.";
    }
});
