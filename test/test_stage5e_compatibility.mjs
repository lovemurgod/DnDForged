import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { updateConnectionStatus } from '../vtt/js/bootstrap/vtt-session.js';

const rootDir = process.cwd();

test('presentation.css hides actual VTT HUD/sidebar/context-menu IDs instead of stale selectors', () => {
    const css = fs.readFileSync(path.join(rootDir, 'vtt/css/components/presentation.css'), 'utf8');

    assert.doesNotMatch(css, /#sidebar-wrapper\b/);
    assert.doesNotMatch(css, /#token-context-menu\b/);
    assert.match(css, /#vtt-sidebar\b/);
    assert.match(css, /#vtt-token-context-menu\b/);
    assert.match(css, /#vtt-slideout-tabs\b/);
    assert.match(css, /#vtt-save-status-pill\b/);
    assert.match(css, /#vtt-connection-status-pill\b/);
    assert.match(css, /\.floating-tool-panel\b/);
});

test('vtt-presentation.js invokes canvasEngine.handleResize on resize and handles popup blocking', () => {
    const src = fs.readFileSync(path.join(rootDir, 'vtt/js/vtt-presentation.js'), 'utf8');

    assert.match(src, /canvasEngine\?\.handleResize/);
    assert.match(src, /Presentation window was blocked by your browser/);
    assert.match(src, /updateUiState\(false\);\s*return;/);
});

test('vtt-sheet-dock.js and vtt-sheet-popout.js handle popup-blocker rejection and clamp popout size', () => {
    const dockSrc = fs.readFileSync(path.join(rootDir, 'vtt/js/vtt-sheet-dock.js'), 'utf8');
    const popoutSrc = fs.readFileSync(path.join(rootDir, 'vtt/js/vtt-sheet-popout.js'), 'utf8');

    assert.match(dockSrc, /if \(opened !== false\)\s*\{\s*this\.closeTab\(tabKey\);/);
    assert.match(dockSrc, /Popout window was blocked by your browser/);
    assert.match(popoutSrc, /Math\.min\(880,\s*Math\.max\(480,\s*availW - 40\)\)/);
    assert.match(popoutSrc, /Math\.min\(960,\s*Math\.max\(480,\s*availH - 40\)\)/);
});

test('vtt-canvas.js scales canvasHud for HiDPI and exposes handleResize on engine', () => {
    const canvasSrc = fs.readFileSync(path.join(rootDir, 'vtt/js/vtt-canvas.js'), 'utf8');

    assert.match(
        canvasSrc,
        /const dpr = Math\.min\(typeof window !== 'undefined' \? window\.devicePixelRatio \|\| 1 : 1,\s*2\);/
    );
    assert.match(canvasSrc, /ctxHud\.setTransform\(dpr,\s*0,\s*0,\s*dpr,\s*0,\s*0\);/);
    assert.match(canvasSrc, /handleResize:\s*\(\)\s*=>\s*\{/);
});

test('vtt-data-bridge.js clamps sidebar width to viewport and calls vtt.canvasEngine.handleResize', () => {
    const bridgeSrc = fs.readFileSync(path.join(rootDir, 'vtt/js/vtt-data-bridge.js'), 'utf8');

    assert.match(bridgeSrc, /getMaxSidebarWidth/);
    assert.match(bridgeSrc, /vtt\?\.canvasEngine && typeof vtt\.canvasEngine\.handleResize === 'function'/);
    assert.doesNotMatch(bridgeSrc, /vtt\.canvas\.handleResize/);
});

test('updateConnectionStatus renders non-spinning disconnected state with Reload button', () => {
    const prevDocument = globalThis.document;
    const pill = {
        classList: {
            classes: new Set(['vtt-hidden']),
            add: (c) => pill.classList.classes.add(c),
            remove: (c) => pill.classList.classes.delete(c),
            contains: (c) => pill.classList.classes.has(c)
        },
        children: [],
        innerHTML: '',
        replaceChildren: () => {
            pill.children = [];
        },
        appendChild: (c) => {
            pill.children.push(c);
            return c;
        }
    };
    const makeNode = (tag) => ({
        tagName: tag.toUpperCase(),
        className: '',
        textContent: '',
        style: {},
        attrs: new Map(),
        listeners: new Map(),
        setAttribute: function (k, v) {
            this.attrs.set(k, String(v));
        },
        addEventListener: function (t, fn) {
            this.listeners.set(t, fn);
        }
    });

    globalThis.document = {
        getElementById: (id) => (id === 'vtt-connection-status-pill' ? pill : null),
        createElement: makeNode,
        createTextNode: (t) => ({ nodeType: 3, textContent: t })
    };

    try {
        updateConnectionStatus('disconnected', 'Disconnected — Refresh or check host');
        assert.equal(pill.classList.contains('vtt-hidden'), false);
        assert.equal(pill.children[0].className, 'fa-solid fa-triangle-exclamation');
        assert.equal(pill.children[2].textContent, 'Disconnected — Refresh or check host');
        assert.equal(pill.children[3].tagName, 'BUTTON');
        assert.equal(pill.children[3].textContent, 'Reload');
    } finally {
        globalThis.document = prevDocument;
    }
});

test('vtt-themes.js and sheet-boot.js sync theme changes to popouts via BroadcastChannel', () => {
    const themesSrc = fs.readFileSync(path.join(rootDir, 'vtt/js/vtt-themes.js'), 'utf8');
    const sheetBootSrc = fs.readFileSync(path.join(rootDir, 'vtt/js/bootstrap/sheet-boot.js'), 'utf8');

    assert.match(themesSrc, /new BroadcastChannel\('forgedvtt_theme_sync'\)/);
    assert.match(sheetBootSrc, /new BroadcastChannel\('forgedvtt_theme_sync'\)/);
    assert.match(sheetBootSrc, /window\.addEventListener\('storage'/);
});

test('electron/main.js clamps VTT and Presentation windows to workArea and sets VTT minWidth/minHeight', () => {
    const mainSrc = fs.readFileSync(path.join(rootDir, 'electron/main.js'), 'utf8');

    assert.match(mainSrc, /require\('electron'\).*screen/s);
    assert.match(mainSrc, /function getClampedWindowSize/);
    assert.match(mainSrc, /openVTTWindow[\s\S]*minWidth:\s*800,\s*minHeight:\s*600/);
});

test('Dashboard updates footer text dynamically for static-web-mode and web-prep-mode', () => {
    const html = fs.readFileSync(path.join(rootDir, 'electron/ui/index.html'), 'utf8');
    const js = fs.readFileSync(path.join(rootDir, 'electron/ui/dashboard.js'), 'utf8');

    assert.match(html, /id="footer-edition-text"/);
    assert.match(html, /id="footer-transport-wrap"/);
    assert.match(js, /ForgeDVTT Web P2P v1\.5\.0/);
    assert.match(js, /ForgeDVTT Web Prep v1\.5\.0/);
});
