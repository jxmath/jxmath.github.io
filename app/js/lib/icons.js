const SPRITE = new URL("../../images/icons.svg", import.meta.url).href;

export const icon = (name, extra = "") =>
    `<svg class="icon ${extra}" aria-hidden="true"><use href="${SPRITE}#${name}"/></svg>`;

export const asset = (path) => new URL(`../../${path}`, import.meta.url).href;
