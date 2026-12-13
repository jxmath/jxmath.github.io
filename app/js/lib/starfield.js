import { reducedMotion, settings } from "./settings.js";

const MAX_FRAME_SECONDS = 0.05; // a long pause (hidden tab) shouldn't make flakes jump

/** Soft particles that fall forever like snow: each drifts sideways as it sinks and re-enters from the top. */
export function startStars() {
    const canvas = Object.assign(document.createElement("canvas"), { id: "stars" });
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);
    const context = canvas.getContext("2d");

    let flakes = [];
    let width = 0;
    let height = 0;
    let color = "#fff";
    let frame = 0;
    let last = 0;

    const enabled = () => document.documentElement.dataset.stars !== "off";

    // larger flakes are nearer: they fall faster, sway wider and shine brighter
    function makeFlake(startAnywhere) {
        const depth = Math.random();
        return {
            x: Math.random() * width,
            y: startAnywhere ? Math.random() * height : -10,
            radius: 0.7 + depth * 1.9,
            speed: 14 + depth * 46,
            alpha: 0.25 + depth * 0.65,
            sway: 6 + depth * 18,
            swaySpeed: 0.3 + Math.random() * 0.7,
            phase: Math.random() * Math.PI * 2,
        };
    }

    function layout() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        const count = Math.max(60, Math.min(160, Math.round((width * height) / 11000)));
        flakes = Array.from({ length: count }, () => makeFlake(true));
    }

    function paint(time) {
        context.clearRect(0, 0, width, height);
        context.fillStyle = color;
        for (const flake of flakes) {
            const x = flake.x + Math.sin(time / 1000 * flake.swaySpeed + flake.phase) * flake.sway;
            context.globalAlpha = flake.alpha;
            context.beginPath();
            context.arc(x, flake.y, flake.radius, 0, Math.PI * 2);
            context.fill();
        }
        context.globalAlpha = 1;
    }

    function tick(time) {
        frame = requestAnimationFrame(tick);
        const seconds = Math.min((time - last) / 1000, MAX_FRAME_SECONDS);
        last = time;
        for (let i = 0; i < flakes.length; i += 1) {
            const flake = flakes[i];
            flake.y += flake.speed * seconds;
            if (flake.y - flake.radius > height) {
                flakes[i] = makeFlake(false);
            }
        }
        paint(time);
    }

    function sync() {
        cancelAnimationFrame(frame);
        frame = 0;
        color = getComputedStyle(document.documentElement).getPropertyValue("--star").trim() || "#fff";
        if (!enabled()) return;
        if (reducedMotion() || document.hidden) return paint(0);
        last = performance.now();
        frame = requestAnimationFrame(tick);
    }

    let resizeTimer = 0;
    window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { layout(); sync(); }, 150);
    });
    document.addEventListener("visibilitychange", sync);
    settings.watch(() => setTimeout(sync, 0));

    layout();
    sync();
}
