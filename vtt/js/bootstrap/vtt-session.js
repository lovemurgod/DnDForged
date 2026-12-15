/**
 * vtt-session.js
 * Resilient Socket.io connection lifecycle, module preloading,
 * campaign state synchronization, and table access allowlist management.
 */

import { resetBtnJoin, showLoginError, clearLoginError } from './vtt-auth.js';
import { getPlayerMapOverride, escapeHtml } from '../vtt-utils.js';

export function preloadVttModules() {
    return (async () => {
        try {
            const _v = '1.0.9'; // Versioned cache key
            const [canvasMod, chatMod, dataMod, mobileMod, themesMod, weatherMod, presentationMod] = await Promise.all([
                import(`../vtt-canvas.js?v=${_v}`),
                import(`../vtt-chat.js?v=${_v}`),
                import(`../vtt-data-bridge.js?v=${_v}`),
                import(`../vtt-mobile-adapter.js?v=${_v}`),
                import(`../vtt-themes.js?v=${_v}`),
                import(`../vtt-weather.js?v=${_v}`),
                import(`../vtt-presentation.js?v=${_v}`)
            ]);

            return {
                initVttCanvas: canvasMod.initVttCanvas,
                initVttChat: chatMod.initVttChat,
                initVttDataBridge: dataMod.initVttDataBridge,
                initVttMobileAdapter: mobileMod.initVttMobileAdapter,
                initVttThemes: themesMod.initVttThemes,
                initVttWeather: weatherMod.initVttWeather,
                initVttPresentation: presentationMod.initVttPresentation
            };
        } catch (err) {
            console.error('VTT Module Import Error:', err);
            throw err;
        }
    })();
}

let _deferredModsPromise = null;
export function preloadDeferredVttModules() {
    if (_deferredModsPromise) return _deferredModsPromise;
    _deferredModsPromise = (async () => {
        try {
            const _v = '1.0.9';
            const [
                creatureMod,
                spellMod,
                playerMod,
                handoutsMod,
                popoutMod,
                dockMod,
                rollTablesMod,
                creatureSelectorMod
            ] = await Promise.all([
                import(`../vtt-creature-sheet.js?v=${_v}`),
                import(`../vtt-spell-manager.js?v=${_v}`),
                import(`../vtt-player-sheet.js?v=${_v}`),
                import(`../vtt-handouts.js?v=${_v}`),
                import(`../vtt-sheet-popout.js?v=${_v}`),
                import(`../vtt-sheet-dock.js?v=${_v}`),
                import(`../vtt-roll-tables.js?v=${_v}`),
                import(`../modals/creature-selector-modal.js?v=${_v}`)
            ]);

            return {
                initVttCreatureSheet: creatureMod.initVttCreatureSheet,
                initVttSpellManager: spellMod.initVttSpellManager,
                initVttPlayerSheet: playerMod.initVttPlayerSheet,
                initVttHandouts: handoutsMod.initVttHandouts,
                SheetWindowManager: popoutMod.SheetWindowManager,
                initVttSheetDock: dockMod.initVttSheetDock,
                initVttRollTables: rollTablesMod.initVttRollTables,
                openCreatureSelectorModal: creatureSelectorMod.openCreatureSelectorModal
            };
        } catch (err) {
            console.error('VTT Deferred Module Import Error:', err);
            throw err;
        }
    })();
    return _deferredModsPromise;
}

export function updateConnectionStatus(status, text) {
    if (typeof document === 'undefined') return;
    const connectionPill = document.getElementById('vtt-connection-status-pill');
    if (!connectionPill) return;
    if (status === 'hidden') {
        connectionPill.classList.add('vtt-hidden');
        connectionPill.classList.remove('connected');
        return;
    }
    connectionPill.classList.remove('vtt-hidden');
    if (status === 'reconnecting') {
        connectionPill.classList.remove('connected');
        connectionPill.innerHTML = `<i class="fa-solid fa-spinner fa-spin" aria-hidden="true"></i> <span>${text || 'Reconnecting to server...'}</span>`;
    } else if (status === 'disconnected') {
        connectionPill.classList.remove('connected');
        connectionPill.replaceChildren();
        const icon = document.createElement('i');
        icon.className = 'fa-solid fa-triangle-exclamation';
        icon.setAttribute('aria-hidden', 'true');
        const msg = document.createElement('span');
        msg.textContent = text || 'Disconnected — Check host or refresh';
        const reloadBtn = document.createElement('button');
        reloadBtn.type = 'button';
        reloadBtn.className = 'btn btn-xxs btn-secondary';
        reloadBtn.style.marginLeft = '8px';
        reloadBtn.textContent = 'Reload';
        reloadBtn.addEventListener('click', () => window.location.reload());
        connectionPill.appendChild(icon);
        connectionPill.appendChild(document.createTextNode(' '));
        connectionPill.appendChild(msg);
        connectionPill.appendChild(reloadBtn);
    } else if (status === 'connected') {
        connectionPill.classList.add('connected');
        connectionPill.innerHTML = `<i class="fa-solid fa-check"></i> <span>${text || 'Connected!'}</span>`;
        setTimeout(() => {
            if (connectionPill.classList.contains('connected')) {
                connectionPill.classList.add('vtt-hidden');
            }
        }, 2200);
    }
}

let _saveStatusHideTimer = null;
export function updateSaveStatus(state, message = '') {
    if (typeof document === 'undefined') return;
    const pill = document.getElementById('vtt-save-status-pill');
    if (!pill) return;
    if (_saveStatusHideTimer) {
        clearTimeout(_saveStatusHideTimer);
        _saveStatusHideTimer = null;
    }
    pill.classList.remove('vtt-hidden', 'saving', 'saved', 'error');
    if (state === 'saving') {
        pill.classList.add('saving');
        pill.title = 'Saving campaign changes...';
        pill.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Saving...</span>';
    } else if (state === 'saved') {
        pill.classList.add('saved');
        pill.title = 'All campaign changes saved';
        pill.innerHTML = '<i class="fa-solid fa-check"></i> <span>Saved</span>';
        _saveStatusHideTimer = setTimeout(() => {
            if (pill.classList.contains('saved')) {
                pill.classList.add('vtt-hidden');
            }
        }, 2500);
    } else if (state === 'error') {
        pill.classList.add('error');
        const safeMsg = escapeHtml(message || 'Changes could not be saved.');
        pill.title = safeMsg;
        pill.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> <span>Save failed</span>`;
    } else {
        pill.classList.add('vtt-hidden');
    }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('forgedvtt:persistence-status', (ev) => {
        const detail = ev?.detail || {};
        updateSaveStatus(detail.state, detail.message || '');
    });
    window.addEventListener('forgedvtt:persistence-error', (ev) => {
        const detail = ev?.detail || {};
        updateSaveStatus('error', detail.message || 'Changes could not be saved.');
    });
}

export function renderAllowlist(users) {
    if (typeof document === 'undefined') return;
    const container = document.getElementById('config-allowlist-users');
    if (!container) return;
    container.innerHTML = '';
    if (!users || users.length === 0) {
        container.innerHTML =
            '<span class="text-muted" style="font-size: 0.8rem;"><i>Allowlist is empty. Anyone can join.</i></span>';
        return;
    }
    users.forEach((u, idx) => {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.justifyContent = 'space-between';
        row.style.alignItems = 'center';
        row.style.background = 'rgba(255,255,255,0.05)';
        row.style.padding = '4px 8px';
        row.style.borderRadius = '4px';
        row.innerHTML = `<span style="font-size: 0.85rem;">${escapeHtml(u)}</span>
            <button type="button" class="btn btn-xxs btn-danger btn-remove-allowlist"><i class="fa-solid fa-times"></i></button>`;
        const rmBtn = row.querySelector('.btn-remove-allowlist');
        if (rmBtn) {
            rmBtn.addEventListener('click', () => {
                if (typeof window.removeAllowlistUser === 'function') {
                    window.removeAllowlistUser(idx);
                }
            });
        }
        container.appendChild(row);
    });
}

export function setupAllowlistGlobals() {
    if (typeof window === 'undefined') return;

    window.addAllowlistUser = function () {
        const ipt = document.getElementById('config-allowlist-input');
        if (!ipt) return;
        const val = ipt.value.trim();
        if (val && window.VTT && window.VTT.socket) {
            const newUsers = [...(window.VTT.campaignState?.allowedUsers || [])];
            if (!newUsers.includes(val)) {
                newUsers.push(val);
                window.VTT.socket.emit('allowlist:update', { allowedUsers: newUsers });
                ipt.value = '';
            }
        }
    };

    window.removeAllowlistUser = function (idx) {
        if (window.VTT && window.VTT.socket) {
            const newUsers = [...(window.VTT.campaignState?.allowedUsers || [])];
            newUsers.splice(idx, 1);
            window.VTT.socket.emit('allowlist:update', { allowedUsers: newUsers });
        }
    };
}

export function startSocketConnection(campaignId, username, role, gmPassword = null, ctx = {}) {
    const { moduleInitPromise, updateTabletopPauseUI } = ctx;

    // Show loading state
    const btnJoin = document.getElementById('btn-join-game');
    if (btnJoin) {
        btnJoin.disabled = true;
        btnJoin.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Connecting...';
    }

    // Clean up previous socket if any
    if (window.VTT?.socket) {
        try {
            window.VTT.socket.disconnect();
        } catch (e) {}
    }

    let socket;
    const isPresentationMirror = ctx.p2pMode === 'presentation-mirror';
    if (ctx.isP2P && typeof window.VttP2PAdapter === 'undefined') {
        let cancelledBeforeLoad = false;
        let deferredCleanup = null;
        const loadScript = (src) =>
            new Promise((resolve, reject) => {
                const existing = document.querySelector(`script[src="${src}"]`);
                if (existing) {
                    resolve();
                    return;
                }
                const s = document.createElement('script');
                s.src = src;
                s.async = false;
                s.onload = () => resolve();
                s.onerror = () => reject(new Error(`Failed to load ${src}`));
                document.head.appendChild(s);
            });
        (async () => {
            try {
                await loadScript('lib/peerjs.min.js');
                if (role === 'GM') {
                    await loadScript('js/network/vtt-p2p-host-engine.js');
                }
                await loadScript('js/network/vtt-p2p-adapter.js');
            } catch (err) {
                console.error('Failed lazy-loading P2P scripts:', err);
            }
            if (!cancelledBeforeLoad) {
                if (typeof window.VttP2PAdapter === 'undefined') {
                    console.error('VttP2PAdapter client library not loaded!');
                    resetBtnJoin();
                    showLoginError('P2P Adapter library missing. Please reload.');
                    return;
                }
                deferredCleanup = startSocketConnection(campaignId, username, role, gmPassword, ctx);
            }
        })();
        return () => {
            cancelledBeforeLoad = true;
            if (typeof deferredCleanup === 'function') deferredCleanup();
        };
    }
    if (ctx.isP2P) {
        if (typeof window.VttP2PAdapter === 'undefined') {
            console.error('VttP2PAdapter client library not loaded!');
            resetBtnJoin();
            showLoginError('P2P Adapter library missing. Please reload.');
            return () => {};
        }

        const isHost = role === 'GM';
        socket = new window.VttP2PAdapter({
            isHost,
            role,
            username,
            campaignId,
            gmPassword,
            hostKey: ctx.hostKey || null,
            expectedHostKey: ctx.expectedHostKey || null
        });

        if (isHost && ctx.isP2P && !isPresentationMirror) {
            const manualCard = document.getElementById('config-manual-p2p-card');
            const offerOut = document.getElementById('config-manual-offer-output');
            const btnNewOffer = document.getElementById('btn-config-new-offer');
            const btnApplyAns = document.getElementById('btn-config-apply-answer');
            const ansInput = document.getElementById('config-manual-answer-input');
            if (manualCard) manualCard.classList.remove('vtt-hidden');
            const wireManualOfferFlow = () => {
                socket
                    .createHostManualOffer()
                    .then((offerStr) => {
                        if (offerOut) offerOut.value = offerStr;
                        navigator.clipboard?.writeText(offerStr).catch(() => {});
                        globalThis.VTT?.toast?.(
                            'P2P Host Invite ready! Share it from Settings -> Manual WebRTC Pair.',
                            'info'
                        );
                    })
                    .catch((err) => {
                        console.error('[P2P] Host offer generation failed:', err);
                        showLoginError(`Failed to generate P2P Offer: ${err.message}`);
                    });
            };
            if (btnNewOffer) {
                btnNewOffer.onclick = () => wireManualOfferFlow();
            }
            if (btnApplyAns && ansInput) {
                btnApplyAns.onclick = async () => {
                    const rawAns = ansInput.value.trim();
                    if (!rawAns) return;
                    try {
                        await socket.applyHostManualAnswer(rawAns);
                        ansInput.value = '';
                        globalThis.VTT?.toast?.('Peer Answer applied! Connecting player...', 'success');
                    } catch (err) {
                        alert(`Invalid Player Answer: ${err.message}`);
                    }
                };
            }
            if (ctx.p2pMode === 'manual') {
                wireManualOfferFlow();
                setTimeout(() => socket._dispatch('connect'), 10);
            }
        }
        if (isPresentationMirror) {
            // Static web local Presentation Window mirrors opener/BroadcastChannel without PeerJS
            setTimeout(async () => {
                let camp = window.opener?.VTT?.campaignState || null;
                if (!camp && typeof fetch === 'function') {
                    try {
                        const res = await fetch(`/api/campaigns/${encodeURIComponent(campaignId)}`);
                        if (res.ok) camp = await res.json();
                    } catch (_) {
                        /* ignore */
                    }
                }
                socket.connected = true;
                socket._dispatch('joined', {
                    role: 'Player',
                    userRole: 'Player',
                    campaignState: camp || { id: campaignId, name: 'Presentation Campaign' },
                    chatHistory: []
                });
            }, 30);
        } else if (ctx.p2pMode === 'manual') {
            if (!isHost && ctx.p2pData) {
                socket
                    .createPlayerManualAnswer(ctx.p2pData)
                    .then((answerStr) => {
                        const ansGroup = document.getElementById('login-p2p-answer-group');
                        const ansOut = document.getElementById('login-p2p-answer-output');
                        if (ansOut) ansOut.value = answerStr;
                        if (ansGroup) ansGroup.classList.remove('vtt-hidden');
                        navigator.clipboard?.writeText(answerStr).catch(() => {});
                        if (typeof JqueryUtil !== 'undefined' && JqueryUtil.doToast) {
                            JqueryUtil.doToast({
                                type: 'info',
                                content: 'P2P Answer generated below! Copy and send it back to the GM.'
                            });
                        }
                    })
                    .catch((err) => {
                        console.error('[P2P] Manual answer failed:', err);
                        resetBtnJoin();
                        showLoginError(`Invalid P2P Offer text: ${err.message}`);
                    });
            }
        } else {
            const roomCode = (ctx.p2pCode || '').trim().toUpperCase();
            if (roomCode) {
                socket.connectWithRoomCode(roomCode).catch((err) => {
                    console.warn('[P2P] Room code connection failed:', err);
                    if (isHost) {
                        // Allow GM to enter tabletop solo/offline even if public broker is unreachable
                        globalThis.VTT?.toast?.(
                            `P2P Broker unavailable (${err.message}). Entered local/solo GM mode; use Manual WebRTC Pair in Settings if needed.`,
                            'warning'
                        );
                        socket.connected = true;
                        socket._dispatch('connect');
                    } else {
                        resetBtnJoin();
                        const staticFallbackMsg = window.__FORGEDVTT_STATIC_WEB__
                            ? `P2P Connection failed (${err.message}). Try Serverless Invite Text or configure a TURN relay in /prep.`
                            : `P2P Connection failed (${err.message}). Switch to Web Server tab to connect via Cloudflare.`;
                        showLoginError(staticFallbackMsg);
                    }
                });
            } else if (isHost) {
                // Solo/offline GM fallback when no room code was supplied
                socket.connected = true;
                setTimeout(() => socket._dispatch('connect'), 10);
            } else {
                resetBtnJoin();
                showLoginError('Please enter a P2P Room Code or paste a Serverless Invite.');
                return () => {};
            }
        }
    } else {
        // Initialise Resilient Socket connection with infinite auto-reconnect
        const ioFn = typeof io !== 'undefined' ? io : window.io || null;
        if (!ioFn) {
            console.error('Socket.io client library not loaded!');
            resetBtnJoin();
            showLoginError('Socket.io client library missing. Switch to Direct P2P or reload.');
            return () => {};
        }

        socket = ioFn({
            transports: ['websocket', 'polling'],
            timeout: 10000,
            reconnection: true,
            reconnectionAttempts: Infinity,
            reconnectionDelay: 1000,
            reconnectionDelayMax: 5000,
            randomizationFactor: 0.3
        });
    }

    let hasJoinedSession = false;
    let isCancelled = false;
    let joinHandshakeTimeout = null;

    // Override emit to automatically inject whisperToGM state from the UI toggle
    const originalEmit = socket.emit;
    socket.emit = function (eventName, ...args) {
        if (eventName === 'chat:msg' && args.length > 0 && typeof args[0] === 'object') {
            if (window.VTT && window.VTT.whisperGM) {
                args[0].whisperToGM = true;
            } else if (window.VTT && window.VTT.whisperGM !== undefined && args[0].whisperToGM === undefined) {
                args[0].whisperToGM = Boolean(window.VTT.whisperGM);
            }
        }
        return originalEmit.apply(this, [eventName, ...args]);
    };

    window.VTT.socket = socket;

    // Sync URL indicators (preserving current path/subpath)
    const absoluteHost = window.location.origin;
    const currentPlayBase = window.location.href.split(/[?#]/)[0];
    const elLocalUrl = document.getElementById('config-local-url');
    const elRemoteUrl = document.getElementById('config-remote-url');
    if (elLocalUrl) elLocalUrl.value = currentPlayBase;
    if (elRemoteUrl) {
        if (ctx.isP2P && ctx.p2pCode) {
            const inv = new URL(currentPlayBase);
            inv.searchParams.set('p2p', ctx.p2pCode);
            if (ctx.hostKey) inv.searchParams.set('pk', ctx.hostKey);
            else if (ctx.expectedHostKey) inv.searchParams.set('pk', ctx.expectedHostKey);
            elRemoteUrl.value = inv.href;
        } else {
            elRemoteUrl.value = currentPlayBase;
        }
    }

    let connTimeout = setTimeout(
        () => {
            if (ctx.isP2P && ctx.p2pMode === 'manual' && role !== 'GM') {
                // Player is waiting for GM to apply manual WebRTC answer
                return;
            }
            if (!socket.connected && !hasJoinedSession) {
                resetBtnJoin();
                if (ctx.isP2P) {
                    try {
                        socket.disconnect();
                    } catch (_) {}
                    const msg = window.__FORGEDVTT_STATIC_WEB__
                        ? 'Direct P2P connection timed out (Symmetric NAT / firewall). Use Serverless Invite Text or a custom TURN relay.'
                        : 'Direct P2P connection timed out (Symmetric NAT restriction). Switch to the Web Server tab to connect via Cloudflare/LAN.';
                    globalThis.VTT?.toast?.(msg, 'warning');
                    showLoginError(msg);
                } else {
                    globalThis.VTT?.toast?.(
                        `Connecting is taking longer than usual. Still attempting to reach server at ${absoluteHost}...`,
                        'warning'
                    );
                }
            }
        },
        ctx.isP2P ? 11000 : 8000
    );

    socket.on('disconnect', (reason) => {
        console.warn('[Socket] Disconnected from server:', reason);
        if (!isCancelled && hasJoinedSession) {
            updateConnectionStatus('reconnecting', 'Connection paused — Reconnecting...');
        }
    });

    if (socket.io) {
        socket.io.on('reconnect_attempt', (attempt) => {
            if (!isCancelled && hasJoinedSession) {
                updateConnectionStatus('reconnecting', `Reconnecting... (Attempt ${attempt})`);
            }
        });

        socket.io.on('reconnect', () => {
            console.log('[Socket] Reconnected successfully to backend!');
            if (!isCancelled && hasJoinedSession) {
                updateConnectionStatus('connected', 'Reconnected!');
            }
        });

        socket.io.on('reconnect_failed', () => {
            if (!isCancelled && hasJoinedSession) {
                updateConnectionStatus('disconnected', 'Disconnected — Refresh or check host');
            }
        });
    }

    socket.on('connect_error', (err) => {
        if (isCancelled) return;
        console.warn('[Socket] connect_error:', err?.message || err);
        if (!hasJoinedSession) {
            clearTimeout(connTimeout);
            resetBtnJoin();
            showLoginError(`Connection error: ${err.message || 'Server offline'}. Retrying...`);
        } else {
            updateConnectionStatus('reconnecting', 'Reconnecting...');
        }
    });

    const modalGmPassword = document.getElementById('modal-gm-password');
    const inputGmPassword = document.getElementById('input-gm-password');
    const gmPasswordError = document.getElementById('gm-password-error');

    const handleJoinRejected = ({ reason }) => {
        if (isCancelled) return;
        clearTimeout(connTimeout);
        if (joinHandshakeTimeout) {
            clearTimeout(joinHandshakeTimeout);
            joinHandshakeTimeout = null;
        }
        resetBtnJoin();
        if (modalGmPassword && !modalGmPassword.classList.contains('vtt-hidden')) {
            if (gmPasswordError) {
                gmPasswordError.textContent = reason || 'Invalid GM Password';
                gmPasswordError.style.display = 'block';
            }
            if (inputGmPassword) {
                inputGmPassword.select();
                inputGmPassword.focus();
            }
        } else {
            showLoginError(`Connection Rejected: ${reason || 'Unauthorized'}`);
        }
    };

    socket.on('connect', async () => {
        if (isCancelled) return;
        clearTimeout(connTimeout);
        clearLoginError();
        if (
            role === 'GM' &&
            typeof window !== 'undefined' &&
            window.__FORGEDVTT_STATIC_WEB__ &&
            typeof window.__verifyStaticGmPassword === 'function'
        ) {
            try {
                const authCheck = await window.__verifyStaticGmPassword(username, gmPassword);
                if (!authCheck.ok) {
                    if (typeof socket.disconnect === 'function') socket.disconnect();
                    handleJoinRejected({ reason: authCheck.error || 'Invalid GM Password' });
                    return;
                }
            } catch (err) {
                if (typeof socket.disconnect === 'function') socket.disconnect();
                handleJoinRejected({ reason: err?.message || 'GM password verification failed.' });
                return;
            }
        }
        console.log('Connected to VTT backend!');
        if (joinHandshakeTimeout) clearTimeout(joinHandshakeTimeout);
        if (!hasJoinedSession) {
            joinHandshakeTimeout = setTimeout(() => {
                joinHandshakeTimeout = null;
                if (isCancelled || hasJoinedSession) return;
                try {
                    socket.disconnect();
                } catch (_) {}
                resetBtnJoin();
                showLoginError('Connected to host, but session initialization timed out. Please try again.');
            }, 10000);
        }
        let savedPlayerToken = window.VTT?.playerSessionToken || null;
        if (!savedPlayerToken) {
            try {
                savedPlayerToken = sessionStorage.getItem('forgedvtt_player_token') || null;
            } catch (_) {}
        }
        socket.emit('join', { campaignId, username, role, gmPassword, playerSessionToken: savedPlayerToken });
    });

    socket.on('join_rejected', handleJoinRejected);

    socket.on('allowlist:updated', ({ allowedUsers }) => {
        if (isCancelled) return;
        if (window.VTT.campaignState) {
            window.VTT.campaignState.allowedUsers = allowedUsers;
            renderAllowlist(allowedUsers);
        }
    });

    socket.on('game:pause_state', (pauseState) => {
        if (isCancelled) return;
        updateTabletopPauseUI?.(pauseState, true);
    });

    socket.on(
        'joined',
        async ({ role: serverRole, userRole, campaignState, chatHistory, gmSessionToken, playerSessionToken }) => {
            if (isCancelled) return;
            hasJoinedSession = true;
            updateConnectionStatus('connected', 'Connected!');
            clearTimeout(connTimeout);
            if (joinHandshakeTimeout) {
                clearTimeout(joinHandshakeTimeout);
                joinHandshakeTimeout = null;
            }
            resetBtnJoin();
            if (modalGmPassword) modalGmPassword.classList.add('vtt-hidden');
            window.VTT.campaignState = campaignState;
            window.VTT.campaignId = campaignState?.id || campaignId;
            window.VTT._lastCampaignSyncSeq = typeof campaignState?._syncSeq === 'number' ? campaignState._syncSeq : 0;
            if (gmSessionToken) {
                window.VTT.gmSessionToken = gmSessionToken;
                try {
                    sessionStorage.setItem('forgedvtt_gm_token_vtt', gmSessionToken);
                } catch (_) {}
            }
            if (playerSessionToken) {
                window.VTT.playerSessionToken = playerSessionToken;
                try {
                    sessionStorage.setItem('forgedvtt_player_token', playerSessionToken);
                    if (typeof document !== 'undefined') {
                        document.cookie = `forgedvtt_player_token=${encodeURIComponent(playerSessionToken)}; path=/; SameSite=Lax`;
                    }
                } catch (_) {}
            }

            // Authoritative server-validated role
            const authoritativeRole = userRole || serverRole || role || 'Player';
            window.VTT.role = authoritativeRole;

            const elUserRole2 = document.getElementById('display-user-role');
            if (elUserRole2) {
                elUserRole2.textContent = window.VTT.role;
                elUserRole2.className = `user-role-badge ${window.VTT.role.toLowerCase()}-badge`;
            }
            const dmScreenLink2 = document.getElementById('btn-dmscreen-link');
            if (window.VTT.role !== 'GM') {
                document.querySelectorAll('.gm-only').forEach((el) => el.classList.add('vtt-hidden'));
                document.querySelectorAll('.player-only').forEach((el) => el.classList.remove('vtt-hidden'));
                if (dmScreenLink2) dmScreenLink2.classList.add('vtt-hidden');
            } else {
                document.querySelectorAll('.gm-only').forEach((el) => el.classList.remove('vtt-hidden'));
                document.querySelectorAll('.player-only').forEach((el) => el.classList.add('vtt-hidden'));
                if (dmScreenLink2) dmScreenLink2.classList.remove('vtt-hidden');
            }

            renderAllowlist(campaignState?.allowedUsers || []);

            // Synchronize initial pause state on join
            if (campaignState && (campaignState.isPaused !== undefined || campaignState.pauseState)) {
                updateTabletopPauseUI?.(
                    campaignState.pauseState || { isPaused: Boolean(campaignState.isPaused), source: 'gm' },
                    false
                );
            }

            if (
                window.VTT._modulesInitializationState === 'initializing' ||
                window.VTT._modulesInitializationState === 'failed'
            ) {
                return;
            }

            document.getElementById('login-overlay')?.classList.add('vtt-hidden');
            document.getElementById('vtt-workspace')?.classList.remove('vtt-hidden');

            // IDEMPOTENCY GUARD: If modules are already initialized, do NOT re-run init!
            if (window.VTT._modulesInitialized || window.VTT._modulesInitializationState === 'initialized') {
                console.log(
                    '[vtt.html] Session re-joined. Synchronizing campaign state and UI without re-binding listeners.'
                );
                if (window.VTT.canvasEngine?.syncCampaignState) {
                    window.VTT.canvasEngine.syncCampaignState(campaignState);
                } else if (window.VTT.canvasEngine?.renderAll) {
                    window.VTT.canvasEngine.renderAll();
                }
                if (window.VTT.chatEngine?.syncChatHistory && chatHistory) {
                    window.VTT.chatEngine.syncChatHistory(chatHistory);
                } else if (window.VTT.chatEngine?.refreshInitiative) {
                    window.VTT.chatEngine.refreshInitiative();
                }
                if (window.VTT.handoutsEngine?.syncHandouts && campaignState?.handouts) {
                    window.VTT.handoutsEngine.syncHandouts(campaignState.handouts);
                }
                return;
            }
            window.VTT._modulesInitializationState = 'initializing';

            // Boot VTT Modules
            try {
                const mods = await moduleInitPromise;
                if (mods.initVttWeather) {
                    window.VTT.weatherEngine = mods.initVttWeather(window.VTT);
                    const weatherQualityEl = document.getElementById('config-weather-quality-select');
                    if (weatherQualityEl) {
                        weatherQualityEl.value = window.VTT.weatherEngine.getQuality();
                        weatherQualityEl.addEventListener('change', (e) => {
                            window.VTT.weatherEngine.setQuality(e.target.value);
                        });
                    }
                }
                if (mods.initVttCanvas) window.VTT.canvasEngine = mods.initVttCanvas(window.VTT);
                if (mods.initVttChat) window.VTT.chatEngine = mods.initVttChat(window.VTT, chatHistory);
                if (mods.initVttDataBridge) window.VTT.dataBridge = mods.initVttDataBridge(window.VTT);
                if (mods.initVttMobileAdapter) window.VTT.mobileAdapter = mods.initVttMobileAdapter(window.VTT);
                if (mods.initVttThemes) window.VTT.themesEngine = mods.initVttThemes(window.VTT);
                if (mods.initVttPresentation) window.VTT.presentationEngine = mods.initVttPresentation(window.VTT);

                const initDeferredPanels = async () => {
                    if (typeof window === 'undefined' || !window.VTT) return;
                    try {
                        const dMods = await preloadDeferredVttModules();
                        if (typeof window === 'undefined' || !window.VTT) return;
                        if (dMods.initVttSpellManager && !window.VTT.spellManager) {
                            window.VTT.spellManager = dMods.initVttSpellManager(window.VTT);
                        }
                        if (dMods.initVttPlayerSheet && !window.VTT.playerSheet) {
                            window.VTT.playerSheet = dMods.initVttPlayerSheet(window.VTT);
                        }
                        if (dMods.initVttCreatureSheet && !window.VTT.creatureSheet) {
                            window.VTT.creatureSheet = dMods.initVttCreatureSheet(window.VTT);
                        }
                        if (dMods.initVttHandouts && !window.VTT.handoutsEngine) {
                            window.VTT.handoutsEngine = dMods.initVttHandouts(window.VTT);
                        }
                        if (dMods.SheetWindowManager && !window.VTT.sheetWindowManager) {
                            window.VTT.sheetWindowManager = dMods.SheetWindowManager;
                        }
                        if (dMods.initVttSheetDock && !window.VTT.sheetDock) {
                            window.VTT.sheetDock = dMods.initVttSheetDock(window.VTT);
                        }
                        if (dMods.initVttRollTables && !window.VTT.rollTablesEngine) {
                            window.VTT.rollTablesEngine = dMods.initVttRollTables(window.VTT);
                        }

                        if (window.SheetWindowManager) {
                            window.SheetWindowManager.onDock((sheetData) => {
                                console.log('[vtt.html] Docking sheet into main VTT:', sheetData);
                                if (!sheetData) return;
                                if (window.VTT.sheetDock?.openSheet) {
                                    window.VTT.sheetDock.openSheet(sheetData);
                                } else if (sheetData.type === 'player' && sheetData.id && window.VTT.playerSheet) {
                                    window.VTT.playerSheet.openSheet(sheetData.id);
                                } else if (window.VTT.creatureSheet) {
                                    window.VTT.creatureSheet.openSheet(
                                        sheetData.monsterData,
                                        sheetData.tokenId,
                                        sheetData.characterId
                                    );
                                }
                            });
                        }

                        // Bestiary and Spells catalogs are now lazy-loaded on demand when their panels/pickers open.
                    } catch (deferredErr) {
                        console.error('Deferred VTT module boot error:', deferredErr);
                    }
                };

                window.VTT._coreModulesInitialized = true;
                const scheduleDeferred =
                    typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
                        ? (cb) => window.requestAnimationFrame(() => setTimeout(cb, 0))
                        : (cb) => setTimeout(cb, 0);
                window.VTT._deferredModulesPromise = new Promise((resolve) => {
                    scheduleDeferred(async () => {
                        await initDeferredPanels();
                        resolve();
                    });
                });

                // Fail-safe initial sync of weather in case map was already loaded
                if (window.VTT.weatherEngine && window.VTT.campaignState?.maps) {
                    const curMapId =
                        (window.VTT.canvasEngine?.getCurrentMapId && window.VTT.canvasEngine.getCurrentMapId()) ||
                        (window.VTT.role === 'GM'
                            ? window.VTT.campaignState.activeGMMapId || window.VTT.campaignState.activeMapId
                            : getPlayerMapOverride(window.VTT.campaignState, window.VTT.username) ||
                              window.VTT.campaignState.activeMapId);
                    const curMap = window.VTT.campaignState.maps[curMapId];
                    if (curMap?.weather) {
                        window.VTT.weatherEngine.setWeather(curMap.weather);
                    }
                }

                // Setup dock callback: when an external tab asks to dock back into tabletop
                if (window.SheetWindowManager) {
                    window.SheetWindowManager.onDock((sheetData) => {
                        console.log('[vtt.html] Docking sheet into main VTT:', sheetData);
                        if (!sheetData) return;
                        if (window.VTT.sheetDock?.openSheet) {
                            window.VTT.sheetDock.openSheet(sheetData);
                        } else if (sheetData.type === 'player' && sheetData.id && window.VTT.playerSheet) {
                            window.VTT.playerSheet.openSheet(sheetData.id);
                        } else if (window.VTT.creatureSheet) {
                            window.VTT.creatureSheet.openSheet(
                                sheetData.monsterData,
                                sheetData.tokenId,
                                sheetData.characterId
                            );
                        }
                    });
                }

                console.log('Joined and VTT loaded!');
                window.VTT._modulesInitialized = true;
                window.VTT._modulesInitializationState = 'initialized';

                // Relay socket emits from popped-out P2P/Static sheet windows & forward live updates
                if (window.SheetWindowManager?.onSocketRelay) {
                    window.SheetWindowManager.onSocketRelay(({ event, args }) => {
                        if (event && window.VTT.socket) {
                            window.VTT.socket.emit(event, ...(Array.isArray(args) ? args : []));
                        }
                    });
                    for (const fwdEvt of [
                        'character:updated',
                        'character:deleted',
                        'token:updated_delta',
                        'chat:msg',
                        'campaign:state-sync'
                    ]) {
                        socket.on(fwdEvt, (...args) => {
                            window.SheetWindowManager.broadcast({ action: 'SHEET_SOCKET_EVENT', event: fwdEvt, args });
                        });
                    }
                }

                // Honor ?openSheet=1&characterId=... deep-links from /prep
                const sp = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
                const openSheetCharId = sp?.get('characterId');
                if (sp?.get('openSheet') === '1' && openSheetCharId) {
                    const ch = window.VTT.campaignState?.characters?.[openSheetCharId];
                    if (ch) {
                        if (ch.monsterData && window.VTT.creatureSheet?.openSheet) {
                            window.VTT.creatureSheet.openSheet(ch.monsterData, null, ch.id);
                        } else if (window.VTT.playerSheet?.openSheet) {
                            window.VTT.playerSheet.openSheet(ch.id);
                        }
                    }
                }
            } catch (err) {
                window.VTT._modulesInitialized = false;
                window.VTT._modulesInitializationState = 'failed';
                console.error('VTT initialization failed:', err);
                const details = document.getElementById('vtt-init-error-details');
                if (details) {
                    details.textContent = err instanceof Error ? err.stack || err.message : String(err);
                }
                const errorOverlay = document.getElementById('vtt-init-error');
                errorOverlay?.classList.remove('vtt-hidden');
                const reloadButton = document.getElementById('btn-vtt-init-reload');
                if (reloadButton) {
                    reloadButton.onclick = () => window.location.reload();
                    reloadButton.focus();
                }
            }
        }
    );

    socket.on('sys_message', (msg) => {
        if (isCancelled) return;
        if (window.VTT.chatEngine) {
            window.VTT.chatEngine.appendSystemMessage(msg.text, msg.timestamp);
        }
    });

    // Private whisper (GM-only rolls from creature sheet)
    socket.on('chat:whisper', (msg) => {
        if (isCancelled) return;
        if (window.VTT.chatEngine) {
            window.VTT.chatEngine.appendWhisperMessage(msg);
        }
    });

    return () => {
        if (isCancelled) return;
        isCancelled = true;
        clearTimeout(connTimeout);
        if (joinHandshakeTimeout) {
            clearTimeout(joinHandshakeTimeout);
            joinHandshakeTimeout = null;
        }
        socket.disconnect();
        if (window.VTT?.socket === socket) {
            window.VTT.socket = null;
        }
        resetBtnJoin();
    };
}
