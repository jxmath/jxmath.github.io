import { bootPage, go } from "./boot.js";
import { settings } from "../lib/settings.js";
import { createEnginePicker } from "../lib/engines.js";
import { attachSuggestions } from "../lib/suggest.js";

bootPage();

const MESSAGES = [
    "ight mane",
    "yes king",
    "skrrrtt",
    "welcome back",
    "ong WE are gay asl",
    "sorry bout tha ads gng im broke asl",
    "ouuuu shi",
    "doki doki",
];
const message = document.getElementById("message");
let current = Math.floor(Math.random() * MESSAGES.length);
message.textContent = MESSAGES[current];
message.addEventListener("click", () => {
    // any line but the one already showing
    current = (current + 1 + Math.floor(Math.random() * (MESSAGES.length - 1))) % MESSAGES.length;
    message.textContent = MESSAGES[current];
    message.classList.remove("swap");
    void message.offsetWidth; // restart the animation
    message.classList.add("swap");
});
const showMessage = () => { message.style.visibility = settings.get("messages") ? "visible" : "hidden"; };
showMessage();
settings.watch(showMessage);

document.getElementById("engine-slot").replaceWith(createEnginePicker());
const search = document.getElementById("search");
search.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && search.value.trim()) go(search.value);
});
attachSuggestions({ input: search, bar: search.closest(".search-bar"), onPick: (text) => go(text) });
// the bar is a div now, so a click on its padding focuses the input but never opens the engine list
search.closest(".search-bar").addEventListener("pointerdown", (event) => {
    if (event.target.closest(".engine-picker") || event.target === search) return;
    event.preventDefault();
    search.focus({ preventScroll: true });
});
search.focus({ preventScroll: true });

for (const button of document.querySelectorAll(".dock button")) {
    button.addEventListener("click", (event) => go(`jxmath://${button.dataset.route}`, event.ctrlKey || event.metaKey ? { newTab: true } : {}));
}
