/**
 * vtt-canvas-cursors.js
 * Theme-matched hybrid cursor registry and priority-based cursor resolver
 * for the ForgeDVTT battlemap canvas.
 *
 * Uses official Lucide Icons SVG geometry (MIT License, https://lucide.dev)
 * rendered with a dual-layer contrast halo + theme-tinted stroke so cursors
 * stay crisp over both dark dungeons and bright maps.
 */

const STANDARD_FALLBACKS = {
    default: 'default',
    pointer: 'pointer',
    locked: 'not-allowed',
    grab: 'grab',
    grabbing: 'grabbing',
    ping: 'cell',
    measure: 'crosshair',
    shape: 'crosshair',
    wall: 'crosshair',
    paint: 'crosshair',
    crosshair: 'crosshair',
    eraser: 'cell',
    text: 'text',
    rotate: 'grab',
    'nwse-resize': 'nwse-resize',
    'nesw-resize': 'nesw-resize',
    'ns-resize': 'ns-resize',
    'ew-resize': 'ew-resize'
};

const HOTSPOTS = {
    default: [4, 4],
    pointer: [8, 2],
    locked: [12, 12],
    grab: [12, 12],
    grabbing: [12, 12],
    ping: [12, 12],
    measure: [12, 12],
    shape: [12, 12],
    wall: [12, 12],
    paint: [12, 12],
    crosshair: [12, 12],
    eraser: [6, 19],
    text: [12, 12],
    rotate: [12, 12],
    'nwse-resize': [12, 12],
    'nesw-resize': [12, 12],
    'ns-resize': [12, 12],
    'ew-resize': [12, 12]
};

/**
 * Official Lucide Icons SVG inner elements (24x24 viewBox, MIT License).
 */
export const LUCIDE_ICONS = {
    'mouse-pointer-2':
        '<path d="M4.037 4.688a.495.495 0 0 1 .651-.651l16 6.5a.5.5 0 0 1-.063.947l-6.124 1.58a2 2 0 0 0-1.438 1.435l-1.579 6.126a.5.5 0 0 1-.947.063z" />',
    pointer:
        '<path d="M22 14a8 8 0 0 1-8 8" /><path d="M18 11v-1a2 2 0 0 0-2-2a2 2 0 0 0-2 2" /><path d="M14 10V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v1" /><path d="M10 9.5V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v10" /><path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />',
    hand: '<path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2" /><path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2" /><path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" /><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />',
    grab: '<path d="M18 11.5V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v1.4" /><path d="M14 10V8a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2" /><path d="M10 9.9V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v5" /><path d="M6 14a2 2 0 0 0-2-2a2 2 0 0 0-2 2" /><path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-4a8 8 0 0 1-8-8 2 2 0 1 1 4 0" />',
    lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />',
    crosshair:
        '<circle cx="12" cy="12" r="10" /><line x1="22" x2="18" y1="12" y2="12" /><line x1="6" x2="2" y1="12" y2="12" /><line x1="12" x2="12" y1="6" y2="2" /><line x1="12" x2="12" y1="22" y2="18" />',
    eraser: '<path d="M21 21H8a2 2 0 0 1-1.42-.587l-3.994-3.999a2 2 0 0 1 0-2.828l10-10a2 2 0 0 1 2.829 0l5.999 6a2 2 0 0 1 0 2.828L12.834 21" /><path d="m5.082 11.09 8.828 8.828" />',
    'text-cursor':
        '<path d="M17 22h-1a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4h1" /><path d="M7 22h1a4 4 0 0 0 4-4" /><path d="M7 2h1a4 4 0 0 1 4 4" />',
    'rotate-cw': '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" />',
    'move-diagonal-2': '<path d="M19 13v6h-6" /><path d="M5 11V5h6" /><path d="m5 5 14 14" />',
    'move-diagonal': '<path d="M11 19H5v-6" /><path d="M13 5h6v6" /><path d="M19 5 5 19" />',
    'move-vertical': '<path d="M12 2v20" /><path d="m8 18 4 4 4-4" /><path d="m8 6 4-4 4 4" />',
    'move-horizontal': '<path d="m18 8 4 4-4 4" /><path d="M2 12h20" /><path d="m6 8-4 4 4 4" />',
    hammer: '<path d="m15 12-9.373 9.373a1 1 0 0 1-3.001-3L12 9" /><path d="m18 15 4-4" /><path d="m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172v-.344a2 2 0 0 0-.586-1.414l-1.657-1.657A6 6 0 0 0 12.516 3H9l1.243 1.243A6 6 0 0 1 12 8.485V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5" />',
    leaf: '<path d="M11 20a10 10 0 0010-10 25.9 25.9 0 00-1.04-7.281 1 1 0 00-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0011 20" /><path d="M2 21a5 5 0 012.911-4.544C7.613 15.212 8.351 15.24 11 13" />',
    skull: '<path d="m12.5 17-.5-1-.5 1h1z" /><path d="M15 22a1 1 0 0 0 1-1v-1a2 2 0 0 0 1.56-3.25 8 8 0 1 0-11.12 0A2 2 0 0 0 8 20v1a1 1 0 0 0 1 1z" /><circle cx="15" cy="12" r="1" /><circle cx="9" cy="12" r="1" />',
    sparkles:
        '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" /><path d="M20 2v4" /><path d="M22 4h-4" /><circle cx="4" cy="20" r="2" />',
    flame: '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4" />',
    zap: '<path d="M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z" />',
    feather:
        '<path d="M14.086 18.412A2 2 0 0112.67 19H5v-7.672a2 2 0 01.586-1.414L11.75 3.75a6 6 0 118.49 8.49z" /><path d="M16 8 2 22" /><path d="M17.488 15H9" />',
    waves: '<path d="M2 12q2.5 2 5 0t5 0 5 0 5 0" /><path d="M2 19q2.5 2 5 0t5 0 5 0 5 0" /><path d="M2 5q2.5 2 5 0t5 0 5 0 5 0" />',
    wand: '<path d="M15 4V2" /><path d="M15 16v-2" /><path d="M8 9h2" /><path d="M20 9h2" /><path d="M17.8 11.8 19 13" /><path d="M15 9h.01" /><path d="M17.8 6.2 19 5" /><path d="m3 21 9-9" /><path d="M12.2 6.2 11 5" />',
    snowflake:
        '<path d="m10 20-1.25-2.5L6 18" /><path d="M10 4 8.75 6.5 6 6" /><path d="m14 20 1.25-2.5L18 18" /><path d="m14 4 1.25 2.5L18 6" /><path d="m17 21-3-6h-4" /><path d="m17 3-3 6 1.5 3" /><path d="M2 12h6.5L10 9" /><path d="m20 10-1.5 2 1.5 2" /><path d="M22 12h-6.5L14 15" /><path d="m4 10 1.5 2L4 14" /><path d="m7 21 3-6-1.5-3" /><path d="m7 3 3 6h4" />',
    sun: '<circle cx="12" cy="12" r="4" /><path d="M12 2v2" /><path d="M12 20v2" /><path d="m4.93 4.93 1.41 1.41" /><path d="m17.66 17.66 1.41 1.41" /><path d="M2 12h2" /><path d="M20 12h2" /><path d="m6.34 17.66-1.41 1.41" /><path d="m19.07 4.93-1.41 1.41" />',
    compass:
        '<circle cx="12" cy="12" r="10" /><path d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z" />',
    sprout: '<path d="M14 9.536V7a4 4 0 0 1 4-4h1.5a.5.5 0 0 1 .5.5V5a4 4 0 0 1-4 4 4 4 0 0 0-4 4c0 2 1 3 1 5a5 5 0 0 1-1 3" /><path d="M4 9a5 5 0 0 1 8 4 5 5 0 0 1-8-4" /><path d="M5 21h14" />',
    moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />',
    orbit: '<path d="M20.341 6.484A10 10 0 0 1 10.266 21.85" /><path d="M3.659 17.516A10 10 0 0 1 13.74 2.152" /><circle cx="12" cy="12" r="3" /><circle cx="19" cy="5" r="2" /><circle cx="5" cy="19" r="2" />',
    'flame-kindling':
        '<path d="M12 2c1 3 2.5 3.5 3.5 4.5A5 5 0 0 1 17 10a5 5 0 1 1-10 0c0-.3 0-.6.1-.9a2 2 0 1 0 3.3-2C8 4.5 11 2 12 2Z" /><path d="m5 22 14-4" /><path d="m5 18 14 4" />',
    cpu: '<path d="M12 20v2" /><path d="M12 2v2" /><path d="M17 20v2" /><path d="M17 2v2" /><path d="M2 12h2" /><path d="M2 17h2" /><path d="M2 7h2" /><path d="M20 12h2" /><path d="M20 17h2" /><path d="M20 7h2" /><path d="M7 20v2" /><path d="M7 2v2" /><rect x="4" y="4" width="16" height="16" rx="2" /><rect x="8" y="8" width="8" height="8" rx="1" />',
    stamp: '<path d="M14 13V8.5C14 7 15 7 15 5a3 3 0 0 0-6 0c0 2 1 2 1 3.5V13" /><path d="M20 15.5a2.5 2.5 0 0 0-2.5-2.5h-11A2.5 2.5 0 0 0 4 15.5V17a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1z" /><path d="M5 22h14" />',
    anchor: '<path d="M12 6v16" /><path d="m19 13 2-1a9 9 0 0 1-18 0l2 1" /><path d="M9 11h6" /><circle cx="12" cy="4" r="2" />',
    'flower-2':
        '<path d="M12 5a3 3 0 1 1 3 3m-3-3a3 3 0 1 0-3 3m3-3v1M9 8a3 3 0 1 0 3 3M9 8h1m5 0a3 3 0 1 1-3 3m3-3h-1m-2 3v-1" /><circle cx="12" cy="8" r="2" /><path d="M12 10v12" /><path d="M12 22c4.2 0 7-1.667 7-5-4.2 0-7 1.667-7 5Z" /><path d="M12 22c-4.2 0-7-1.667-7-5 4.2 0 7 1.667 7 5Z" />',
    gem: '<path d="M10.5 3 8 9l4 13 4-13-2.5-6" /><path d="M17 3a2 2 0 0 1 1.6.8l3 4a2 2 0 0 1 .013 2.382l-7.99 10.986a2 2 0 0 1-3.247 0l-7.99-10.986A2 2 0 0 1 2.4 7.8l2.998-3.997A2 2 0 0 1 7 3z" /><path d="M2 9h20" />',
    'sun-medium':
        '<circle cx="12" cy="12" r="4" /><path d="M12 3v1" /><path d="M12 20v1" /><path d="M3 12h1" /><path d="M20 12h1" /><path d="m18.364 5.636-.707.707" /><path d="m6.343 17.657-.707.707" /><path d="m5.636 5.636.707.707" /><path d="m17.657 17.657.707.707" />'
};

/**
 * 11 theme palettes + Lucide badge/ping pairings.
 */
export const THEME_CURSOR_PROFILES = {
    classic: {
        fill: '#161b22',
        accent: '#d4af37',
        trim: '#fff3cd',
        outline: '#07090d',
        badgeIcon: 'hammer',
        pingIcon: 'compass'
    },
    jungle: {
        fill: '#122316',
        accent: '#00e676',
        trim: '#a7f3d0',
        outline: '#050d07',
        badgeIcon: 'leaf',
        pingIcon: 'sprout'
    },
    gothic: {
        fill: '#181320',
        accent: '#e53935',
        trim: '#f3e8ff',
        outline: '#07050a',
        badgeIcon: 'skull',
        pingIcon: 'moon'
    },
    celestial: {
        fill: '#0f1730',
        accent: '#00e5ff',
        trim: '#ffd700',
        outline: '#040712',
        badgeIcon: 'sparkles',
        pingIcon: 'orbit'
    },
    hellscape: {
        fill: '#22110c',
        accent: '#ff5722',
        trim: '#ffc107',
        outline: '#0a0402',
        badgeIcon: 'flame',
        pingIcon: 'flame-kindling'
    },
    cyberpunk: {
        fill: '#160f30',
        accent: '#ff007f',
        trim: '#00f0ff',
        outline: '#070412',
        badgeIcon: 'zap',
        pingIcon: 'cpu'
    },
    parchment: {
        fill: '#2c231a',
        accent: '#d4af37',
        trim: '#f5ebd6',
        outline: '#120d08',
        badgeIcon: 'feather',
        pingIcon: 'stamp'
    },
    abyssal: {
        fill: '#081d2a',
        accent: '#00b4d8',
        trim: '#72efdd',
        outline: '#020a10',
        badgeIcon: 'waves',
        pingIcon: 'anchor'
    },
    feywild: {
        fill: '#221235',
        accent: '#f06292',
        trim: '#80deea',
        outline: '#0d0617',
        badgeIcon: 'wand',
        badgeFlipX: true,
        pingIcon: 'flower-2'
    },
    frostpeak: {
        fill: '#10222f',
        accent: '#48cae4',
        trim: '#e0f7fa',
        outline: '#050d14',
        badgeIcon: 'snowflake',
        pingIcon: 'gem'
    },
    solaris: {
        fill: '#2b1f0a',
        accent: '#ffb703',
        trim: '#fff3cd',
        outline: '#120c03',
        badgeIcon: 'sun',
        pingIcon: 'sun-medium'
    }
};

const PRECISION_ICON_MAP = {
    eraser: 'eraser',
    text: 'text-cursor',
    rotate: 'rotate-cw',
    'nwse-resize': 'move-diagonal-2',
    'nesw-resize': 'move-diagonal',
    'ns-resize': 'move-vertical',
    'ew-resize': 'move-horizontal',
    measure: 'crosshair',
    shape: 'crosshair',
    wall: 'crosshair',
    paint: 'crosshair',
    crosshair: 'crosshair'
};

const cursorCache = new Map();
let activeThemeId = 'classic';

function encodeSvgCursor(svgBody, key) {
    const [hx, hy] = HOTSPOTS[key] || [12, 12];
    const fallback = STANDARD_FALLBACKS[key] || 'default';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${svgBody}</svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hx} ${hy}, ${fallback}`;
}

function renderLucideDualLayer(
    iconSvg,
    { fill, stroke, outline, strokeWidth = 2, haloWidth = 4.2, fillOpacity = 0.28 }
) {
    return (
        `<g fill="${fill}" fill-opacity="${fillOpacity}" stroke="${outline}" stroke-width="${haloWidth}" stroke-linecap="round" stroke-linejoin="round">${iconSvg}</g>` +
        `<g fill="none" stroke="${stroke}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${iconSvg}</g>`
    );
}

function buildThemeSvgBody(profile, key) {
    const { fill, accent, trim, outline, badgeIcon, badgeFlipX, pingIcon } = profile;

    switch (key) {
        case 'default': {
            const pointerLayer = renderLucideDualLayer(LUCIDE_ICONS['mouse-pointer-2'], {
                fill,
                stroke: accent,
                outline,
                strokeWidth: 1.9,
                haloWidth: 4.2,
                fillOpacity: 0.88
            });
            const badgeInner = renderLucideDualLayer(LUCIDE_ICONS[badgeIcon], {
                fill,
                stroke: trim,
                outline,
                strokeWidth: 2.4,
                haloWidth: 5,
                fillOpacity: 0.65
            });
            const badgeContent = badgeFlipX
                ? `<g transform="translate(24,0) scale(-1,1)">${badgeInner}</g>`
                : badgeInner;
            return `${pointerLayer}<g transform="translate(13,13) scale(0.42)">${badgeContent}</g>`;
        }

        case 'pointer':
            return renderLucideDualLayer(LUCIDE_ICONS.pointer, {
                fill,
                stroke: accent,
                outline,
                fillOpacity: 0.78
            });

        case 'grab':
            return renderLucideDualLayer(LUCIDE_ICONS.hand, {
                fill,
                stroke: accent,
                outline,
                fillOpacity: 0.78
            });

        case 'grabbing':
            return renderLucideDualLayer(LUCIDE_ICONS.grab, {
                fill,
                stroke: accent,
                outline,
                fillOpacity: 0.85
            });

        case 'locked':
            return renderLucideDualLayer(LUCIDE_ICONS.lock, {
                fill,
                stroke: '#e53935',
                outline,
                fillOpacity: 0.85
            });

        case 'ping':
            return renderLucideDualLayer(LUCIDE_ICONS[pingIcon], {
                fill,
                stroke: accent,
                outline,
                fillOpacity: 0.3
            });

        default: {
            const iconName = PRECISION_ICON_MAP[key] || 'crosshair';
            return renderLucideDualLayer(LUCIDE_ICONS[iconName], {
                fill,
                stroke: accent,
                outline,
                strokeWidth: 1.9,
                haloWidth: 4.1,
                fillOpacity: key === 'eraser' ? 0.5 : 0.2
            });
        }
    }
}

export function areThemedCursorsEnabled() {
    try {
        if (typeof localStorage !== 'undefined') {
            return localStorage.getItem('vtt_themed_cursors') !== 'false';
        }
    } catch (_) {}
    return true;
}

export function getActiveCursorTheme() {
    try {
        if (typeof document !== 'undefined') {
            const attr = document.documentElement?.getAttribute('data-theme');
            if (attr && THEME_CURSOR_PROFILES[attr]) return attr;
        }
    } catch (_) {}
    return activeThemeId;
}

export function setActiveCursorTheme(themeId) {
    activeThemeId = THEME_CURSOR_PROFILES[themeId] ? themeId : 'classic';
    return activeThemeId;
}

export function getCursorCssValue(cursorKey, themeId = getActiveCursorTheme(), themed = areThemedCursorsEnabled()) {
    const key = STANDARD_FALLBACKS[cursorKey] ? cursorKey : 'default';
    if (!themed) {
        return STANDARD_FALLBACKS[key];
    }

    const resolvedTheme = THEME_CURSOR_PROFILES[themeId] ? themeId : 'classic';
    const cacheKey = `${resolvedTheme}:${key}`;
    if (cursorCache.has(cacheKey)) {
        return cursorCache.get(cacheKey);
    }

    const profile = THEME_CURSOR_PROFILES[resolvedTheme];
    const svgBody = buildThemeSvgBody(profile, key);
    const value = encodeSvgCursor(svgBody, key);
    cursorCache.set(cacheKey, value);
    return value;
}

/**
 * Priority-based cursor resolver.
 * Evaluates transient drags/pans > Spacebar > interactive hover > active tool > default.
 */
export function resolveCanvasCursor(state = {}) {
    if (state.isPanning || state.isRotating) {
        return 'grabbing';
    }
    if (state.activeResizeCursor) {
        return state.activeResizeCursor;
    }
    if (state.isSpacePressed) {
        return 'grab';
    }
    if (state.hoveredDoorLocked) {
        return 'locked';
    }
    if (state.hoveredRotateHandle) {
        return 'grab';
    }
    if (state.hoveredResizeCursor) {
        return state.hoveredResizeCursor;
    }
    if (state.hoveredInteractive) {
        return 'pointer';
    }

    const tool = state.activeTool || 'select';
    if (tool === 'measure') return 'measure';
    if (tool === 'shape') return 'shape';
    if (tool === 'ping') return 'ping';
    if (tool === 'wall' || tool === 'lighting') return 'wall';
    if (tool === 'maptools' || tool === 'map-tools') return 'crosshair';
    if (tool === 'paint') {
        if (state.paintSubTool === 'text') return 'text';
        if (state.paintSubTool === 'eraser') return 'eraser';
        return 'paint';
    }

    return 'default';
}

/**
 * Applies the resolved cursor to canvas elements without redundant style writes.
 */
export function applyCanvasCursor(cursorKey, elements = [], options = {}) {
    const themed = options.themed !== undefined ? options.themed : areThemedCursorsEnabled();
    const themeId = options.themeId || getActiveCursorTheme();
    const cssValue = getCursorCssValue(cursorKey, themeId, themed);
    const tag = `${themeId}:${themed ? 'themed' : 'std'}:${cursorKey}`;

    const list = Array.isArray(elements) ? elements : [elements];
    for (const el of list) {
        if (!el || !el.style) continue;
        if (el.dataset && el.dataset.vttCursor === tag) continue;
        el.style.cursor = cssValue;
        if (el.dataset) {
            el.dataset.vttCursor = tag;
        }
    }
    return cssValue;
}
