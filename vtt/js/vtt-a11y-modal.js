/**
 * vtt-a11y-modal.js
 * Shared zero-dependency modal accessibility helper for ForgeDVTT.
 * Provides dialog ARIA semantics, focus entry, Tab focus-trapping,
 * background inert management, and focus restoration on close.
 */

export const FOCUSABLE_SELECTOR = [
    'a[href]',
    'area[href]',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
].join(', ');

let headingIdCounter = 0;

export function isModalVisible(el) {
    if (!el || !el.classList) return false;
    if (el.classList.contains('vtt-hidden')) return false;
    if (el.hasAttribute && el.hasAttribute('hidden')) return false;
    if (el.style && el.style.display === 'none') return false;
    return true;
}

export function getFocusableElements(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return [];
    const candidates = Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR));
    return candidates.filter((el) => {
        if (el.disabled) return false;
        if (el.closest && el.closest('.vtt-hidden')) return false;
        if (typeof el.getClientRects === 'function' && typeof window !== 'undefined') {
            if (el.offsetParent === null && el.getClientRects().length === 0) return false;
        }
        return true;
    });
}

export function ensureDialogSemantics(modalEl) {
    if (!modalEl || typeof modalEl.setAttribute !== 'function') return;
    if (!modalEl.getAttribute('role')) {
        modalEl.setAttribute('role', 'dialog');
    }
    if (!modalEl.getAttribute('aria-modal')) {
        modalEl.setAttribute('aria-modal', 'true');
    }
    if (!modalEl.getAttribute('aria-labelledby') && !modalEl.getAttribute('aria-label')) {
        const heading = modalEl.querySelector?.('h1, h2, h3, h4, .modal-title, .csm-title');
        if (heading) {
            if (!heading.id) {
                headingIdCounter += 1;
                heading.id = `vtt-dialog-title-${headingIdCounter}`;
            }
            modalEl.setAttribute('aria-labelledby', heading.id);
        }
    }
    if (!modalEl.hasAttribute('tabindex')) {
        modalEl.setAttribute('tabindex', '-1');
    }
}

export function getTopmostOpenModal(doc = typeof document !== 'undefined' ? document : null) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return null;
    const priorityGroups = [
        '.vtt-sheet-submodal-high:not(.vtt-hidden)',
        '.vtt-sheet-submodal:not(.vtt-hidden)',
        '.vtt-modal-backdrop:not(.vtt-hidden)',
        '.creature-selector-modal:not(.vtt-hidden)',
        '#pc-character-builder-modal:not(.vtt-hidden)',
        '.vtt-modal:not(.vtt-hidden)',
        '.vtt-overlay-panel:not(.vtt-hidden)'
    ];
    for (const sel of priorityGroups) {
        const matches = Array.from(doc.querySelectorAll(sel)).filter(
            (el) => el.id !== 'login-overlay' && isModalVisible(el)
        );
        if (matches.length > 0) {
            return matches[matches.length - 1];
        }
    }
    return null;
}

export function updateBackgroundInert(doc, activeModal) {
    if (!doc || typeof doc.getElementById !== 'function') return;
    const workspace = doc.getElementById('vtt-workspace');
    if (!workspace || !('inert' in workspace)) return;
    workspace.inert = Boolean(activeModal && !workspace.contains(activeModal));
}

export function syncBackgroundInert(doc = typeof document !== 'undefined' ? document : null) {
    if (!doc) return;
    updateBackgroundInert(doc, getTopmostOpenModal(doc));
}

export function activateModalA11y(modalEl, doc = typeof document !== 'undefined' ? document : null) {
    if (!modalEl || modalEl._a11yActive) return;
    modalEl._a11yActive = true;
    modalEl._a11yReturnFocus = doc?.activeElement || null;

    ensureDialogSemantics(modalEl);
    updateBackgroundInert(doc, getTopmostOpenModal(doc) || modalEl);

    const focusFirst = () => {
        if (!isModalVisible(modalEl)) return;
        if (doc?.activeElement && modalEl.contains(doc.activeElement) && doc.activeElement !== modalEl) {
            return;
        }
        const preferred =
            modalEl.querySelector?.('[autofocus]:not([disabled])') || getFocusableElements(modalEl)[0] || modalEl;
        if (preferred && typeof preferred.focus === 'function') {
            try {
                preferred.focus({ preventScroll: true });
            } catch {
                preferred.focus();
            }
        }
    };

    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(focusFirst);
    } else {
        focusFirst();
    }
}

export function deactivateModalA11y(modalEl, doc = typeof document !== 'undefined' ? document : null) {
    if (!modalEl || !modalEl._a11yActive) return;
    modalEl._a11yActive = false;

    const nextTop = getTopmostOpenModal(doc);
    updateBackgroundInert(doc, nextTop);

    const returnTarget = modalEl._a11yReturnFocus;
    modalEl._a11yReturnFocus = null;

    const focusEl = (el) => {
        if (!el || typeof el.focus !== 'function') return;
        try {
            el.focus({ preventScroll: true });
        } catch {
            el.focus();
        }
    };

    if (!nextTop) {
        if (returnTarget && returnTarget.isConnected !== false) {
            focusEl(returnTarget);
        }
    } else if (returnTarget && returnTarget.isConnected !== false && nextTop.contains?.(returnTarget)) {
        focusEl(returnTarget);
    } else {
        focusEl(getFocusableElements(nextTop)[0] || nextTop);
    }
}

export function handleModalTabTrap(
    e,
    doc = typeof document !== 'undefined' ? document : null,
    getTopFn = getTopmostOpenModal
) {
    if (!e || e.key !== 'Tab' || !doc) return false;
    const topModal = getTopFn(doc);
    if (!topModal) return false;

    const focusables = getFocusableElements(topModal);
    if (focusables.length === 0) {
        e.preventDefault();
        topModal.focus?.();
        return true;
    }

    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = doc.activeElement;

    if (!active || !topModal.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus?.();
        return true;
    }

    if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus?.();
        return true;
    }

    if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus?.();
        return true;
    }

    return false;
}
