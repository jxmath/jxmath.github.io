// Port of Lyra's search light (selenesia/lyra, src/core/ui/searchLight.ts).
// A 300px radial gradient trails the cursor with easing and a little elastic overshoot.
// It is drawn twice: a blurred glow in the bar's 0.8px rim (.light-border) and a faint wash over the bar (.light).
import { reducedMotion } from "./settings.js";

const LIGHT_SIZE = 300;

export function attachSearchLight(bar) {
    if (!bar || bar.dataset.lightAttached === "true") return undefined;
    const lightBg = bar.querySelector(".light");
    const lightBorder = bar.querySelector(".light-border");
    if (!lightBg || !lightBorder) return undefined;

    bar.dataset.lightAttached = "true";
    const controller = new AbortController();
    const { signal } = controller;

    let targetX = 0, currentX = 0, lastX = 0, velocityX = 0;
    let targetY = 0, currentY = 0, lastY = 0, velocityY = 0;
    let raf = null;
    let rectRaf = null;
    let enterTimer = null;
    let rect = bar.getBoundingClientRect();
    let hovering = false;
    let settled = false;
    let targetScale = 1;
    let scaleDirty = false;

    const setPosition = (x, y) => {
        bar.style.setProperty("--bg-x", x);
        bar.style.setProperty("--bg-y", y);
    };

    const stopMotion = () => {
        clearTimeout(enterTimer);
        enterTimer = null;
        cancelAnimationFrame(raf);
        raf = null;
        lightBg.style.opacity = "0";
        lightBorder.style.opacity = "0";
    };

    const updateRect = () => { rect = bar.getBoundingClientRect(); };

    const scheduleRectUpdate = () => {
        if (!hovering || rectRaf !== null) return;
        rectRaf = requestAnimationFrame(() => {
            rectRaf = null;
            if (hovering) updateRect();
        });
    };

    function animate() {
        if (reducedMotion()) return stopMotion();

        const deltaX = targetX - currentX;
        const deltaY = targetY - currentY;
        currentX += deltaX * 0.15;
        currentY += deltaY * 0.15;

        const elasticX = Math.min(Math.max(velocityX * 0.5, -20), 20);
        const elasticY = Math.min(Math.max(velocityY * 0.5, -20), 20);
        velocityX *= 0.85;
        velocityY *= 0.85;

        if (scaleDirty) {
            lightBg.style.transform = `scale(${targetScale})`;
            scaleDirty = false;
        }

        if (Math.abs(deltaX) < 0.1 && Math.abs(deltaY) < 0.1 && Math.abs(elasticX) < 0.1 && Math.abs(elasticY) < 0.1) {
            settled = true;
            raf = null;
            setPosition(`${targetX}px`, `${targetY}px`);
            return;
        }

        setPosition(`${currentX + elasticX}px`, `${currentY + elasticY}px`);
        raf = requestAnimationFrame(animate);
    }

    bar.addEventListener("mouseenter", () => {
        if (reducedMotion()) return;
        hovering = true;
        updateRect();
        cancelAnimationFrame(raf);
        settled = false;
        raf = requestAnimationFrame(animate);

        const enter = "opacity 0.4s ease, transform 0.4s ease, filter 0.6s ease";
        lightBg.style.opacity = "1";
        lightBorder.style.opacity = "1";
        lightBg.style.transition = enter;
        lightBorder.style.transition = enter;
        lightBg.style.filter = "blur(20px)";
        lightBorder.style.filter = "blur(6px)";

        clearTimeout(enterTimer);
        enterTimer = setTimeout(() => {
            enterTimer = null;
            if (!hovering) return;
            lightBg.style.transform = "scale(1)";
            lightBg.style.filter = "blur(12px)";
            lightBorder.style.transform = "scale(1)";
            lightBorder.style.filter = "blur(4px)";
        }, 300);
    }, { signal });

    bar.addEventListener("mouseleave", () => {
        hovering = false;
        scaleDirty = false;
        clearTimeout(enterTimer);
        enterTimer = null;
        cancelAnimationFrame(raf);
        raf = null;

        const leave = "opacity 0.6s ease, transform 0.6s ease, filter 0.6s ease";
        lightBg.style.transition = leave;
        lightBorder.style.transition = leave;
        lightBg.style.opacity = "0";
        lightBorder.style.opacity = "0";
        lightBg.style.transform = "scale(0.95)";
        lightBorder.style.transform = "scale(0.95)";
        lightBg.style.filter = "blur(30px)";
        lightBorder.style.filter = "blur(12px)";
    }, { signal });

    bar.addEventListener("mousemove", (event) => {
        if (reducedMotion()) return;
        targetX = event.clientX - rect.left - LIGHT_SIZE / 2;
        targetY = event.clientY - rect.top - LIGHT_SIZE / 2;

        velocityX = targetX - lastX;
        velocityY = targetY - lastY;
        lastX = targetX;
        lastY = targetY;

        targetScale = Math.min(1.2, 1.2 + ((event.clientX - rect.left) / rect.width) * 0.4);
        scaleDirty = true;

        if (settled && !raf) {
            settled = false;
            raf = requestAnimationFrame(animate);
        }
    }, { passive: true, signal });

    window.addEventListener("scroll", scheduleRectUpdate, { passive: true, signal });
    window.addEventListener("resize", scheduleRectUpdate, { passive: true, signal });

    return () => {
        controller.abort();
        cancelAnimationFrame(raf);
        cancelAnimationFrame(rectRaf);
        clearTimeout(enterTimer);
        delete bar.dataset.lightAttached;
    };
}
