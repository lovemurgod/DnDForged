import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
    ensureDialogSemantics,
    activateModalA11y,
    deactivateModalA11y,
    handleModalTabTrap,
    updateBackgroundInert,
    syncBackgroundInert
} from '../vtt/js/vtt-a11y-modal.js';

function createMockModalDom() {
    let activeElement = null;
    const makeEl = (tag, { id = '', classes = [], attrs = {} } = {}) => {
        const attrMap = new Map(Object.entries(attrs));
        const el = {
            tagName: tag.toUpperCase(),
            id,
            disabled: false,
            isConnected: true,
            style: {},
            children: [],
            parentNode: null,
            classList: {
                contains: (c) => classes.includes(c),
                add: (...c) => classes.push(...c),
                remove: (c) => {
                    const i = classes.indexOf(c);
                    if (i !== -1) classes.splice(i, 1);
                }
            },
            setAttribute: (k, v) => attrMap.set(k, String(v)),
            getAttribute: (k) => attrMap.get(k) ?? null,
            hasAttribute: (k) => attrMap.has(k),
            focus: () => {
                activeElement = el;
            },
            contains: (other) => {
                if (other === el) return true;
                return el.children.some((c) => c.contains(other));
            },
            closest: (sel) => {
                if (sel === '.vtt-hidden' && classes.includes('vtt-hidden')) return el;
                return null;
            },
            querySelector: (sel) => el.querySelectorAll(sel)[0] || null,
            querySelectorAll: (sel) => {
                const res = [];
                const visit = (node) => {
                    for (const child of node.children) {
                        const isHeading = sel.includes('h3') && child.tagName === 'H3';
                        const isBtn = sel.includes('button') && child.tagName === 'BUTTON' && !child.disabled;
                        const isInput = sel.includes('input') && child.tagName === 'INPUT' && !child.disabled;
                        if (isHeading || isBtn || isInput) res.push(child);
                        visit(child);
                    }
                };
                visit(el);
                return res;
            },
            appendChild: (c) => {
                c.parentNode = el;
                el.children.push(c);
                return c;
            }
        };
        return el;
    };

    const triggerBtn = makeEl('button', { id: 'open-btn' });
    const modal = makeEl('div', { id: 'test-modal', classes: ['vtt-modal'] });
    const heading = makeEl('h3');
    const closeBtn = makeEl('button', { id: 'close-btn' });
    const inputEl = makeEl('input', { id: 'modal-input' });
    const saveBtn = makeEl('button', { id: 'save-btn' });
    modal.appendChild(heading);
    modal.appendChild(closeBtn);
    modal.appendChild(inputEl);
    modal.appendChild(saveBtn);

    const workspace = makeEl('div', { id: 'vtt-workspace' });
    workspace.inert = false;

    const doc = {
        get activeElement() {
            return activeElement;
        },
        getElementById: (id) => (id === 'vtt-workspace' ? workspace : null),
        querySelectorAll: (sel) =>
            sel.includes('.vtt-modal') && !modal.classList.contains('vtt-hidden') ? [modal] : []
    };

    return { doc, triggerBtn, modal, heading, closeBtn, inputEl, saveBtn, workspace };
}

test('vtt-a11y-modal applies dialog semantics, traps Tab focus, and restores focus on close', () => {
    const { doc, triggerBtn, modal, heading, closeBtn, saveBtn, workspace } = createMockModalDom();

    triggerBtn.focus();
    assert.equal(doc.activeElement, triggerBtn);

    // Avoid rAF async delay in Node by calling ensureDialogSemantics + activateModalA11y synchronously
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (fn) => fn();
    try {
        activateModalA11y(modal, doc);
    } finally {
        globalThis.requestAnimationFrame = origRaf;
    }

    assert.equal(modal.getAttribute('role'), 'dialog');
    assert.equal(modal.getAttribute('aria-modal'), 'true');
    assert.equal(modal.getAttribute('aria-labelledby'), heading.id);
    assert.equal(workspace.inert, true);
    assert.equal(doc.activeElement, closeBtn);

    // Shift+Tab on first focusable wraps to last focusable
    let prevented = false;
    handleModalTabTrap(
        {
            key: 'Tab',
            shiftKey: true,
            preventDefault: () => {
                prevented = true;
            }
        },
        doc
    );
    assert.equal(prevented, true);
    assert.equal(doc.activeElement, saveBtn);

    // Tab on last focusable wraps to first focusable
    prevented = false;
    handleModalTabTrap(
        {
            key: 'Tab',
            shiftKey: false,
            preventDefault: () => {
                prevented = true;
            }
        },
        doc
    );
    assert.equal(prevented, true);
    assert.equal(doc.activeElement, closeBtn);

    // Close modal -> restores focus and clears workspace.inert
    modal.classList.add('vtt-hidden');
    deactivateModalA11y(modal, doc);
    assert.equal(workspace.inert, false);
    assert.equal(doc.activeElement, triggerBtn);
});

test('ensureDialogSemantics preserves existing role="alertdialog"', () => {
    const { modal } = createMockModalDom();
    modal.setAttribute('role', 'alertdialog');
    ensureDialogSemantics(modal);
    assert.equal(modal.getAttribute('role'), 'alertdialog');
    assert.equal(modal.getAttribute('aria-modal'), 'true');
});

test('Dashboard markup uses single <main>, tablist semantics, live regions, and accessible labels', () => {
    const html = fs.readFileSync(path.join(process.cwd(), 'electron/ui/index.html'), 'utf8');
    const mainMatches = html.match(/<main\b/g) || [];
    assert.equal(mainMatches.length, 1, 'Dashboard should contain exactly one <main> landmark');
    assert.match(html, /<nav class="nav-tabs" aria-label="Primary sections" role="tablist">/);
    assert.match(html, /id="overall-status-badge" aria-live="polite"/);
    assert.match(html, /id="prep-login-error" role="alert"/);
    assert.match(html, /id="btn-toggle-pw-visibility"[\s\S]*aria-label=/);
    assert.match(html, /class="archetype-choice-card[^"]*"[^>]*role="button" tabindex="0"/);
});

test('VTT markup exposes landmarks, icon button labels, tablists, and live regions', () => {
    const vttHtml = fs.readFileSync(path.join(process.cwd(), 'vtt/index.html'), 'utf8');
    const sheetHtml = fs.readFileSync(path.join(process.cwd(), 'vtt/sheet.html'), 'utf8');

    assert.match(vttHtml, /<nav id="vtt-controls"[^>]*aria-label="Tabletop tools"/);
    assert.match(vttHtml, /<nav id="vtt-mobile-nav" aria-label="Mobile navigation"/);
    assert.match(vttHtml, /<aside id="vtt-sidebar"[^>]*aria-label="Tabletop sidebar"/);
    assert.match(vttHtml, /id="chat-messages"[^>]*aria-live="polite"/);
    assert.match(vttHtml, /id="vtt-connection-status-pill"[^>]*aria-live="polite"/);
    assert.match(vttHtml, /id="login-error-banner"[^>]*role="alert"/);
    assert.match(sheetHtml, /id="ps-btn-sheet-settings"[^>]*aria-label="Sheet Settings"/);
    assert.match(sheetHtml, /class="ps-tabs-header" role="tablist"/);
});

test('Dashboard and Mobile CSS provide accessible contrast, focus-visible, and reduced-motion support', () => {
    const dashCss = fs.readFileSync(path.join(process.cwd(), 'electron/ui/dashboard.css'), 'utf8');
    const mobCss = fs.readFileSync(path.join(process.cwd(), 'vtt/css/vtt-mobile.css'), 'utf8');

    assert.match(dashCss, /--text-dim:\s*#8fa3bd;/);
    assert.match(dashCss, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(mobCss, /\.mobile-nav-btn:focus-visible/);
});

test('nested/stacked modals restore focus to the trigger inside the underlying modal', () => {
    const { doc, triggerBtn, modal: modalA, closeBtn: closeA, saveBtn: openBBtn } = createMockModalDom();
    const modalB = {
        ...modalA,
        id: 'nested-modal-b',
        _a11yActive: false,
        _a11yReturnFocus: null,
        classList: {
            _cls: ['vtt-modal'],
            contains: (c) => modalB.classList._cls.includes(c),
            add: (...c) => modalB.classList._cls.push(...c),
            remove: (c) => {
                const i = modalB.classList._cls.indexOf(c);
                if (i !== -1) modalB.classList._cls.splice(i, 1);
            }
        },
        attrs: new Map(),
        setAttribute: (k, v) => modalB.attrs.set(k, String(v)),
        getAttribute: (k) => modalB.attrs.get(k) ?? null,
        hasAttribute: (k) => modalB.attrs.has(k),
        children: [],
        contains: (other) => other === modalB || modalB.children.includes(other),
        querySelector: () => modalB.children[0] || null,
        querySelectorAll: () => modalB.children
    };
    const closeB = {
        tagName: 'BUTTON',
        id: 'close-b',
        disabled: false,
        isConnected: true,
        closest: () => null,
        focus: () => {
            triggerBtn.focus(); // placeholder overridden below
        }
    };
    let active = null;
    const origDoc = {
        get activeElement() {
            return active;
        },
        getElementById: doc.getElementById,
        querySelectorAll: (sel) => {
            if (!sel.includes('.vtt-modal')) return [];
            const list = [];
            if (!modalA.classList.contains('vtt-hidden')) list.push(modalA);
            if (!modalB.classList.contains('vtt-hidden')) list.push(modalB);
            return list;
        }
    };
    triggerBtn.focus = () => (active = triggerBtn);
    closeA.focus = () => (active = closeA);
    openBBtn.focus = () => (active = openBBtn);
    closeB.focus = () => (active = closeB);
    modalB.children.push(closeB);

    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = (fn) => fn();
    try {
        triggerBtn.focus();
        activateModalA11y(modalA, origDoc);
        openBBtn.focus();
        activateModalA11y(modalB, origDoc);
        assert.equal(origDoc.activeElement, closeB);

        // Close nested Modal B -> must restore focus to openBBtn inside Modal A
        modalB.classList.add('vtt-hidden');
        deactivateModalA11y(modalB, origDoc);
        assert.equal(origDoc.activeElement, openBBtn);

        // Close Modal A -> must restore focus to triggerBtn on page
        modalA.classList.add('vtt-hidden');
        deactivateModalA11y(modalA, origDoc);
        assert.equal(origDoc.activeElement, triggerBtn);
    } finally {
        globalThis.requestAnimationFrame = origRaf;
    }
});

test('Dashboard and VTT modal/tab helpers include inert management and arrow-key tab navigation', () => {
    const dashJs = fs.readFileSync(path.join(process.cwd(), 'electron/ui/dashboard.js'), 'utf8');
    const modalsJs = fs.readFileSync(path.join(process.cwd(), 'vtt/js/bootstrap/vtt-modals.js'), 'utf8');

    assert.match(dashJs, /setDashBackgroundInert/);
    assert.match(dashJs, /ArrowRight/);
    assert.match(modalsJs, /ArrowDown/);
    assert.match(modalsJs, /ArrowRight/);
});

test('updateBackgroundInert and syncBackgroundInert clear workspace.inert when topmost open modal is inside #vtt-workspace', () => {
    const workspace = {
        id: 'vtt-workspace',
        inert: true,
        contains: (el) => el === innerModal
    };
    const innerModal = {
        id: 'inner-sheet-modal',
        classList: { contains: () => false },
        closest: () => null,
        style: {},
        getAttribute: () => null
    };
    const externalModal = {
        id: 'external-modal',
        classList: { contains: () => false },
        closest: () => null,
        style: {},
        getAttribute: () => null
    };
    const doc = {
        getElementById: (id) => (id === 'vtt-workspace' ? workspace : null),
        querySelectorAll: (sel) => (sel.includes('.vtt-modal') ? [innerModal] : [])
    };

    updateBackgroundInert(doc, externalModal);
    assert.equal(workspace.inert, true);

    // Regression: previously workspace.inert stayed true when activeModal was inside #vtt-workspace
    updateBackgroundInert(doc, innerModal);
    assert.equal(workspace.inert, false);

    workspace.inert = true;
    syncBackgroundInert(doc);
    assert.equal(workspace.inert, false);
});

test('vtt/index.html contains no inline onclick handlers and vtt-modals.js delegates manage-sources buttons', () => {
    const vttHtml = fs.readFileSync(path.join(process.cwd(), 'vtt/index.html'), 'utf8');
    const modalsJs = fs.readFileSync(path.join(process.cwd(), 'vtt/js/bootstrap/vtt-modals.js'), 'utf8');

    assert.equal(/\son(click|change|input|submit|keydown|keyup|load|error)=/i.test(vttHtml), false);
    assert.match(modalsJs, /#btn-bestiary-manage-sources/);
    assert.match(modalsJs, /#btn-handouts-manage-sources/);
});
