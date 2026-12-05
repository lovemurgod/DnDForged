// DnDForged Switchable UI Icon Pack Engine (vtt-icons.js)
// Supports FontAwesome (default) plus local SVG packs: game-icons & svgrepo.

export const ICON_PACK_STORAGE_KEY = 'vtt_icon_pack';

export const ICON_PACKS = {
    fontawesome: {
        id: 'fontawesome',
        name: 'FontAwesome (Default)',
        description: 'Standard built-in FontAwesome icons.'
    },
    'game-icons': {
        id: 'game-icons',
        name: 'RPG Classic (Game-icons.net)',
        description: 'Bold tabletop fantasy SVG silhouettes.'
    },
    svgrepo: {
        id: 'svgrepo',
        name: 'Clean Vector (SVG Repo CC0)',
        description: 'Crisp minimalist geometric SVG icons.'
    }
};

export const FA_ICON_CLASSES = {
    fire: 'fa-solid fa-fire',
    cold: 'fa-regular fa-snowflake',
    lightning: 'fa-solid fa-bolt',
    thunder: 'fa-solid fa-ear-deaf',
    poison: 'fa-solid fa-skull-crossbones',
    acid: 'fa-solid fa-flask',
    necrotic: 'fa-solid fa-skull',
    radiant: 'fa-regular fa-sun',
    force: 'fa-regular fa-circle-dot',
    psychic: 'fa-regular fa-eye',
    slashing: 'fa-solid fa-droplet-slash',
    piercing: 'fa-solid fa-trowel',
    bludgeoning: 'fa-solid fa-gavel',
    healing: 'fa-regular fa-heart',
    temphp: 'fa-solid fa-shield-heart',
    d20: 'fa-solid fa-dice-d20',
    dice: 'fa-solid fa-dice'
};

export function getDamageIconKey(rawType) {
    const norm = (rawType || '').trim().toLowerCase();
    if (norm === 'temp hp' || norm === 'temporary hit points' || norm === 'temphp') return 'temphp';
    if (norm === 'heal' || norm === 'healing') return 'healing';
    if (FA_ICON_CLASSES[norm]) return norm;
    return 'slashing';
}

export function getIconPack() {
    if (typeof localStorage === 'undefined') return 'fontawesome';
    const saved = localStorage.getItem(ICON_PACK_STORAGE_KEY);
    return saved && ICON_PACKS[saved] ? saved : 'fontawesome';
}

export function setIconPack(packId) {
    const valid = ICON_PACKS[packId] ? packId : 'fontawesome';
    if (typeof localStorage !== 'undefined') {
        localStorage.setItem(ICON_PACK_STORAGE_KEY, valid);
    }
    if (typeof document !== 'undefined') {
        document.documentElement.dataset.iconPack = valid;
        refreshDomIconPack();
    }
    return valid;
}

export function renderVttIconHtml(key, options = {}) {
    const {
        pack = getIconPack(),
        faClass = FA_ICON_CLASSES[key] || 'fa-solid fa-droplet',
        color = '',
        extraClass = '',
        inlineStyle = '',
        title = ''
    } = options;

    const validPack = ICON_PACKS[pack] ? pack : 'fontawesome';
    const safeKey = FA_ICON_CLASSES[key] ? key : 'slashing';
    const titleAttr = title ? ` title="${title}"` : '';
    const colorStyle = color ? `color: ${color};` : '';
    const combinedStyle = `${colorStyle}${inlineStyle ? ` ${inlineStyle}` : ''}`.trim();

    if (validPack === 'fontawesome') {
        const cls = extraClass ? `${faClass} ${extraClass}` : faClass;
        const styleAttr = combinedStyle ? ` style="${combinedStyle}"` : '';
        return `<i class="${cls}" data-vtt-icon="${safeKey}" data-vtt-fa="${faClass}"${styleAttr}${titleAttr} aria-hidden="true"></i>`;
    }

    const cls = extraClass ? `vtt-pack-icon ${extraClass}` : 'vtt-pack-icon';
    const url = `img/icons/${validPack}/${safeKey}.svg`;
    return `<span class="${cls}" data-vtt-icon="${safeKey}" data-vtt-fa="${faClass}" style="--vtt-icon-url: url('${url}');${combinedStyle ? ` ${combinedStyle}` : ''}"${titleAttr} aria-hidden="true"></span>`;
}

export function refreshDomIconPack() {
    if (typeof document === 'undefined') return;
    const pack = getIconPack();
    document.documentElement.dataset.iconPack = pack;

    // Tag untracked dice icons inside sheets & chat so they also switch live
    document.querySelectorAll('i.fa-dice-d20:not([data-vtt-icon])').forEach((el) => {
        el.dataset.vttIcon = 'd20';
        el.dataset.vttFa = el.className;
    });
    document.querySelectorAll('i.fa-dice:not([data-vtt-icon])').forEach((el) => {
        el.dataset.vttIcon = 'dice';
        el.dataset.vttFa = el.className;
    });

    document.querySelectorAll('[data-vtt-icon]').forEach((el) => {
        const key = el.dataset.vttIcon;
        if (!key || !FA_ICON_CLASSES[key]) return;
        const faClass = el.dataset.vttFa || FA_ICON_CLASSES[key];
        const color = el.style?.color || '';
        const rawStyle = el.getAttribute('style') || '';
        const extraStyle = rawStyle
            .replace(/--vtt-icon-url\s*:[^;]+;?/gi, '')
            .replace(/(?:^|;)\s*color\s*:[^;]+;?/gi, '')
            .trim();
        const title = el.getAttribute('title') || '';
        const prevClasses = Array.from(el.classList).filter(
            (c) => c !== 'vtt-pack-icon' && !c.startsWith('fa-') && c !== 'fa'
        );
        const html = renderVttIconHtml(key, {
            pack,
            faClass,
            color,
            extraClass: prevClasses.join(' '),
            inlineStyle: extraStyle,
            title
        });
        const tpl = document.createElement('template');
        tpl.innerHTML = html.trim();
        const nextEl = tpl.content.firstElementChild;
        if (nextEl && el.parentNode) {
            el.parentNode.replaceChild(nextEl, el);
        }
    });
}
