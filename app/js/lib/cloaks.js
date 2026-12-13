import { read, readString } from "./store.js";
import { asset } from "./icons.js";

// Tab cloaks: the title and icon the browser tab shows. Presets are bundled; one custom cloak can be saved.
export const CLOAKS = {
    none: { label: "None", title: "Coursera | Online Courses, Certificates, & Degrees", icon: "images/favicon.svg" },
    google: { label: "Google", title: "Google", icon: "images/cloaks/Google.ico" },
    canvas: { label: "Canvas", title: "Dashboard", icon: "images/cloaks/Canvas.ico" },
    drive: { label: "Google Drive", title: "Home - Google Drive", icon: "images/cloaks/Google Drive.png" },
    wayground: { label: "Wayground", title: "Wayground", icon: "images/cloaks/Wayground.ico" },
    aware: { label: "Aware", title: "Student", icon: "images/cloaks/Aware.png" },
    deltamath: { label: "DeltaMath", title: "DeltaMath Student Application", icon: "images/cloaks/DeltaMath.ico" },
    desmos: { label: "Desmos", title: "Desmos", icon: "images/cloaks/Desmos.ico" },
    legendsoflearning: { label: "Legends of Learning", title: "Awakening", icon: "images/cloaks/Legends of Learning.ico" },
    hac: { label: "Home Access Center", title: "Classwork", icon: "images/cloaks/HAC.ico" },
    gale: { label: "Gale Resources", title: "Resources", icon: "images/cloaks/Gale.ico" },
    britannica: { label: "Britannica", title: "Britannica", icon: "images/cloaks/Britannica.ico" },
    gizmos: { label: "Gizmos", title: "Gizmos", icon: "images/cloaks/Gizmos.png" },
    quill: { label: "Quill", title: "Quill", icon: "images/cloaks/Quill.ico" },
    reflexmath: { label: "Reflex Math", title: "Student App", icon: "images/cloaks/ReflexMath.ico" },
    typingclub: { label: "TypingClub", title: "edclub", icon: "images/cloaks/edclub.png" },
    kahoot: { label: "Kahoot", title: "Kahoot!", icon: "images/cloaks/Kahoot!.ico" },
    blooket: { label: "Blooket", title: "Blooket", icon: "images/cloaks/Blooket.ico" },
    gimkit: { label: "Gimkit", title: "Gimkit", icon: "images/cloaks/Gimkit.png" },
    nearpod: { label: "Nearpod", title: "Nearpod", icon: "images/cloaks/Nearpod.ico" },
    gguhoh: { label: 'GoGuardian "Uh oh!"', title: "Uh oh!", icon: "images/cloaks/BlockedGG.png" },
    ggrestricted: { label: 'GoGuardian "Restricted"', title: "Restricted", icon: "images/cloaks/RestrictedGG.png" },
    contentkeeper: { label: "ContentKeeper", title: "ContentKeeper", icon: "images/cloaks/ContentKeeper.ico" },
    outlook: { label: "Outlook", title: "Outlook", icon: "images/cloaks/Outlook.ico" },
    canva: { label: "Canva", title: "Canva", icon: "images/cloaks/Canva.ico" },
};

export const activeCloakType = () => readString("tabCloak") || "none";
export const customCloak = () => ({ title: "", icon: "", ...read("customCloak", {}) });

export function cloakFor(type) {
    if (type === "custom") {
        const custom = customCloak();
        return { label: "Custom", title: custom.title || "Untitled", icon: custom.icon || null };
    }
    return CLOAKS[type] ?? CLOAKS.none;
}

/** Resolves a cloak icon (bundled path, URL or data URL) to something an <img> or <link> can load from any page. */
export const cloakIconSrc = (icon) => (!icon ? "" : /^(data:|https?:|blob:)/.test(icon) ? icon : asset(icon));
