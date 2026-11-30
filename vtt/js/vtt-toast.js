/**
 * vtt-toast.js
 * Canonical non-blocking toast notification system for ForgeDVTT.
 * Consolidates window.showToast, window.VTT.toast, and vttEventBus 'toast:show'.
 */

const VALID_TYPES = new Set(['info', 'success', 'warning', 'error']);
const TYPE_ALIASES = {
    danger: 'error',
    warn: 'warning',
    ok: 'success'
};
const TYPE_ICONS = {
    info: 'fa-circle-info',
    success: 'fa-circle-check',
    warning: 'fa-triangle-exclamation',
    error: 'fa-circle-exclamation'
};

const MAX_VISIBLE_TOASTS = 5;
const DEFAULT_DURATION_MS = 3500;
const FADE_OUT_MS = 260;

const boundBuses = new WeakSet();
const pendingQueue = [];
let domReadyListenerAttached = false;

/**
 * Normalizes string or object toast arguments into a consistent payload.
 * @param {string|object} msgOrOptions
 * @param {string} [type='info']
 * @param {number} [duration=3500]
 * @returns {{ msg: string, type: string, duration: number }|null}
 */
export function normalizeToastPayload(msgOrOptions, type = 'info', duration = DEFAULT_DURATION_MS) {
    let rawMsg = '';
    let rawType = type;
    let rawDuration = duration;

    if (msgOrOptions && typeof msgOrOptions === 'object') {
        rawMsg = msgOrOptions.msg ?? msgOrOptions.message ?? msgOrOptions.content ?? '';
        if (msgOrOptions.type !== undefined) rawType = msgOrOptions.type;
        if (msgOrOptions.duration !== undefined) rawDuration = msgOrOptions.duration;
    } else if (msgOrOptions !== undefined && msgOrOptions !== null) {
        rawMsg = String(msgOrOptions);
    }

    const msg = typeof rawMsg === 'string' ? rawMsg.trim() : String(rawMsg).trim();
    if (!msg) return null;

    const lowerType = String(rawType || 'info').toLowerCase();
    const mappedType = TYPE_ALIASES[lowerType] || lowerType;
    const normalizedType = VALID_TYPES.has(mappedType) ? mappedType : 'info';

    const parsedDuration = Number(rawDuration);
    const normalizedDuration =
        Number.isFinite(parsedDuration) && parsedDuration >= 0 ? parsedDuration : DEFAULT_DURATION_MS;

    return { msg, type: normalizedType, duration: normalizedDuration };
}

function getOrCreateContainer() {
    if (typeof document === 'undefined' || !document.body) return null;
    let container = document.getElementById('vtt-toast-container');
    if (!container) {
        container = document.createElement('div');
        container.id = 'vtt-toast-container';
        container.className = 'vtt-toast-container';
        container.setAttribute('aria-live', 'polite');
        container.setAttribute('aria-relevant', 'additions removals');
        document.body.appendChild(container);
    }
    return container;
}

function dismissToastElement(toastEl) {
    if (!toastEl || toastEl.dataset.dismissed === '1') return;
    toastEl.dataset.dismissed = '1';

    if (toastEl._dismissTimer) {
        clearTimeout(toastEl._dismissTimer);
        toastEl._dismissTimer = null;
    }
    if (toastEl._removeTimer) {
        clearTimeout(toastEl._removeTimer);
        toastEl._removeTimer = null;
    }

    toastEl.classList.add('fade-out');
    toastEl._removeTimer = setTimeout(() => {
        toastEl._removeTimer = null;
        if (toastEl.parentNode) {
            toastEl.parentNode.removeChild(toastEl);
        }
    }, FADE_OUT_MS);
}

function renderToast(payload) {
    const container = getOrCreateContainer();
    if (!container) return null;

    // Enforce bounded stack size to avoid unbounded DOM growth
    const activeToasts = Array.from(container.children).filter((el) => el.dataset.dismissed !== '1');
    while (activeToasts.length >= MAX_VISIBLE_TOASTS) {
        const oldest = activeToasts.shift();
        if (oldest) dismissToastElement(oldest);
    }

    const toastEl = document.createElement('div');
    toastEl.className = `vtt-toast vtt-toast--${payload.type}`;
    toastEl.setAttribute('role', payload.type === 'error' ? 'alert' : 'status');

    const iconWrap = document.createElement('span');
    iconWrap.className = 'vtt-toast-icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    const icon = document.createElement('i');
    icon.className = `fa-solid ${TYPE_ICONS[payload.type] || TYPE_ICONS.info}`;
    iconWrap.appendChild(icon);

    const msgEl = document.createElement('span');
    msgEl.className = 'vtt-toast-message';
    msgEl.textContent = payload.msg;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'vtt-toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    const closeIcon = document.createElement('i');
    closeIcon.className = 'fa-solid fa-xmark';
    closeIcon.setAttribute('aria-hidden', 'true');
    closeBtn.appendChild(closeIcon);
    closeBtn.addEventListener('click', () => dismissToastElement(toastEl));

    toastEl.appendChild(iconWrap);
    toastEl.appendChild(msgEl);
    toastEl.appendChild(closeBtn);
    container.appendChild(toastEl);

    if (payload.duration > 0) {
        toastEl._dismissTimer = setTimeout(() => {
            toastEl._dismissTimer = null;
            dismissToastElement(toastEl);
        }, payload.duration);
    }

    return toastEl;
}

function flushPendingQueue() {
    while (pendingQueue.length > 0) {
        const next = pendingQueue.shift();
        renderToast(next);
    }
}

/**
 * Displays a non-blocking toast notification.
 * Safe to call before document.body is ready or in headless test environments.
 * @param {string|object} msgOrOptions
 * @param {string} [type='info']
 * @param {number} [duration=3500]
 * @returns {HTMLElement|null}
 */
export function showToast(msgOrOptions, type = 'info', duration = DEFAULT_DURATION_MS) {
    const payload = normalizeToastPayload(msgOrOptions, type, duration);
    if (!payload) return null;
    if (typeof document === 'undefined') return null;

    if (!document.body) {
        if (pendingQueue.length < MAX_VISIBLE_TOASTS) {
            pendingQueue.push(payload);
        }
        if (!domReadyListenerAttached && typeof document.addEventListener === 'function') {
            domReadyListenerAttached = true;
            document.addEventListener(
                'DOMContentLoaded',
                () => {
                    domReadyListenerAttached = false;
                    flushPendingQueue();
                },
                { once: true }
            );
        }
        return null;
    }

    return renderToast(payload);
}

/**
 * Idempotently wires the canonical toast API onto window.showToast, vtt.toast,
 * and a single 'toast:show' listener on the provided event bus.
 * @param {object} [options]
 * @param {object} [options.vtt]
 * @param {object} [options.eventBus]
 * @param {object} [options.globalObj]
 */
export function initToastSystem({ vtt, eventBus, globalObj } = {}) {
    const targetGlobal = globalObj !== undefined ? globalObj : typeof window !== 'undefined' ? window : null;
    const targetVtt = vtt !== undefined ? vtt : targetGlobal?.VTT;

    if (targetGlobal) {
        targetGlobal.showToast = showToast;
        targetGlobal.VTT = targetGlobal.VTT || {};
        targetGlobal.VTT.toast = showToast;
    }

    if (targetVtt && typeof targetVtt === 'object') {
        targetVtt.toast = showToast;
    }

    const bus = eventBus || targetGlobal?.vttEventBus || targetGlobal?.VTT?.eventBus;
    if (bus && typeof bus.on === 'function' && !boundBuses.has(bus)) {
        boundBuses.add(bus);
        bus.on('toast:show', (payload) => {
            showToast(payload);
        });
    }

    return showToast;
}
