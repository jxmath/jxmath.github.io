// The music player lives in the browser frame so a song keeps going while you look at another tab. It belongs to the
// music tab though: close that tab (or send it somewhere else) and the music stops, like any other site.
import { proxy } from "../lib/proxy.js";
import { read, write } from "../lib/store.js";
import { settings } from "../lib/settings.js";
import { toast } from "../lib/ui.js";
import { streamUrl } from "../lib/media.js";
import { audioFor } from "../lib/soundcloud.js";

const RECENT_LIMIT = 50;
// values arrive from the music page's window; keep our own copies so they outlive it
const copy = (value) => JSON.parse(JSON.stringify(value));

function shuffled(list) {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

export function createPlayer() {
    const audio = new Audio();
    const listeners = new Set();
    const local = [];
    let queue = [];
    let unshuffled = null;
    let index = -1;
    let version = 0; // bumps when the queue changes, so pages know to redraw it
    let repeat = read("musicRepeat", 0); // 0 off, 1 the whole queue, 2 this song
    let shuffle = false;
    let buffering = false;
    let blobUrl = "";
    let release = () => {}; // lets go of the stream that's playing
    let proxiedFor = -1; // the load that already moved to the proxy
    let token = 0;
    let failures = 0;
    let stall = 0;
    audio.volume = read("musicVolume", 0.8);

    const current = () => queue[index] ?? null;
    const state = () => ({
        track: current(), queue, index, version, repeat, shuffle, buffering,
        playing: !audio.paused, time: audio.currentTime || 0, duration: audio.duration || current()?.duration || 0, volume: audio.volume,
    });

    function emit() {
        for (const listener of listeners) {
            try { listener(state()); } catch { listeners.delete(listener); } // its page is gone
        }
    }

    const start = () => audio.play().catch((error) => { if (error.name !== "AbortError") emit(); });

    function remember(track) {
        if (track.src || !settings.get("saveHistory")) return;
        write("musicRecent", [track, ...read("musicRecent", []).filter((other) => other.id !== track.id)].slice(0, RECENT_LIMIT));
    }

    /** A song that never starts would leave the player buffering for good, so give it a while and then treat it as failed. */
    function watch(mine) {
        clearTimeout(stall);
        stall = setTimeout(() => {
            if (mine !== token || !audio.paused && audio.readyState >= 3) return;
            audio.dispatchEvent(new Event("error"));
        }, 20_000);
    }

    function load() {
        const track = current();
        if (!track) return;
        token += 1;
        audio.pause(); // the old song must not keep going while the next one is found
        watch(token);
        URL.revokeObjectURL(blobUrl);
        blobUrl = "";
        release();
        release = () => {};
        buffering = true;
        if (track.source === "soundcloud") begin(track, token, false);
        else audio.src = track.src || streamUrl(track.id);
        if ("mediaSession" in navigator) {
            navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist, artwork: track.art ? [{ src: track.art }] : [] });
        }
        remember(track);
        if (track.source !== "soundcloud") start();
        emit();
    }

    /** SoundCloud links are signed and short lived, so one is asked for each time a song starts. */
    async function begin(track, mine, proxied) {
        try {
            const stream = await audioFor(track, audio, { proxied });
            if (mine !== token) return stream.release();
            release = stream.release;
            audio.src = stream.url;
            start();
        } catch (error) {
            if (mine !== token) return;
            console.warn(`couldn't start ${track.title}: ${error.message}`);
            if (proxied) return skip(track);
            proxiedFor = mine;
            begin(track, mine, true);
        }
    }

    function skip(track) {
        buffering = false;
        failures += 1;
        toast(`couldn't play ${track.title}`);
        if (failures < 3 && index < queue.length - 1) move(1);
        else emit();
    }

    function move(step) {
        if (!queue.length) return;
        index = (index + step + queue.length) % queue.length;
        load();
    }

    // blocked on this network: try once more through the proxy, then move on
    audio.addEventListener("error", async () => {
        const track = current();
        const mine = token;
        if (!track || !audio.src) return;
        if (track.source === "soundcloud") {
            // the first try was direct; the second goes through the proxy
            if (proxiedFor !== mine) {
                proxiedFor = mine;
                return void begin(track, mine, true);
            }
            return skip(track);
        }
        if (!blobUrl && !track.src) {
            try {
                const blob = await proxy.fetchBlob(streamUrl(track.id));
                if (mine !== token) return;
                blobUrl = URL.createObjectURL(blob);
                audio.src = blobUrl;
                return void start();
            } catch (error) {
                console.warn(`couldn't stream ${track.title}: ${error.message}`);
                if (mine !== token) return;
            }
        }
        skip(track);
    });
    audio.addEventListener("playing", () => { failures = 0; buffering = false; clearTimeout(stall); emit(); });
    audio.addEventListener("waiting", () => { buffering = true; emit(); });
    audio.addEventListener("ended", () => {
        if (repeat === 2) { audio.currentTime = 0; start(); }
        else if (index < queue.length - 1 || repeat === 1) move(1);
        else emit();
    });
    for (const name of ["play", "pause", "timeupdate", "durationchange"]) audio.addEventListener(name, emit);

    const api = {
        state,
        play(tracks, at = 0, { random = false } = {}) {
            queue = copy(tracks);
            index = random ? Math.floor(Math.random() * queue.length) : at;
            unshuffled = null;
            failures = 0;
            if (random) shuffle = true;
            version += 1;
            if (shuffle) api.setShuffle(true);
            load();
        },
        playAt(at) { if (queue[at]) { index = at; load(); } },
        /** Adds a song right after the current one, or at the end of the queue. */
        add(track, { next = false } = {}) {
            if (!current()) return api.play([track]);
            queue.splice(next ? index + 1 : queue.length, 0, copy(track));
            unshuffled?.push(copy(track));
            version += 1;
            emit();
        },
        setShuffle(on) {
            shuffle = on;
            const track = current();
            if (on && track) {
                unshuffled = [...queue];
                queue = [track, ...shuffled(queue.filter((_, i) => i !== index))];
                index = 0;
            } else if (!on && unshuffled) {
                queue = unshuffled;
                index = Math.max(0, queue.findIndex((other) => other.id === track?.id));
                unshuffled = null;
            }
            version += 1;
            emit();
        },
        cycleRepeat() { repeat = (repeat + 1) % 3; write("musicRepeat", repeat); emit(); },
        /** Everything stops and the queue is dropped; used when the music tab goes away. */
        stop() {
            if (!queue.length && audio.paused) return;
            token += 1;
            clearTimeout(stall);
            audio.pause();
            audio.removeAttribute("src");
            audio.load();
            URL.revokeObjectURL(blobUrl);
            blobUrl = "";
            release();
            release = () => {};
            queue = [];
            unshuffled = null;
            index = -1;
            buffering = false;
            version += 1;
            if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
            emit();
        },
        toggle() { if (current()) audio.paused ? start() : audio.pause(); },
        next: () => move(1),
        previous() { audio.currentTime > 4 ? (audio.currentTime = 0) : move(-1); },
        seek(seconds) { if (current()) audio.currentTime = seconds; },
        volume(value) { audio.volume = value; write("musicVolume", value); emit(); },
        /** Songs from this device. They're kept until the browser closes and never uploaded. */
        addFiles(files) {
            for (const file of files) {
                const src = URL.createObjectURL(file);
                local.push({ id: `local:${src}`, src, title: file.name.replace(/\.[^.]+$/, ""), artist: "on this device", art: "", duration: 0 });
            }
        },
        localFiles: () => local,
        subscribe(listener) { listeners.add(listener); listener(state()); return () => listeners.delete(listener); },
    };

    if ("mediaSession" in navigator) {
        for (const [action, run] of [["play", api.toggle], ["pause", api.toggle], ["nexttrack", api.next], ["previoustrack", api.previous]]) {
            try { navigator.mediaSession.setActionHandler(action, run); } catch { /* not supported */ }
        }
    }
    return api;
}
