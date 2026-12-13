// localStorage with change notifications. Writes in this document and in any other
// same-origin document (the shell and its pages are separate documents) both fire watchers.
const bus = new EventTarget();

export function read(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw === null ? fallback : JSON.parse(raw);
    } catch {
        return fallback;
    }
}

export function write(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        return false;
    }
    bus.dispatchEvent(new CustomEvent(key));
    return true;
}

export const readString = (key, fallback = "") => {
    try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
};

export function writeString(key, value) {
    try { localStorage.setItem(key, value); } catch { return false; }
    bus.dispatchEvent(new CustomEvent(key));
    return true;
}

export function remove(key) {
    try { localStorage.removeItem(key); } catch { /* storage blocked */ }
    bus.dispatchEvent(new CustomEvent(key));
}

export function watch(key, callback) {
    const local = () => callback();
    const remote = (event) => { if (event.key === key || event.key === null) callback(); };
    bus.addEventListener(key, local);
    window.addEventListener("storage", remote);
    return () => {
        bus.removeEventListener(key, local);
        window.removeEventListener("storage", remote);
    };
}
