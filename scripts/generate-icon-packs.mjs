// Generates two distinct local SVG icon packs into vtt/img/icons/:
// - game-icons/: bold filled RPG silhouettes
// - svgrepo/: clean geometric stroke/solid icons

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

function wrapFillSvg(body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">\n  ${body}\n</svg>\n`;
}

function wrapStrokeSvg(body) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">\n  ${body}\n</svg>\n`;
}

// Bold, classic RPG silhouettes (Game-icons.net style)
const GAME_ICONS = {
    fire: wrapFillSvg(
        '<path d="M12.5 2C12.5 2 18 6.5 18 12.2C18 16.5 15.2 20.5 12 21.5C8.8 20.5 6 16.5 6 12.5C6 9.8 7.4 7.5 8.8 6.2C8.5 8.1 9.4 9.5 10.6 9.8C9.8 7.1 11.2 4.2 12.5 2ZM12 18.5C13.8 18 14.8 16.2 14.8 14.4C14.8 12.8 13.8 11.5 12.5 10.5C12.3 12 11.4 13 10.4 13.2C10.1 14.9 10.6 17.5 12 18.5Z"/>'
    ),
    cold: wrapFillSvg(
        '<path d="M11 2h2v4.1l2.8-1.6 1 1.7L14 7.8v2.5l2.2 1.3 2.8-1.6 1 1.7-2.8 1.6 2.8 1.6-1 1.7-2.8-1.6L14 16.3v2.5l2.8 1.6-1 1.7L13 20.5V22h-2v-1.5l-2.8 1.6-1-1.7L10 18.8v-2.5l-2.2-1.3-2.8 1.6-1-1.7 2.8-1.6L4 11.7l1-1.7 2.8 1.6L10 10.3V7.8L7.2 6.2l1-1.7L11 6.1V2Z"/>'
    ),
    lightning: wrapFillSvg('<path d="M13.5 2L4 14h6.5l-1 8L20 10h-6.5l0-8Z"/>'),
    thunder: wrapFillSvg(
        '<path d="M12 3a9 9 0 0 1 9 9h-2.5a6.5 6.5 0 1 0-13 0H3a9 9 0 0 1 9-9Zm0 4a5 5 0 0 1 5 5h-2.2a2.8 2.8 0 1 0-5.6 0H7a5 5 0 0 1 5-5Zm-1 7h2v7h-2v-7Zm-4 2h2v5H7v-5Zm8 0h2v5h-2v-5Z"/>'
    ),
    poison: wrapFillSvg(
        '<path d="M9 2h6v2h-1v2.2l4.8 6.4A4.5 4.5 0 0 1 15.2 21H8.8a4.5 4.5 0 0 1-3.6-8.4L10 6.2V4H9V2Zm3 9a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"/>'
    ),
    acid: wrapFillSvg(
        '<path d="M12 2.5C12 2.5 6 9.6 6 14.5A6 6 0 0 0 18 14.5C18 9.6 12 2.5 12 2.5ZM9.5 15.5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm4.5 2a1.2 1.2 0 1 1 0-2.4 1.2 1.2 0 0 1 0 2.4Z"/>'
    ),
    necrotic: wrapFillSvg(
        '<path d="M12 2C7.6 2 4 5.4 4 9.7c0 2.6 1.3 4.8 3.2 6.2V19a2 2 0 0 0 2 2h5.6a2 2 0 0 0 2-2v-3.1c1.9-1.4 3.2-3.6 3.2-6.2C20 5.4 16.4 2 12 2ZM9 12.2a1.8 1.8 0 1 1 0-3.6 1.8 1.8 0 0 1 0 3.6Zm6 0a1.8 1.8 0 1 1 0-3.6 1.8 1.8 0 0 1 0 3.6Zm-4 4.8h2v2h-2v-2Z"/>'
    ),
    radiant: wrapFillSvg(
        '<path d="M12 1l2.4 6.2L21 6l-4.2 5.2L22 14l-6.4 1.8L17 22l-5-4.2L7 22l1.4-6.2L2 14l5.2-2.8L3 6l6.6 1.2L12 1Zm0 7.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/>'
    ),
    force: wrapFillSvg(
        '<path d="M12 2l2.6 5.4L20 10l-5.4 2.6L12 18l-2.6-5.4L4 10l5.4-2.6L12 2Zm0 4.8L10.6 9.6 7.8 11l2.8 1.4L12 15.2l1.4-2.8L16.2 11l-2.8-1.4L12 6.8ZM4 19h16v2H4v-2Z"/>'
    ),
    psychic: wrapFillSvg(
        '<path d="M12 4.5C6.5 4.5 2.2 8.2 1 12c1.2 3.8 5.5 7.5 11 7.5s9.8-3.7 11-7.5c-1.2-3.8-5.5-7.5-11-7.5Zm0 11.5a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm0-6a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z"/>'
    ),
    slashing: wrapFillSvg(
        '<path d="M20.5 3.5C15 4.2 9.8 7.8 6.4 12.6L4.2 10.4 2.8 11.8l2.6 2.6-2.9 2.9 1.4 1.4 2.9-2.9 2.6 2.6 1.4-1.4-2.2-2.2c4.8-3.4 8.4-8.6 9.1-14.1l2.8-2.8-1.4-1.4Z"/>'
    ),
    piercing: wrapFillSvg(
        '<path d="M21 3l-6.5 2.2 1.6 1.6-7.6 7.6-3.2-.6-2.3 2.3 2.5 1.1 1.1 2.5 2.3-2.3-.6-3.2 7.6-7.6 1.6 1.6L21 3Z"/>'
    ),
    bludgeoning: wrapFillSvg(
        '<path d="M13.5 3L19 8.5l-3.2 3.2-1.8-1.8-7.8 7.8-2.2-2.2 7.8-7.8-1.8-1.8L13.5 3ZM4 19h16v2H4v-2Z"/>'
    ),
    healing: wrapFillSvg(
        '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35ZM11 8v2H9v2h2v2h2v-2h2v-2h-2V8h-2Z"/>'
    ),
    temphp: wrapFillSvg(
        '<path d="M12 2L4 5.5v6.2c0 5 3.4 9.5 8 10.8 4.6-1.3 8-5.8 8-10.8V5.5L12 2Zm-1 6h2v2.5h2.5v2H13V15h-2v-2.5H8.5v-2H11V8Z"/>'
    ),
    d20: wrapFillSvg(
        '<path d="M12 1.8L21 7v10l-9 5.2L3 17V7l9-5.2Zm0 2.3L6.2 7.5 12 10.6l5.8-3.1L12 4.1ZM5 9.2v6.6l5.5-2.8L5 9.2Zm14 0l-5.5 3.8 5.5 2.8V9.2ZM12 12.5l-5.2 4.1 5.2 3 5.2-3-5.2-4.1Z"/>'
    ),
    dice: wrapFillSvg(
        '<path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM8 13.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm8 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z"/>'
    )
};

// Clean geometric vector icons (SVG Repo CC0 style)
const SVGREPO_ICONS = {
    fire: wrapStrokeSvg(
        '<path d="M12 2c1.5 3 4 4.8 4 8.5a4 4 0 1 1-8 0c0-1.8.8-3.3 2-4.5 0 1.8 1 2.8 2 3 0-2.2.8-4.5 0-7Z"/>'
    ),
    cold: wrapStrokeSvg('<path d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9L4.9 19.1"/>'),
    lightning: wrapStrokeSvg('<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8Z"/>'),
    thunder: wrapStrokeSvg('<path d="M5 10a7 7 0 0 1 14 0M8 13a4 4 0 0 1 8 0M12 16v5"/>'),
    poison: wrapStrokeSvg(
        '<path d="M10 3h4v3l4 6a4 4 0 0 1-3.3 6H9.3A4 4 0 0 1 6 12l4-6V3Z"/><circle cx="12" cy="13" r="1.5"/>'
    ),
    acid: wrapStrokeSvg('<path d="M12 3C9 7 6 11 6 14.5a6 6 0 0 0 12 0C18 11 15 7 12 3Z"/>'),
    necrotic: wrapStrokeSvg(
        '<circle cx="12" cy="10" r="6"/><path d="M9 16v4h6v-4"/><circle cx="9.5" cy="9.5" r="1"/><circle cx="14.5" cy="9.5" r="1"/>'
    ),
    radiant: wrapStrokeSvg(
        '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>'
    ),
    force: wrapStrokeSvg('<polygon points="12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9 12 2"/>'),
    psychic: wrapStrokeSvg('<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>'),
    slashing: wrapStrokeSvg('<path d="M4 20L20 4M15 4h5v5M5 14l5 5"/>'),
    piercing: wrapStrokeSvg('<path d="M3 21L21 3M14 3h7v7M7 17l-3-3"/>'),
    bludgeoning: wrapStrokeSvg(
        '<rect x="11" y="3" width="9" height="6" rx="1" transform="rotate(45 15.5 6)"/><path d="M12 12l-8 8"/>'
    ),
    healing: wrapStrokeSvg(
        '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10Z"/><path d="M12 9v4M10 11h4"/>'
    ),
    temphp: wrapStrokeSvg(
        '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3Z"/><path d="M12 9v4M10 11h4"/>'
    ),
    d20: wrapStrokeSvg(
        '<polygon points="12 2 20.5 7 20.5 17 12 22 3.5 17 3.5 7"/><polygon points="12 7 16.5 15 7.5 15"/><path d="M12 2v5M20.5 7L16.5 15M3.5 7L7.5 15M12 22l4.5-7M12 22L7.5 15"/>'
    ),
    dice: wrapStrokeSvg(
        '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1"/><circle cx="15.5" cy="8.5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="8.5" cy="15.5" r="1"/><circle cx="15.5" cy="15.5" r="1"/>'
    )
};

function writePack(packName, icons) {
    const dir = path.join(rootDir, 'vtt', 'img', 'icons', packName);
    fs.mkdirSync(dir, { recursive: true });
    for (const [key, svg] of Object.entries(icons)) {
        fs.writeFileSync(path.join(dir, `${key}.svg`), svg, 'utf8');
    }
    console.log(`Generated ${Object.keys(icons).length} SVGs in vtt/img/icons/${packName}/`);
}

writePack('game-icons', GAME_ICONS);
writePack('svgrepo', SVGREPO_ICONS);
