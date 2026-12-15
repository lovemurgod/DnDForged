// DnDForged Switchable UI Icon Pack Engine (vtt-icons.js)
// Supports Clean Vector (svgrepo, default), RPG Classic (game-icons), and FontAwesome.

export const ICON_PACK_STORAGE_KEY = 'vtt_icon_pack';
export const DEFAULT_ICON_PACK = 'svgrepo';

export const ICON_PACKS = {
    svgrepo: {
        id: 'svgrepo',
        name: 'Clean Vector (SVG Repo CC0 — Default)',
        description: 'Crisp minimalist geometric SVG icons.'
    },
    'game-icons': {
        id: 'game-icons',
        name: 'RPG Classic (Game-icons.net)',
        description: 'Bold tabletop fantasy SVG silhouettes.'
    },
    fontawesome: {
        id: 'fontawesome',
        name: 'FontAwesome (Classic)',
        description: 'Standard built-in FontAwesome icons.'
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
    dice: 'fa-solid fa-dice',
    'arrow-down': 'fa-solid fa-arrow-down',
    'arrow-left': 'fa-solid fa-arrow-left',
    'arrow-right': 'fa-solid fa-arrow-right',
    'arrow-up': 'fa-solid fa-arrow-up',
    backpack: 'fa-solid fa-backpack',
    bars: 'fa-solid fa-bars',
    book: 'fa-solid fa-book',
    check: 'fa-solid fa-check',
    'chevron-down': 'fa-solid fa-chevron-down',
    'chevron-left': 'fa-solid fa-chevron-left',
    'chevron-right': 'fa-solid fa-chevron-right',
    'chevron-up': 'fa-solid fa-chevron-up',
    circle: 'fa-solid fa-circle',
    clock: 'fa-solid fa-clock',
    cloud: 'fa-solid fa-cloud-sun',
    coins: 'fa-solid fa-coins',
    comments: 'fa-solid fa-comments',
    copy: 'fa-solid fa-copy',
    crown: 'fa-solid fa-crown',
    door: 'fa-solid fa-door-open',
    download: 'fa-solid fa-download',
    dragon: 'fa-solid fa-dragon',
    edit: 'fa-solid fa-pen',
    eye: 'fa-solid fa-eye',
    'eye-slash': 'fa-solid fa-eye-slash',
    filter: 'fa-solid fa-filter',
    folder: 'fa-solid fa-folder',
    gear: 'fa-solid fa-gear',
    ghost: 'fa-solid fa-ghost',
    grid: 'fa-solid fa-border-all',
    image: 'fa-solid fa-image',
    info: 'fa-solid fa-circle-info',
    key: 'fa-solid fa-key',
    layers: 'fa-solid fa-layer-group',
    leaf: 'fa-solid fa-leaf',
    lightbulb: 'fa-solid fa-lightbulb',
    link: 'fa-solid fa-link',
    list: 'fa-solid fa-list',
    lock: 'fa-solid fa-lock',
    'lock-open': 'fa-solid fa-lock-open',
    map: 'fa-solid fa-map',
    minus: 'fa-solid fa-minus',
    pause: 'fa-solid fa-pause',
    play: 'fa-solid fa-play',
    plus: 'fa-solid fa-plus',
    refresh: 'fa-solid fa-arrows-rotate',
    ruler: 'fa-solid fa-ruler',
    save: 'fa-solid fa-floppy-disk',
    scroll: 'fa-solid fa-scroll',
    search: 'fa-solid fa-magnifying-glass',
    shield: 'fa-solid fa-shield-halved',
    sliders: 'fa-solid fa-sliders',
    star: 'fa-solid fa-star',
    swords: 'fa-solid fa-swords',
    trash: 'fa-solid fa-trash',
    upload: 'fa-solid fa-upload',
    user: 'fa-solid fa-user',
    users: 'fa-solid fa-users',
    wand: 'fa-solid fa-wand-magic-sparkles',
    warning: 'fa-solid fa-triangle-exclamation',
    xmark: 'fa-solid fa-xmark',
    paintbrush: 'fa-solid fa-paintbrush',
    pointer: 'fa-solid fa-mouse-pointer',
    hand: 'fa-solid fa-hand',
    polygon: 'fa-solid fa-draw-polygon',
    crop: 'fa-solid fa-crop',
    magnet: 'fa-solid fa-magnet',
    slash: 'fa-solid fa-slash',
    expand: 'fa-solid fa-expand',
    compress: 'fa-solid fa-compress',
    move: 'fa-solid fa-arrows-up-down-left-right',
    spinner: 'fa-solid fa-spinner',
    grip: 'fa-solid fa-grip-vertical',
    sort: 'fa-solid fa-sort',
    square: 'fa-solid fa-square',
    font: 'fa-solid fa-font',
    'external-link': 'fa-solid fa-arrow-up-right-from-square',
    ellipsis: 'fa-solid fa-ellipsis-vertical',
    chart: 'fa-solid fa-chart-simple',
    repeat: 'fa-solid fa-repeat',
    shuffle: 'fa-solid fa-shuffle',
    forward: 'fa-solid fa-forward-step',
    infinity: 'fa-solid fa-infinity',
    'graduation-cap': 'fa-solid fa-graduation-cap',
    ring: 'fa-solid fa-ring',
    brain: 'fa-solid fa-brain',
    paw: 'fa-solid fa-paw',
    gem: 'fa-solid fa-gem',
    scale: 'fa-solid fa-scale-balanced',
    feather: 'fa-solid fa-feather',
    mask: 'fa-solid fa-masks-theater',
    moon: 'fa-solid fa-moon',
    rest: 'fa-solid fa-mug-hot',
    movement: 'fa-solid fa-person-running',
    weight: 'fa-solid fa-weight-hanging',
    dna: 'fa-solid fa-dna',
    calculator: 'fa-solid fa-calculator',
    broadcast: 'fa-solid fa-tower-broadcast',
    display: 'fa-solid fa-display',
    mobile: 'fa-solid fa-mobile-screen-button',
    server: 'fa-solid fa-server',
    film: 'fa-solid fa-film',
    'paper-plane': 'fa-solid fa-paper-plane',
    battery: 'fa-solid fa-battery-empty',
    language: 'fa-solid fa-language'
};

// Map FontAwesome class names (fa-*) to local SVG pack keys
const FA_CLASS_TO_KEY = {
    'fa-dice-d20': 'd20',
    'fa-dice': 'dice',
    'fa-fire': 'fire',
    'fa-snowflake': 'cold',
    'fa-bolt': 'lightning',
    'fa-bolt-lightning': 'lightning',
    'fa-ear-deaf': 'thunder',
    'fa-skull-crossbones': 'poison',
    'fa-biohazard': 'poison',
    'fa-flask': 'acid',
    'fa-skull': 'necrotic',
    'fa-book-skull': 'necrotic',
    'fa-sun': 'radiant',
    'fa-circle-dot': 'force',
    'fa-bullseye': 'force',
    'fa-crosshairs': 'force',
    'fa-location-crosshairs': 'force',
    'fa-droplet': 'slashing',
    'fa-droplet-slash': 'slashing',
    'fa-trowel': 'piercing',
    'fa-gavel': 'bludgeoning',
    'fa-heart': 'healing',
    'fa-heart-pulse': 'healing',
    'fa-heart-crack': 'necrotic',
    'fa-shield-heart': 'temphp',
    'fa-arrow-down': 'arrow-down',
    'fa-circle-down': 'arrow-down',
    'fa-arrow-left': 'arrow-left',
    'fa-arrow-right': 'arrow-right',
    'fa-arrow-right-to-bracket': 'arrow-right',
    'fa-right-to-bracket': 'arrow-right',
    'fa-right-from-bracket': 'arrow-left',
    'fa-arrow-up': 'arrow-up',
    'fa-circle-up': 'arrow-up',
    'fa-circle-arrow-up': 'arrow-up',
    'fa-backpack': 'backpack',
    'fa-briefcase': 'backpack',
    'fa-bars': 'bars',
    'fa-book': 'book',
    'fa-book-atlas': 'book',
    'fa-book-bookmark': 'book',
    'fa-book-journal-whills': 'book',
    'fa-book-medical': 'book',
    'fa-book-open': 'book',
    'fa-bookmark': 'book',
    'fa-check': 'check',
    'fa-check-circle': 'check',
    'fa-circle-check': 'check',
    'fa-check-double': 'check',
    'fa-square-check': 'check',
    'fa-chevron-down': 'chevron-down',
    'fa-angle-down': 'chevron-down',
    'fa-angles-down': 'chevron-down',
    'fa-chevron-left': 'chevron-left',
    'fa-chevron-right': 'chevron-right',
    'fa-chevron-up': 'chevron-up',
    'fa-angle-up': 'chevron-up',
    'fa-angles-up': 'chevron-up',
    'fa-circle': 'circle',
    'fa-clock': 'clock',
    'fa-hourglass-half': 'clock',
    'fa-stopwatch': 'clock',
    'fa-cloud-sun': 'cloud',
    'fa-cloud-bolt': 'lightning',
    'fa-cloud-showers-heavy': 'cloud',
    'fa-cloud-arrow-down': 'download',
    'fa-cloud-arrow-up': 'upload',
    'fa-coins': 'coins',
    'fa-sack-dollar': 'coins',
    'fa-comment-dots': 'comments',
    'fa-comments': 'comments',
    'fa-copy': 'copy',
    'fa-clone': 'copy',
    'fa-crown': 'crown',
    'fa-award': 'crown',
    'fa-trophy': 'crown',
    'fa-door-closed': 'door',
    'fa-door-open': 'door',
    'fa-archway': 'door',
    'fa-dungeon': 'door',
    'fa-download': 'download',
    'fa-file-import': 'download',
    'fa-dragon': 'dragon',
    'fa-pen': 'edit',
    'fa-pen-to-square': 'edit',
    'fa-pencil': 'edit',
    'fa-signature': 'edit',
    'fa-eye': 'eye',
    'fa-eye-low-vision': 'eye',
    'fa-arrows-to-eye': 'eye',
    'fa-eye-slash': 'eye-slash',
    'fa-filter': 'filter',
    'fa-filter-circle-xmark': 'filter',
    'fa-folder': 'folder',
    'fa-folder-open': 'folder',
    'fa-folder-plus': 'folder',
    'fa-folder-minus': 'folder',
    'fa-folder-tree': 'folder',
    'fa-folder-arrow-up': 'folder',
    'fa-box-archive': 'folder',
    'fa-gear': 'gear',
    'fa-gears': 'gear',
    'fa-cog': 'gear',
    'fa-wrench': 'gear',
    'fa-toolbox': 'gear',
    'fa-ghost': 'ghost',
    'fa-border-all': 'grid',
    'fa-grip': 'grid',
    'fa-table-cells-large': 'grid',
    'fa-shapes': 'grid',
    'fa-cube': 'grid',
    'fa-image': 'image',
    'fa-images': 'image',
    'fa-photo-film': 'image',
    'fa-circle-info': 'info',
    'fa-circle-question': 'info',
    'fa-key': 'key',
    'fa-layer-group': 'layers',
    'fa-leaf': 'leaf',
    'fa-clover': 'leaf',
    'fa-lightbulb': 'lightbulb',
    'fa-link': 'link',
    'fa-list': 'list',
    'fa-list-check': 'list',
    'fa-list-ol': 'list',
    'fa-list-ul': 'list',
    'fa-table-list': 'list',
    'fa-lock': 'lock',
    'fa-lock-open': 'lock-open',
    'fa-unlock': 'lock-open',
    'fa-map': 'map',
    'fa-map-location-dot': 'map',
    'fa-mountain': 'map',
    'fa-mountain-sun': 'map',
    'fa-campground': 'map',
    'fa-minus': 'minus',
    'fa-pause': 'pause',
    'fa-play': 'play',
    'fa-circle-play': 'play',
    'fa-plus': 'plus',
    'fa-circle-plus': 'plus',
    'fa-arrows-rotate': 'refresh',
    'fa-rotate': 'refresh',
    'fa-rotate-left': 'refresh',
    'fa-rotate-right': 'refresh',
    'fa-sync': 'refresh',
    'fa-ruler': 'ruler',
    'fa-ruler-combined': 'ruler',
    'fa-floppy-disk': 'save',
    'fa-save': 'save',
    'fa-scroll': 'scroll',
    'fa-file-lines': 'scroll',
    'fa-note-sticky': 'scroll',
    'fa-magnifying-glass': 'search',
    'fa-magnifying-glass-minus': 'search',
    'fa-magnifying-glass-plus': 'search',
    'fa-search': 'search',
    'fa-shield': 'shield',
    'fa-shield-halved': 'shield',
    'fa-sliders': 'sliders',
    'fa-star': 'star',
    'fa-star-half-stroke': 'star',
    'fa-sparkles': 'star',
    'fa-swords': 'swords',
    'fa-hand-fist': 'swords',
    'fa-burst': 'swords',
    'fa-trash': 'trash',
    'fa-trash-can': 'trash',
    'fa-eraser': 'trash',
    'fa-upload': 'upload',
    'fa-file-arrow-up': 'upload',
    'fa-file-export': 'upload',
    'fa-arrow-up-from-bracket': 'upload',
    'fa-user': 'user',
    'fa-circle-user': 'user',
    'fa-id-card': 'user',
    'fa-address-card': 'user',
    'fa-user-ninja': 'user',
    'fa-user-secret': 'user',
    'fa-user-shield': 'user',
    'fa-users': 'users',
    'fa-user-group': 'users',
    'fa-people-group': 'users',
    'fa-people-arrows': 'users',
    'fa-users-gear': 'users',
    'fa-users-rays': 'users',
    'fa-wand-magic': 'wand',
    'fa-wand-magic-sparkles': 'wand',
    'fa-wand-sparkles': 'wand',
    'fa-hat-wizard': 'wand',
    'fa-hand-sparkles': 'wand',
    'fa-triangle-exclamation': 'warning',
    'fa-circle-exclamation': 'warning',
    'fa-ban': 'warning',
    'fa-xmark': 'xmark',
    'fa-times': 'xmark',
    'fa-circle-xmark': 'xmark',
    'fa-paintbrush': 'paintbrush',
    'fa-paint-brush': 'paintbrush',
    'fa-palette': 'paintbrush',
    'fa-fill-drip': 'paintbrush',
    'fa-mouse-pointer': 'pointer',
    'fa-hand-pointer': 'pointer',
    'fa-hand': 'hand',
    'fa-hand-holding': 'hand',
    'fa-handshake': 'hand',
    'fa-draw-polygon': 'polygon',
    'fa-circle-nodes': 'polygon',
    'fa-crop': 'crop',
    'fa-magnet': 'magnet',
    'fa-slash': 'slash',
    'fa-expand': 'expand',
    'fa-window-maximize': 'expand',
    'fa-compress': 'compress',
    'fa-arrow-down-left-and-arrow-up-right-to-center': 'compress',
    'fa-arrows-up-down-left-right': 'move',
    'fa-arrows-up-down': 'move',
    'fa-arrows-left-right': 'move',
    'fa-spinner': 'spinner',
    'fa-circle-notch': 'spinner',
    'fa-arrows-spin': 'spinner',
    'fa-grip-vertical': 'grip',
    'fa-grip-lines-vertical': 'grip',
    'fa-sort': 'sort',
    'fa-arrow-down-a-z': 'sort',
    'fa-arrow-up-z-a': 'sort',
    'fa-arrow-up-a-z': 'sort',
    'fa-arrow-down-1-9': 'sort',
    'fa-arrow-up-9-1': 'sort',
    'fa-arrow-down-short-wide': 'sort',
    'fa-arrow-up-wide-short': 'sort',
    'fa-arrow-down-wide-short': 'sort',
    'fa-arrow-up-short-wide': 'sort',
    'fa-arrow-trend-up': 'chart',
    'fa-square': 'square',
    'fa-square-full': 'square',
    'fa-font': 'font',
    'fa-text-height': 'font',
    'fa-arrow-up-right-from-square': 'external-link',
    'fa-ellipsis-vertical': 'ellipsis',
    'fa-chart-simple': 'chart',
    'fa-repeat': 'repeat',
    'fa-shuffle': 'shuffle',
    'fa-forward-step': 'forward',
    'fa-infinity': 'infinity',
    'fa-graduation-cap': 'graduation-cap',
    'fa-ring': 'ring',
    'fa-brain': 'brain',
    'fa-paw': 'paw',
    'fa-gem': 'gem',
    'fa-scale-balanced': 'scale',
    'fa-feather': 'feather',
    'fa-feather-pointed': 'feather',
    'fa-masks-theater': 'mask',
    'fa-mask': 'mask',
    'fa-moon': 'moon',
    'fa-mug-hot': 'rest',
    'fa-bed': 'rest',
    'fa-pizza-slice': 'rest',
    'fa-shoe-prints': 'movement',
    'fa-person-running': 'movement',
    'fa-person-walking': 'movement',
    'fa-person-falling': 'movement',
    'fa-street-view': 'movement',
    'fa-person-arrow-up-from-line': 'movement',
    'fa-weight-hanging': 'weight',
    'fa-sack-xmark': 'weight',
    'fa-dna': 'dna',
    'fa-calculator': 'calculator',
    'fa-tower-broadcast': 'broadcast',
    'fa-bullhorn': 'broadcast',
    'fa-tv': 'display',
    'fa-display': 'display',
    'fa-desktop': 'display',
    'fa-mobile-screen-button': 'mobile',
    'fa-server': 'server',
    'fa-network-wired': 'server',
    'fa-database': 'server',
    'fa-film': 'film',
    'fa-youtube': 'film',
    'fa-paper-plane': 'paper-plane',
    'fa-battery-empty': 'battery',
    'fa-language': 'language',
    'fa-face-angry': 'warning'
};

function resolveIconSvgUrl(packId, key) {
    const relPath = `img/icons/${packId}/${key}.svg`;
    if (typeof document !== 'undefined' && document.baseURI) {
        try {
            return new URL(relPath, document.baseURI).href;
        } catch (e) {
            return relPath;
        }
    }
    return relPath;
}

let iconMutationObserver = null;
let iconRefreshQueued = false;
let isRefreshingIcons = false;
const pendingIconNodes = new Set();

function findMappedIconKey(el) {
    if (!el || !el.classList) return null;
    for (const cls of el.classList) {
        const mappedKey = FA_CLASS_TO_KEY[cls];
        if (mappedKey) return mappedKey;
    }
    return null;
}

function flushPendingIconNodes() {
    if (typeof document === 'undefined' || isRefreshingIcons || pendingIconNodes.size === 0) {
        pendingIconNodes.clear();
        return;
    }
    const pack = getIconPack();
    if (pack === 'fontawesome') {
        pendingIconNodes.clear();
        return;
    }
    isRefreshingIcons = true;
    try {
        const nodesToProcess = Array.from(pendingIconNodes);
        pendingIconNodes.clear();
        const seen = new Set();
        const processIconEl = (el) => {
            if (!el || seen.has(el) || !el.isConnected) return;
            if (el.closest?.('#config-icon-pack-select')) return;
            seen.add(el);
            if (!el.dataset.vttIcon) {
                const mappedKey = findMappedIconKey(el);
                if (mappedKey) {
                    el.dataset.vttIcon = mappedKey;
                    el.dataset.vttFa = el.className;
                }
            }
            applyIconPackToElement(el, pack);
        };

        for (const node of nodesToProcess) {
            if (!node || !node.isConnected) continue;
            if (node.matches?.('i[class*="fa-"], [data-vtt-icon]')) {
                processIconEl(node);
            }
            node.querySelectorAll?.('i[class*="fa-"]:not([data-vtt-icon]), [data-vtt-icon]').forEach(processIconEl);
        }
    } finally {
        if (iconMutationObserver) {
            iconMutationObserver.takeRecords();
        }
        isRefreshingIcons = false;
    }
}

function ensureIconMutationObserver(pack) {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    if (pack === 'fontawesome') {
        if (iconMutationObserver) {
            iconMutationObserver.disconnect();
            iconMutationObserver = null;
        }
        pendingIconNodes.clear();
        return;
    }
    if (iconMutationObserver || !document.body) return;
    iconMutationObserver = new MutationObserver((mutations) => {
        if (isRefreshingIcons) return;
        let hasPending = false;
        for (const m of mutations) {
            if (m.type === 'attributes' && m.target && m.target.nodeType === 1) {
                const target = m.target;
                if (target.closest?.('#config-icon-pack-select')) continue;
                const mappedKey = findMappedIconKey(target);
                if (
                    mappedKey &&
                    (!target.classList.contains('vtt-pack-icon') || target.dataset.vttIcon !== mappedKey)
                ) {
                    target.dataset.vttIcon = mappedKey;
                    target.dataset.vttFa = target.className;
                    pendingIconNodes.add(target);
                    hasPending = true;
                }
                continue;
            }
            for (const node of m.addedNodes) {
                if (
                    node.nodeType === 1 &&
                    (node.matches?.('i[class*="fa-"], [data-vtt-icon]') ||
                        node.querySelector?.('i[class*="fa-"], [data-vtt-icon]'))
                ) {
                    pendingIconNodes.add(node);
                    hasPending = true;
                }
            }
        }
        if (!hasPending || iconRefreshQueued) return;
        iconRefreshQueued = true;
        setTimeout(() => {
            iconRefreshQueued = false;
            flushPendingIconNodes();
        }, 0);
    });
    iconMutationObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class']
    });
}

export function getDamageIconKey(rawType) {
    const norm = (rawType || '').trim().toLowerCase();
    if (norm === 'temp hp' || norm === 'temporary hit points' || norm === 'temphp') return 'temphp';
    if (norm === 'heal' || norm === 'healing') return 'healing';
    if (FA_ICON_CLASSES[norm]) return norm;
    return 'slashing';
}

export function getIconPack() {
    if (typeof localStorage === 'undefined') return DEFAULT_ICON_PACK;
    const saved = localStorage.getItem(ICON_PACK_STORAGE_KEY);
    return saved && ICON_PACKS[saved] ? saved : DEFAULT_ICON_PACK;
}

export function setIconPack(packId) {
    const valid = ICON_PACKS[packId] ? packId : DEFAULT_ICON_PACK;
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
    const url = resolveIconSvgUrl(validPack, safeKey);
    return `<span class="${cls}" data-vtt-icon="${safeKey}" data-vtt-pack="${validPack}" data-vtt-fa="${faClass}" style="--vtt-icon-url: url('${url}');${combinedStyle ? ` ${combinedStyle}` : ''}"${titleAttr} aria-hidden="true"></span>`;
}

const FA_STYLE_PREFIX_SET = new Set(['fa', 'fas', 'far', 'fab', 'fal', 'fad', 'vtt-pack-icon']);
const FA_PRESERVE_MODIFIERS = new Set([
    'fa-spin',
    'fa-pulse',
    'fa-fw',
    'fa-xs',
    'fa-sm',
    'fa-lg',
    'fa-2x',
    'fa-3x',
    'fa-xl'
]);

function applyIconPackToElement(el, pack) {
    const key = el.dataset?.vttIcon;
    if (!key || !FA_ICON_CLASSES[key]) return;
    const isPackEl = el.classList.contains('vtt-pack-icon');
    if (pack === 'fontawesome' && !isPackEl) return;

    const safeKey = FA_ICON_CLASSES[key] ? key : 'slashing';
    const expectedUrl = pack === 'fontawesome' ? '' : `url('${resolveIconSvgUrl(pack, safeKey)}')`;
    if (
        pack !== 'fontawesome' &&
        isPackEl &&
        el.dataset.vttPack === pack &&
        el.style?.getPropertyValue('--vtt-icon-url') === expectedUrl
    ) {
        return;
    }

    if (pack === 'fontawesome') {
        const faClasses = (el.dataset.vttFa || FA_ICON_CLASSES[safeKey]).split(/\s+/).filter(Boolean);
        const extraClasses = Array.from(el.classList).filter(
            (c) => !FA_STYLE_PREFIX_SET.has(c) && !c.startsWith('fa-')
        );
        el.className = Array.from(new Set([...faClasses, ...extraClasses])).join(' ');
        el.style.removeProperty('--vtt-icon-url');
        delete el.dataset.vttPack;
        return;
    }

    if (!el.dataset.vttFa) {
        el.dataset.vttFa = el.className;
    }
    const keptClasses = Array.from(el.classList).filter(
        (c) => !FA_STYLE_PREFIX_SET.has(c) && (!c.startsWith('fa-') || FA_PRESERVE_MODIFIERS.has(c))
    );
    el.className = Array.from(new Set(['vtt-pack-icon', ...keptClasses])).join(' ');
    el.dataset.vttPack = pack;
    el.style.setProperty('--vtt-icon-url', expectedUrl);
}

export function refreshDomIconPack() {
    if (typeof document === 'undefined' || isRefreshingIcons) return;
    isRefreshingIcons = true;
    try {
        const pack = getIconPack();
        document.documentElement.dataset.iconPack = pack;
        ensureIconMutationObserver(pack);

        // Tag untracked FontAwesome icons across the DOM so they switch live too
        if (pack !== 'fontawesome') {
            document.querySelectorAll('i[class*="fa-"]:not([data-vtt-icon])').forEach((el) => {
                if (el.closest('#config-icon-pack-select')) return;
                const mappedKey = findMappedIconKey(el);
                if (mappedKey) {
                    el.dataset.vttIcon = mappedKey;
                    el.dataset.vttFa = el.className;
                }
            });
        }

        document.querySelectorAll('[data-vtt-icon]').forEach((el) => {
            applyIconPackToElement(el, pack);
        });
    } finally {
        if (iconMutationObserver) {
            iconMutationObserver.takeRecords();
        }
        isRefreshingIcons = false;
    }
}
