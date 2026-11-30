import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { VttEventBus } from '../vtt/js/vtt-event-bus.js';
import { showToast, initToastSystem, normalizeToastPayload } from '../vtt/js/vtt-toast.js';

function createMockDom({ withBody = true } = {}) {
    const elementsById = new Map();
    const docListeners = new Map();

    const makeElement = (tagName) => {
        const el = {
            tagName: tagName.toUpperCase(),
            id: '',
            className: '',
            textContent: '',
            dataset: {},
            attributes: new Map(),
            children: [],
            parentNode: null,
            listeners: new Map(),
            classList: {
                add(...cls) {
                    const set = new Set(el.className.split(/\s+/).filter(Boolean));
                    cls.forEach((c) => set.add(c));
                    el.className = Array.from(set).join(' ');
                },
                contains(c) {
                    return el.className.split(/\s+/).includes(c);
                }
            },
            setAttribute(k, v) {
                el.attributes.set(k, String(v));
            },
            getAttribute(k) {
                return el.attributes.get(k) ?? null;
            },
            addEventListener(type, fn) {
                if (!el.listeners.has(type)) el.listeners.set(type, []);
                el.listeners.get(type).push(fn);
            },
            click() {
                for (const fn of el.listeners.get('click') || []) fn();
            },
            appendChild(child) {
                child.parentNode = el;
                el.children.push(child);
                if (child.id) elementsById.set(child.id, child);
                return child;
            },
            removeChild(child) {
                const idx = el.children.indexOf(child);
                if (idx !== -1) el.children.splice(idx, 1);
                child.parentNode = null;
                if (child.id) elementsById.delete(child.id);
                return child;
            }
        };
        return el;
    };

    const body = withBody ? makeElement('body') : null;
    const documentMock = {
        body,
        createElement: makeElement,
        getElementById(id) {
            return elementsById.get(id) || null;
        },
        addEventListener(type, fn) {
            if (!docListeners.has(type)) docListeners.set(type, []);
            docListeners.get(type).push(fn);
        },
        dispatchEvent(type) {
            for (const fn of docListeners.get(type) || []) fn();
            docListeners.delete(type);
        }
    };

    return { documentMock, makeElement };
}

test('normalizeToastPayload handles strings, objects, aliases, and invalid inputs', () => {
    assert.deepEqual(normalizeToastPayload('Saved!', 'ok', 2000), {
        msg: 'Saved!',
        type: 'success',
        duration: 2000
    });
    assert.deepEqual(normalizeToastPayload({ content: 'Oops', type: 'danger' }), {
        msg: 'Oops',
        type: 'error',
        duration: 3500
    });
    assert.deepEqual(normalizeToastPayload({ message: 'Heads up', type: 'warn', duration: 0 }), {
        msg: 'Heads up',
        type: 'warning',
        duration: 0
    });
    assert.equal(normalizeToastPayload('   '), null);
    assert.equal(normalizeToastPayload(null), null);
});

test('initToastSystem is idempotent and delivers eventBus, window.showToast, and VTT.toast without duplicates', () => {
    const prevDocument = globalThis.document;
    const { documentMock } = createMockDom({ withBody: true });
    globalThis.document = documentMock;

    try {
        const bus = new VttEventBus();
        const mockWindow = { VTT: {} };

        // Call initToastSystem twice on the same bus to verify duplicate subscription prevention
        initToastSystem({ vtt: mockWindow.VTT, eventBus: bus, globalObj: mockWindow });
        initToastSystem({ vtt: mockWindow.VTT, eventBus: bus, globalObj: mockWindow });

        assert.equal(bus.listenerCount('toast:show'), 1);
        assert.equal(typeof mockWindow.showToast, 'function');
        assert.equal(typeof mockWindow.VTT.toast, 'function');

        bus.emit('toast:show', { msg: 'From bus', type: 'info', duration: 0 });
        mockWindow.showToast('From showToast', 'success', 0);
        mockWindow.VTT.toast('<img src=x onerror=alert(1)>', 'danger', 0);

        const container = documentMock.getElementById('vtt-toast-container');
        assert.ok(container, 'toast container should be created');
        assert.equal(container.children.length, 3);
        assert.equal(container.children[0].children[1].textContent, 'From bus');
        assert.equal(container.children[1].classList.contains('vtt-toast--success'), true);
        assert.equal(container.children[2].classList.contains('vtt-toast--error'), true);
        // XSS payload is rendered as plain textContent
        assert.equal(container.children[2].children[1].textContent, '<img src=x onerror=alert(1)>');
    } finally {
        globalThis.document = prevDocument;
    }
});

test('showToast queues safely before document.body exists and flushes on DOMContentLoaded', () => {
    const prevDocument = globalThis.document;
    const { documentMock, makeElement } = createMockDom({ withBody: false });
    globalThis.document = documentMock;

    try {
        const res = showToast('Early boot toast', 'warning', 0);
        assert.equal(res, null);

        documentMock.body = makeElement('body');
        documentMock.dispatchEvent('DOMContentLoaded');

        const container = documentMock.getElementById('vtt-toast-container');
        assert.ok(container, 'toast container should flush after DOMContentLoaded');
        assert.equal(container.children.length, 1);
        assert.equal(container.children[0].children[1].textContent, 'Early boot toast');
    } finally {
        globalThis.document = prevDocument;
    }
});

test('toast stack caps at 5 visible toasts and cleans up DOM on close click', async () => {
    const prevDocument = globalThis.document;
    const { documentMock } = createMockDom({ withBody: true });
    globalThis.document = documentMock;

    try {
        for (let i = 1; i <= 7; i += 1) {
            showToast(`Toast ${i}`, 'info', 0);
        }
        const container = documentMock.getElementById('vtt-toast-container');
        const active = container.children.filter((el) => el.dataset.dismissed !== '1');
        assert.equal(active.length, 5);

        // Dismiss newest via close button
        const newest = active[active.length - 1];
        const closeBtn = newest.children[2];
        closeBtn.click();
        assert.equal(newest.dataset.dismissed, '1');
        assert.equal(newest.classList.contains('fade-out'), true);

        // Wait for fade-out removal timer (260ms)
        await new Promise((r) => setTimeout(r, 300));
        assert.equal(container.children.includes(newest), false);
    } finally {
        globalThis.document = prevDocument;
    }
});

test('Dashboard CSS defines missing form/button/visibility classes and consolidates duplicates', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'electron/ui/dashboard.css'), 'utf8');

    assert.match(css, /\.form-control\s*\{/);
    assert.match(css, /\.form-select\s*\{/);
    assert.match(css, /\.btn-primary-hover:hover:not\(:disabled\)\s*\{/);
    assert.match(css, /\.prep-only,/);
    assert.match(css, /body\.web-prep-mode \.prep-only:not\(\.vtt-hidden\)/);

    const securityNoticeMatches = css.match(/^\.online-security-notice\s*\{/gm) || [];
    assert.equal(securityNoticeMatches.length, 1, '.online-security-notice should be defined once');

    const statblockMatches = css.match(/^\.statblock-5e\s*\{/gm) || [];
    assert.equal(statblockMatches.length, 1, '.statblock-5e should be defined once');

    assert.match(css, /\.mode-switch-group \.mode-btn\s*\{/);
});

test('VTT modal layering places .vtt-modal above procedural FX and below submodals', () => {
    const modalsCss = fs.readFileSync(path.resolve(process.cwd(), 'vtt/css/components/modals.css'), 'utf8');
    const hudCss = fs.readFileSync(path.resolve(process.cwd(), 'vtt/css/components/hud.css'), 'utf8');
    const sheetCss = fs.readFileSync(path.resolve(process.cwd(), 'vtt/css/components/player-sheet.css'), 'utf8');

    const modalZ = Number(modalsCss.match(/\.vtt-modal\s*\{[^}]*z-index:\s*(\d+)/s)?.[1]);
    const fxZ = Number(hudCss.match(/\.vtt-procedural-fx-container\s*\{[^}]*z-index:\s*(\d+)/s)?.[1]);
    const submodalZ = Number(sheetCss.match(/\.vtt-sheet-submodal-overlay\s*\{[^}]*z-index:\s*(\d+)/s)?.[1]);

    assert.ok(modalZ > fxZ, `.vtt-modal z-index (${modalZ}) must exceed .vtt-procedural-fx-container (${fxZ})`);
    assert.ok(
        modalZ < submodalZ,
        `.vtt-modal z-index (${modalZ}) must stay below .vtt-sheet-submodal-overlay (${submodalZ})`
    );
    assert.match(modalsCss, /\.vtt-toast-container\s*\{/);
});
