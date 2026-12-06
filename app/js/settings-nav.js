// Highlights the settings section that is currently in view.
(() => {
    const links = [...document.querySelectorAll(".settings-nav a")];
    const sections = links.map((link) => document.querySelector(link.hash)).filter(Boolean);
    if (!sections.length || !("IntersectionObserver" in window)) return;

    const mark = (id) => links.forEach((link) => link.classList.toggle("current", link.hash === `#${id}`));
    mark(sections[0].id);

    const observer = new IntersectionObserver((entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length) mark(visible[0].target.id);
    }, { rootMargin: "-20% 0px -65% 0px" });

    sections.forEach((section) => observer.observe(section));
})();
