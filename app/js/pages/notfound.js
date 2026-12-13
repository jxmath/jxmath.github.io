import { bootPage, go, shell } from "./boot.js";
import { createCat } from "../lib/cat.js";

bootPage();

const tab = shell.tabs.owning(window);
if (tab?.url) document.getElementById("what").textContent = `${tab.url} doesn't exist`;

const cat = createCat();
cat.set("idle");
document.getElementById("cat").append(cat.element);

document.getElementById("home").addEventListener("click", () => go("jxmath://home"));
document.getElementById("back").addEventListener("click", () => (tab?.canGoBack ? tab.back() : go("jxmath://home")));
