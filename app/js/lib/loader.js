/** The blank loading screen: the oneko cat grooms beside the loading text, centred. */
export function createLoader(text = "loading boii...") {
    const element = document.createElement("div");
    element.className = "loader";
    element.setAttribute("role", "status");
    element.innerHTML = '<div class="loader-row"><span class="cat" aria-hidden="true"></span><span></span></div>';
    element.querySelector("span:last-child").textContent = text;
    return element;
}
