import {
    campaigns,
    chatLogs,
    serverConfig,
    activeGmTokens,
    isValidGmToken,
    generateGmSessionToken,
    generatePlayerSessionToken,
    revokePlayerSessionToken,
    saveCampaigns,
    saveChat,
    extractSubdomain,
    getOrCreateCampaign,
    sanitizeImportedObject,
    setActiveIo,
    isLoopbackRequest
} from './state.js';
import { verifyPasswordAsync, updateMapProperty, RESERVED_OBJECT_KEYS } from '../utils.js';
import { checkAndRecordGmAuthFailure, clearGmAuthFailures, isGmAuthRateLimited } from './routes/admin.js';
import { registerCampaignBroadcaster } from './routes/campaigns.js';
import { projectChatMessageForUser, normalizeLanguage } from '../vtt/js/shared/chat-languages.js';

let activeIo = null;

export function broadcastCampaignSync(campaignId) {
    if (!activeIo) return;
    const camp = campaigns[campaignId];
    if (!camp) return;
    const room = activeIo.sockets.adapter.rooms.get(campaignId);
    if (!room) return;
    for (const socketId of room) {
        const s = activeIo.sockets.sockets.get(socketId);
        if (s) {
            s.emit('campaign:state-sync', getSanitizedCampaignSync(camp, s.role, s.username, campaignId));
        }
    }
}

export function broadcastCampaignPatch(campaignId, patch) {
    if (!activeIo || !campaignId || !patch) return;
    activeIo.to(campaignId).emit('campaign:patch', patch);
}

function syncPortalTeleportationRecipients({ campaignId, camp, targetMapId, targetMap, affectedOwners }) {
    if (!activeIo || !campaignId || !camp || !targetMap) return;
    const room = activeIo.sockets.adapter.rooms.get(campaignId);
    if (!room) return;
    const affectedLower = new Set(
        Array.from(affectedOwners || [])
            .filter(Boolean)
            .map((u) => String(u).toLowerCase())
    );
    const hasOverrides = affectedLower.size > 0;
    for (const socketId of room) {
        const s = activeIo.sockets.sockets.get(socketId);
        if (!s) continue;
        if (s.role === 'GM') {
            if (hasOverrides && camp.playerMapOverrides) {
                s.emit('campaign:patch', {
                    scope: 'player_map_overrides',
                    playerMapOverrides: { ...camp.playerMapOverrides }
                });
            }
        } else if (s.username && affectedLower.has(String(s.username).toLowerCase())) {
            s.emit('map:full_data', {
                mapId: targetMapId,
                map: sanitizeMapForPlayer(targetMap, s.username)
            });
            s.emit('map:activated', {
                mapId: targetMapId,
                mapName: targetMap.name || 'New Map',
                targetPlayers: [s.username],
                activeMapId: camp.activeMapId
            });
        }
    }
}

function getOnlinePlayersList(campaignId) {
    if (!activeIo) return [];
    const room = activeIo.sockets.adapter.rooms.get(campaignId);
    if (!room) return [];
    const names = new Set();
    for (const socketId of room) {
        const s = activeIo.sockets.sockets.get(socketId);
        if (s?.username && !s.isSubWindow && s.role !== 'GM') {
            names.add(s.username);
        }
    }
    return Array.from(names);
}

function broadcastPresence(campaignId) {
    if (!activeIo) return;
    activeIo.to(campaignId).emit('players:presence', {
        onlinePlayers: getOnlinePlayersList(campaignId)
    });
}

function filterNotesForPlayer(notes, username) {
    return Array.isArray(notes) ? notes.filter((n) => n && (n.isPublic || n.author === username)) : [];
}

function filterTrapsForPlayer(traps) {
    return Array.isArray(traps) ? traps.filter((t) => t && !t.hidden && !t.isSecret && t.layer !== 'gm') : [];
}

function filterPortalsForPlayer(portals) {
    return Array.isArray(portals) ? portals.filter((p) => p && !p.isSecret) : [];
}

function emitToCampaignSockets(campaignId, event, buildPayloadForSocket) {
    if (!activeIo || !campaignId) return;
    const room = activeIo.sockets.adapter.rooms.get(campaignId);
    if (!room) return;
    for (const socketId of room) {
        const s = activeIo.sockets.sockets.get(socketId);
        if (s) {
            const payload = buildPayloadForSocket(s);
            if (payload !== undefined) {
                s.emit(event, payload);
            }
        }
    }
}

function sanitizeTokenForPlayer(tok) {
    if (!tok || tok.layer === 'gm' || tok.isVisible === false || tok.hidden) return null;
    if (tok.gmNotes !== undefined) {
        const clone = { ...tok };
        delete clone.gmNotes;
        return clone;
    }
    return tok;
}

function sanitizeMapForPlayer(mapObj, username) {
    if (!mapObj) return null;
    const playerMap = structuredClone(mapObj);
    if (playerMap.tokens) {
        const safeTokens = {};
        for (const tId in playerMap.tokens) {
            const safeTok = sanitizeTokenForPlayer(playerMap.tokens[tId]);
            if (safeTok) {
                safeTokens[tId] = safeTok;
            }
        }
        playerMap.tokens = safeTokens;
    }
    playerMap.traps = filterTrapsForPlayer(mapObj.traps);
    if (Array.isArray(playerMap.notes)) {
        playerMap.notes = filterNotesForPlayer(playerMap.notes, username);
    }
    if (Array.isArray(playerMap.portals)) {
        playerMap.portals = filterPortalsForPlayer(playerMap.portals);
    }
    return playerMap;
}
// Inactive maps have heavy collections (walls, notes, non-background tokens, lights, shapes)
// stripped, ensuring payloads stay far below Cloudflare's 1MB WebSocket frame limit (<50KB).
function getPlayerMapOverride(camp, username) {
    if (!camp?.playerMapOverrides || !username) return null;
    if (camp.playerMapOverrides[username]) return camp.playerMapOverrides[username];
    const uLower = String(username).toLowerCase();
    for (const key in camp.playerMapOverrides) {
        if (key.toLowerCase() === uLower) return camp.playerMapOverrides[key];
    }
    return null;
}

function getSanitizedCampaignSync(camp, role, username, campaignId = null) {
    if (!camp) return null;
    const cloned = { ...camp };
    if (!cloned.mapOrder && cloned.maps) {
        cloned.mapOrder = Object.keys(cloned.maps);
    }
    if (!cloned.mapFolders) {
        cloned.mapFolders = camp.mapFolders || [];
    }
    if (role !== 'GM') {
        delete cloned.gmCredentials;
        delete cloned.gmPasswordHash;
        delete cloned.activeGMMapId;
        delete cloned.allowedUsers;
        delete cloned.knownPlayers;
        delete cloned.gmUsername;
        const ownOverride = getPlayerMapOverride(camp, username);
        cloned.playerMapOverrides = ownOverride && username ? { [username]: ownOverride } : {};

        if (camp.characters && typeof camp.characters === 'object') {
            const safeChars = {};
            const uLower = String(username || '').toLowerCase();
            for (const cId in camp.characters) {
                const ch = camp.characters[cId];
                if (!ch) continue;
                const isShared =
                    ch.isPublic === true ||
                    (Array.isArray(ch.players) && ch.players.includes('*')) ||
                    (uLower &&
                        (String(ch.owner || '').toLowerCase() === uLower ||
                            String(ch.ownerUsername || '').toLowerCase() === uLower ||
                            (Array.isArray(ch.assignedPlayers) &&
                                ch.assignedPlayers.some((p) => String(p || '').toLowerCase() === uLower)) ||
                            (Array.isArray(ch.players) &&
                                ch.players.some((p) => String(p || '').toLowerCase() === uLower))));
                if (!isShared) continue;
                const cClone = { ...ch };
                delete cClone.gmNotes;
                safeChars[cId] = cClone;
            }
            cloned.characters = safeChars;
        }
        if (Array.isArray(camp.handouts)) {
            cloned.handouts = camp.handouts.filter(
                (h) => h && !h.hidden && !h.isGmOnly && h.visibleToPlayers !== false
            );
        }
        if (Array.isArray(camp.rollTables)) {
            cloned.rollTables = camp.rollTables.filter((t) => t && !t.gmOnly && !t.hidden);
        }
    } else if (cloned.playerMapOverrides) {
        cloned.playerMapOverrides = { ...camp.playerMapOverrides };
    }

    const campId = campaignId || camp.id;
    if (role === 'GM' && activeIo && campId) {
        const room = activeIo.sockets.adapter.rooms.get(campId);
        const online = [];
        if (room) {
            for (const socketId of room) {
                const s = activeIo.sockets.sockets.get(socketId);
                if (s && s.role !== 'GM' && s.username) {
                    online.push(s.username);
                }
            }
        }
        cloned.onlinePlayers = [...new Set(online)];
    }

    // Determine which map IDs need full data for this user
    const activeIds = new Set();
    if (camp.activeMapId) activeIds.add(camp.activeMapId);
    if (role === 'GM' && camp.activeGMMapId) activeIds.add(camp.activeGMMapId);
    const overrideMapId = role !== 'GM' ? getPlayerMapOverride(camp, username) : null;
    if (overrideMapId) {
        activeIds.add(overrideMapId);
    }

    if (camp.maps) {
        cloned.maps = {};
        for (const mapId in camp.maps) {
            const m = camp.maps[mapId];
            if (!m) continue;
            if (!activeIds.has(mapId)) {
                if (role !== 'GM') {
                    cloned.maps[mapId] = {
                        id: m.id,
                        name: m.name,
                        folder: m.folder || '',
                        mapImage: m.mapImage || '',
                        thumbnail: m.thumbnail || m.mapImage || '',
                        gridWidth: m.gridWidth,
                        gridHeight: m.gridHeight,
                        grid: m.grid ? { ...m.grid } : undefined,
                        lightingSettings: m.lightingSettings,
                        weather: m.weather || null,
                        tokens: {},
                        walls: [],
                        notes: [],
                        lights: [],
                        shapes: {},
                        drawings: {},
                        traps: [],
                        portals: Array.isArray(m.portals) ? m.portals.filter((p) => p && !p.isSecret) : []
                    };
                } else {
                    cloned.maps[mapId] = {
                        id: m.id,
                        name: m.name,
                        folder: m.folder || '',
                        mapImage: m.mapImage || '',
                        thumbnail: m.thumbnail || m.mapImage || '',
                        gridWidth: m.gridWidth,
                        gridHeight: m.gridHeight,
                        grid: m.grid ? { ...m.grid } : undefined,
                        lightingSettings: m.lightingSettings,
                        weather: m.weather || null,
                        tokens: m.tokens || {},
                        walls: m.walls || [],
                        notes: [],
                        lights: m.lights || [],
                        shapes: {},
                        drawings: {},
                        traps: [],
                        portals: m.portals || []
                    };
                }
            } else if (role !== 'GM') {
                // Active map for player view: strip GM secrets
                cloned.maps[mapId] = sanitizeMapForPlayer(m, username);
            } else {
                // GM gets full map data
                cloned.maps[mapId] = m;
            }
        }
    }
    return cloned;
}

// Broadcasts campaign:state-sync to each client in the room tailored to their view
function isCharacterControlledBySocket(char, socket) {
    if (!char || !socket) return false;
    if (socket.role === 'GM') return true;
    const username = socket.username;
    if (!username) return false;
    const uLower = username.toLowerCase();

    const matchUser = (val) => typeof val === 'string' && (val === '*' || val.toLowerCase() === uLower);
    const matchArr = (arr) => Array.isArray(arr) && arr.some(matchUser);

    if (matchUser(char.owner) || matchUser(char.ownerUsername)) return true;
    if (matchArr(char.assignedPlayers) || matchArr(char.players)) return true;

    return false;
}

function isTokenControlledBySocket(token, socket, campaign) {
    if (!token || !socket) return false;
    if (socket.role === 'GM') return true;
    const username = socket.username;
    if (!username) return false;
    const uLower = username.toLowerCase();

    const matchUser = (val) => typeof val === 'string' && (val === '*' || val.toLowerCase() === uLower);
    const matchArr = (arr) => Array.isArray(arr) && arr.some(matchUser);

    // Direct ownership on the token object
    if (matchUser(token.owner) || matchUser(token.playerOwner) || matchUser(token.ownerUsername)) {
        return true;
    }
    if (matchArr(token.players) || matchArr(token.assignedPlayers)) {
        return true;
    }

    // Linked character or companion ownership
    const charId = token.characterId || token.sourceCharacterId;
    if (charId && campaign && campaign.characters && campaign.characters[charId]) {
        const char = campaign.characters[charId];
        if (isCharacterControlledBySocket(char, socket)) {
            return true;
        }
    }

    return false;
}

function stripTags(val) {
    if (val === undefined || val === null) return val;
    return String(val).replace(/<[^>]*>/g, '');
}

function stripTagsDeep(val) {
    if (val === undefined || val === null || typeof val === 'number' || typeof val === 'boolean') return val;
    if (typeof val === 'string') return stripTags(val);
    if (Array.isArray(val)) return val.map((item) => stripTagsDeep(item));
    if (typeof val === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(val)) {
            if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
            out[k] = stripTagsDeep(v);
        }
        return out;
    }
    return val;
}

// WebSocket Synchronizer

export function initSocketServer(io) {
    activeIo = io;
    setActiveIo(io);
    registerCampaignBroadcaster(broadcastCampaignSync);

    io.on('connection', (socket) => {
        console.log(`User connected: ${socket.id}`);

        const socketSubdomain = extractSubdomain(socket.handshake.headers.host);

        // Handle player/GM registration to a campaign room
        socket.on(
            'join',
            async ({
                campaignId,
                username,
                role,
                isSubWindow,
                gmPassword,
                gmSessionToken: providedGmSessionToken
            } = {}) => {
                const isLocal = isLoopbackRequest(socket.handshake);
                const rawAddr = String(socket.handshake?.address || '').replace(/^::ffff:/, '');
                const hasProxyFwd = Boolean(
                    socket.handshake?.headers?.['x-forwarded-for'] || socket.handshake?.headers?.['cf-connecting-ip']
                );
                const isPrivateLan =
                    !hasProxyFwd &&
                    (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(rawAddr) ||
                        /^(fc|fd)[0-9a-f]{2}:/i.test(rawAddr));
                let targetCampaignId = campaignId || socketSubdomain || 'default';
                if (RESERVED_OBJECT_KEYS.has(String(targetCampaignId))) {
                    socket.emit('join_rejected', { reason: 'Invalid campaign ID.' });
                    socket.disconnect(true);
                    return;
                }

                // Normalize omitted role to 'Player'; reject any unexpected role value
                const normalizedRole = role === undefined || role === null || role === '' ? 'Player' : role;
                if (normalizedRole !== 'GM' && normalizedRole !== 'Player') {
                    socket.emit('join_rejected', { reason: 'Invalid role specified.', code: 'INVALID_ROLE' });
                    socket.disconnect(true);
                    return;
                }

                if (!campaigns[targetCampaignId]) {
                    if (normalizedRole !== 'GM' && !isLocal && targetCampaignId !== 'default') {
                        socket.emit('join_rejected', { reason: 'Campaign not found on this server.' });
                        socket.disconnect(true);
                        return;
                    }
                    getOrCreateCampaign(targetCampaignId);
                }
                const activeCampId = targetCampaignId;

                const globalGmUser = (serverConfig.gmCredentials?.username || '').trim();
                const hasGlobalGm = !!globalGmUser;

                // GM Role verification
                if (normalizedRole === 'GM') {
                    const hasPasswordHash = !!serverConfig.gmCredentials?.hash;
                    const hasValidSubToken = Boolean(
                        isSubWindow && providedGmSessionToken && isValidGmToken(providedGmSessionToken)
                    );
                    if (isGmAuthRateLimited(socket.handshake)) {
                        socket.emit('join_rejected', {
                            reason: 'Too many failed GM login attempts. Please wait a minute before trying again.',
                            code: 'RATE_LIMITED'
                        });
                        socket.disconnect(true);
                        return;
                    }

                    // 1. Remote GM joins MUST have a configured password and provide valid credentials (or a valid GM session token from subwindow)
                    if (!isLocal) {
                        if (!hasPasswordHash) {
                            console.warn(
                                `[Security] Remote connection from ${socket.handshake.address} attempted GM role without configured server password. Rejecting join.`
                            );
                            socket.emit('join_rejected', {
                                reason: 'Remote Game Master login requires a password configured in the GM Dashboard.',
                                code: 'PASSWORD_REQUIRED'
                            });
                            socket.disconnect(true);
                            return;
                        }
                        if (
                            hasGlobalGm &&
                            String(username || '')
                                .trim()
                                .toLowerCase() !== globalGmUser.toLowerCase()
                        ) {
                            checkAndRecordGmAuthFailure(socket.handshake);
                            socket.emit('join_rejected', {
                                reason: 'You are not the designated Game Master for this server.'
                            });
                            socket.disconnect(true);
                            return;
                        }
                        const isValid =
                            hasValidSubToken ||
                            (await verifyPasswordAsync(
                                gmPassword || '',
                                serverConfig.gmCredentials.salt,
                                serverConfig.gmCredentials.hash
                            ));
                        if (!isValid) {
                            checkAndRecordGmAuthFailure(socket.handshake);
                            socket.emit('join_rejected', {
                                reason: 'Incorrect GM Password.',
                                code: 'INVALID_PASSWORD'
                            });
                            socket.disconnect(true);
                            return;
                        }
                        clearGmAuthFailures(socket.handshake);
                        // Authoritative GM: update campaign's assigned GM username to authenticated GM
                        if (campaigns[activeCampId].gmUsername !== username) {
                            campaigns[activeCampId].gmUsername = username;
                            saveCampaigns();
                        }
                    } else {
                        // 2. Local loopback connection: still enforce configured GM password
                        if (hasPasswordHash) {
                            const isValid =
                                hasValidSubToken ||
                                (await verifyPasswordAsync(
                                    gmPassword || '',
                                    serverConfig.gmCredentials.salt,
                                    serverConfig.gmCredentials.hash
                                ));
                            if (!isValid) {
                                checkAndRecordGmAuthFailure(socket.handshake);
                                socket.emit('join_rejected', {
                                    reason: 'Incorrect GM Password.',
                                    code: 'INVALID_PASSWORD'
                                });
                                socket.disconnect(true);
                                return;
                            }
                            clearGmAuthFailures(socket.handshake);
                        }
                        if (hasGlobalGm) {
                            if (
                                String(username || '')
                                    .trim()
                                    .toLowerCase() !== globalGmUser.toLowerCase()
                            ) {
                                checkAndRecordGmAuthFailure(socket.handshake);
                                socket.emit('join_rejected', {
                                    reason: 'You are not the designated Game Master for this server.'
                                });
                                socket.disconnect(true);
                                return;
                            }
                            if (campaigns[activeCampId].gmUsername !== username) {
                                campaigns[activeCampId].gmUsername = username;
                                saveCampaigns();
                            }
                        } else {
                            // Passwordless fallback on loopback
                            if (!campaigns[activeCampId].gmUsername) {
                                campaigns[activeCampId].gmUsername = username;
                                saveCampaigns();
                            } else if (
                                String(username || '')
                                    .trim()
                                    .toLowerCase() !==
                                String(campaigns[activeCampId].gmUsername || '')
                                    .trim()
                                    .toLowerCase()
                            ) {
                                socket.emit('join_rejected', {
                                    reason: 'You are not the Game Master for this campaign.'
                                });
                                socket.disconnect(true);
                                return;
                            }
                        }
                    }
                }

                // Prevent players from taking the GM's username (case-insensitive & trimmed)
                const cleanJoinUser = String(username || '')
                    .trim()
                    .toLowerCase();
                if (normalizedRole === 'Player') {
                    if (hasGlobalGm && cleanJoinUser === globalGmUser.toLowerCase()) {
                        socket.emit('join_rejected', { reason: 'That username is reserved for the Game Master.' });
                        socket.disconnect(true);
                        return;
                    }
                    const campGm = String(campaigns[activeCampId].gmUsername || '')
                        .trim()
                        .toLowerCase();
                    if (campGm && cleanJoinUser === campGm) {
                        socket.emit('join_rejected', { reason: 'That username is reserved for the Game Master.' });
                        socket.disconnect(true);
                        return;
                    }
                }

                let finalRole = normalizedRole;
                const isLocalPresentation = isLocal && username === 'Presentation Display';
                const isPrivateLanPresentation = isPrivateLan && username === 'Presentation Display';
                if (finalRole === 'Player') {
                    // Enforce allowlist if populated (Presentation Display exemption applies to local loopback & direct LAN)
                    const allowed = campaigns[activeCampId].allowedUsers || [];
                    if (allowed.length > 0 && !allowed.includes(username) && !isLocalPresentation) {
                        if (!isPrivateLanPresentation) {
                            socket.emit('join_rejected', { reason: 'Username not on the allowed list' });
                            socket.disconnect(true);
                            return;
                        }
                    }
                }

                socket.join(activeCampId);
                socket.campaignId = activeCampId;
                socket.username = username;
                socket.role = finalRole;
                socket.isSubWindow = Boolean(
                    isSubWindow && (finalRole === 'GM' || isLocalPresentation || isPrivateLanPresentation)
                );

                if (!campaigns[activeCampId].knownPlayers) {
                    campaigns[activeCampId].knownPlayers = [];
                }
                if (username !== 'Presentation Display' && !campaigns[activeCampId].knownPlayers.includes(username)) {
                    campaigns[activeCampId].knownPlayers.push(username);
                    saveCampaigns();
                }

                console.log(
                    `${username} joined campaign ${activeCampId} as ${finalRole}${socket.isSubWindow ? ' (Sub-Window)' : ''}`
                );

                // Welcome user and send current state (sanitized to avoid 1MB websocket limit)
                const rawChat = (chatLogs[activeCampId] || []).slice(-50);
                const campCharacters = campaigns[activeCampId]?.characters || [];
                const filteredChat =
                    finalRole === 'GM'
                        ? rawChat
                        : rawChat.filter((m) => {
                              if (m.whisperToGM) return m.username === username;
                              if (m.whisperTo) {
                                  const tLower = String(m.whisperTo).toLowerCase().trim();
                                  return (
                                      m.username === username || (username && username.toLowerCase().trim() === tLower)
                                  );
                              }
                              return true;
                          });
                const sanitizedChat = filteredChat.map((m) =>
                    projectChatMessageForUser(m, {
                        role: finalRole,
                        username,
                        characters: campCharacters
                    })
                );

                let gmSessionToken = null;
                if (finalRole === 'GM') {
                    if (isSubWindow && providedGmSessionToken && isValidGmToken(providedGmSessionToken)) {
                        gmSessionToken = providedGmSessionToken;
                    } else {
                        gmSessionToken = generateGmSessionToken();
                        socket.gmSessionToken = gmSessionToken;
                    }
                }
                const playerSessionToken = generatePlayerSessionToken({ campaignId: activeCampId, username });
                socket.playerSessionToken = playerSessionToken;

                socket.emit('joined', {
                    gmSessionToken,
                    playerSessionToken,
                    role: finalRole,
                    userRole: finalRole,
                    campaignState: getSanitizedCampaignSync(campaigns[activeCampId], finalRole, username, activeCampId),
                    chatHistory: sanitizedChat
                });

                // Notify others only if it is a primary window connection
                if (!socket.isSubWindow) {
                    socket.to(activeCampId).emit('sys_message', {
                        text: `${username} has joined the game.`,
                        timestamp: Date.now()
                    });
                    broadcastPresence(activeCampId);
                }
            }
        );

        socket.on('allowlist:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data) return;
            if (socket.role !== 'GM') return;

            campaigns[campaignId].allowedUsers = data.allowedUsers;
            saveCampaigns();

            io.to(campaignId).emit('allowlist:updated', { allowedUsers: data.allowedUsers });
        });

        // Sync handouts
        socket.on('handouts:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data) return;
            if (socket.role !== 'GM') return;

            campaigns[campaignId].handouts = data.handouts;
            saveCampaigns();

            io.to(campaignId).emit('handouts:updated', { handouts: data.handouts });
        });

        // Forward handouts:force_show
        socket.on('handouts:force_show', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !data) return;
            if (socket.role !== 'GM') return;

            io.to(campaignId).emit('handouts:force_show', data);
        });

        // Sync Roll Tables, Asset Tables & Card Decks
        socket.on('rolltables:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data) return;
            if (socket.role !== 'GM') return;

            if (!campaigns[campaignId].rollTables) {
                campaigns[campaignId].rollTables = { tables: [], assetTables: [], decks: [] };
            }
            if (data.rollTables) {
                campaigns[campaignId].rollTables = data.rollTables;
            } else {
                if (data.tables) campaigns[campaignId].rollTables.tables = data.tables;
                if (data.assetTables) campaigns[campaignId].rollTables.assetTables = data.assetTables;
                if (data.decks) campaigns[campaignId].rollTables.decks = data.decks;
            }
            saveCampaigns();
            io.to(campaignId).emit('rolltables:updated', { rollTables: campaigns[campaignId].rollTables });
        });

        // Update single Deck state (drawPile, discardPile, drawnCards)
        socket.on('deck:state_update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data || !data.deckId) return;
            const camp = campaigns[campaignId];
            if (!camp.rollTables || !Array.isArray(camp.rollTables.decks)) return;
            const deck = camp.rollTables.decks.find((d) => d.id === data.deckId);
            if (!deck) return;

            // Check permission: GM or deck allows player draw
            if (socket.role !== 'GM' && !deck.allowPlayers) return;

            if (data.state) {
                deck.state = data.state;
                saveCampaigns();
                io.to(campaignId).emit('deck:state_updated', { deckId: data.deckId, state: data.state });
            }
        });

        // Forward splash:show to all clients in campaign
        socket.on('splash:show', (data) => {
            const { campaignId } = socket;
            if (!campaignId) return;
            if (socket.role !== 'GM') return;

            io.to(campaignId).emit('splash:show', data);
        });

        // Tabletop Pause & X-Card Safety Tool synchronizer
        socket.on('game:set_pause', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            const camp = campaigns[campaignId];

            const requestedPause = !!data?.paused;
            let source = data?.source || (socket.role === 'GM' ? 'gm' : 'xcard');

            if (!requestedPause) {
                // Unpausing: ONLY GM can unpause
                if (socket.role !== 'GM') {
                    console.warn(
                        `[Security] Non-GM player ${socket.username} attempted to unpause campaign ${campaignId}`
                    );
                    return;
                }
                camp.isPaused = false;
                camp.pauseState = {
                    isPaused: false,
                    source: null,
                    by: socket.username || 'GM',
                    at: Date.now()
                };
                saveCampaigns();
                io.to(campaignId).emit('game:pause_state', camp.pauseState);
                console.log(`[Campaign ${campaignId}] Tabletop RESUMED by GM (${socket.username})`);
            } else {
                // Pausing: GM or Player (via X-Card)
                if (socket.role !== 'GM') {
                    source = 'xcard';
                }
                camp.isPaused = true;
                camp.pauseState = {
                    isPaused: true,
                    source: source,
                    by: socket.username || (socket.role === 'GM' ? 'GM' : 'Player'),
                    at: Date.now()
                };
                saveCampaigns();
                io.to(campaignId).emit('game:pause_state', camp.pauseState);
                console.log(
                    `[Campaign ${campaignId}] Tabletop PAUSED (${source}) by ${socket.username} (${socket.role})`
                );
            }
        });

        const PLAYER_FORBIDDEN_TOKEN_FIELDS = new Set([
            '__proto__',
            'constructor',
            'prototype',
            'owner',
            'playerOwner',
            'ownerUsername',
            'players',
            'assignedPlayers',
            'characterId',
            'sourceCharacterId',
            'layer',
            'hidden',
            'isVisible',
            'gmOnly',
            'gmNotes'
        ]);

        function filterPlayerTokenUpdate(payload, existingToken) {
            const clean = sanitizeImportedObject(payload || {});
            for (const k of PLAYER_FORBIDDEN_TOKEN_FIELDS) {
                delete clean[k];
            }
            if (existingToken) {
                for (const k of [
                    'owner',
                    'playerOwner',
                    'ownerUsername',
                    'players',
                    'assignedPlayers',
                    'characterId',
                    'sourceCharacterId',
                    'layer',
                    'hidden',
                    'isVisible',
                    'gmOnly',
                    'gmNotes'
                ]) {
                    if (existingToken[k] !== undefined) {
                        clean[k] = existingToken[k];
                    }
                }
            }
            return clean;
        }

        function filterPlayerTokenDelta(changes) {
            const clean = sanitizeImportedObject(changes || {});
            for (const k of PLAYER_FORBIDDEN_TOKEN_FIELDS) {
                delete clean[k];
            }
            return clean;
        }

        // Sync token state changes (legacy - full state)
        const handleTokensUpdate = (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM' && campaigns[campaignId].isPaused) {
                console.warn(`[Pause] Blocked token:update from player ${socket.username} during active pause`);
                return;
            }

            const mapId =
                data.mapId ||
                (socket.role === 'GM'
                    ? campaigns[campaignId].activeGMMapId || campaigns[campaignId].activeMapId
                    : getPlayerMapOverride(campaigns[campaignId], socket.username) ||
                      campaigns[campaignId].activeMapId);

            // Handle single token format { token } gracefully
            if (data.token && data.token.id && !data.tokens) {
                const targetMapForCheck = campaigns[campaignId].maps?.[mapId];
                const existingOldTok = targetMapForCheck?.tokens?.[data.token.id];
                if (socket.role !== 'GM') {
                    if (!existingOldTok || !isTokenControlledBySocket(existingOldTok, socket, campaigns[campaignId])) {
                        console.warn(
                            `[Security] Unauthorized token update attempt by ${socket.username} for token ${data.token.id}`
                        );
                        return;
                    }
                }

                let wasVisibleToPlayers = false;
                let isVisibleToPlayers = false;
                let tokenSnapshot = null;
                let appliedChanges = data.token;
                if (campaigns[campaignId].maps) {
                    let targetMap = campaigns[campaignId].maps[mapId];
                    let oldTok = targetMap?.tokens?.[data.token.id];
                    if (targetMap) {
                        if (!targetMap.tokens) targetMap.tokens = {};
                        wasVisibleToPlayers = oldTok
                            ? oldTok.layer !== 'gm' && oldTok.isVisible !== false && !oldTok.hidden
                            : false;
                        const rawCloned = JSON.parse(JSON.stringify(data.token));
                        const cloned =
                            socket.role === 'GM'
                                ? sanitizeImportedObject(rawCloned)
                                : filterPlayerTokenUpdate(rawCloned, oldTok);
                        if (!cloned.id) cloned.id = data.token.id;
                        if (cloned._animReq) delete cloned._animReq;
                        targetMap.tokens[data.token.id] = cloned;
                        appliedChanges = cloned;
                        isVisibleToPlayers = cloned.layer !== 'gm' && cloned.isVisible !== false && !cloned.hidden;
                        tokenSnapshot = cloned;
                        saveCampaigns();
                    }
                }

                const room = io.sockets.adapter.rooms.get(campaignId);
                if (room && tokenSnapshot) {
                    for (const socketId of room) {
                        const s = io.sockets.sockets.get(socketId);
                        if (!s) continue;
                        if (s.role === 'GM') {
                            s.emit('token:updated_delta', {
                                mapId,
                                tokenId: data.token.id,
                                changes: appliedChanges,
                                origin: socket.id
                            });
                        } else {
                            if (!wasVisibleToPlayers && isVisibleToPlayers) {
                                s.emit('token:added', {
                                    mapId,
                                    tokenId: data.token.id,
                                    token: tokenSnapshot,
                                    origin: socket.id
                                });
                            } else if (wasVisibleToPlayers && !isVisibleToPlayers) {
                                s.emit('token:deleted', { mapId, tokenId: data.token.id, origin: socket.id });
                            } else if (isVisibleToPlayers) {
                                s.emit('token:updated_delta', {
                                    mapId,
                                    tokenId: data.token.id,
                                    changes: appliedChanges,
                                    origin: socket.id
                                });
                            }
                        }
                    }
                } else {
                    io.to(campaignId).emit('token:updated_delta', {
                        mapId,
                        tokenId: data.token.id,
                        changes: appliedChanges,
                        origin: socket.id
                    });
                }
                return;
            }

            if (campaigns[campaignId].maps && campaigns[campaignId].maps[mapId]) {
                const cloned = sanitizeImportedObject(JSON.parse(JSON.stringify(data.tokens || {})));
                const existingTokens = campaigns[campaignId].maps[mapId].tokens || {};
                for (const id in cloned) {
                    if (socket.role !== 'GM') {
                        const checkTok = existingTokens[id];
                        if (!checkTok || !isTokenControlledBySocket(checkTok, socket, campaigns[campaignId])) {
                            continue;
                        }
                        cloned[id] = filterPlayerTokenUpdate(cloned[id], checkTok);
                    }
                    if (cloned[id]?._animReq) delete cloned[id]._animReq;
                    existingTokens[id] = cloned[id];
                }
                campaigns[campaignId].maps[mapId].tokens = existingTokens;
                saveCampaigns();
            }

            // Broadcast update tailored per recipient role (GM receives all tokens; players receive sanitized tokens)
            const room = io.sockets.adapter.rooms.get(campaignId);
            if (room) {
                const fullTokens = (campaigns[campaignId].maps && campaigns[campaignId].maps[mapId]?.tokens) || {};
                const safeTokens = {};
                for (const tId in fullTokens) {
                    const tok = fullTokens[tId];
                    if (tok && tok.layer !== 'gm' && tok.isVisible !== false && !tok.hidden) {
                        safeTokens[tId] = tok;
                    }
                }
                for (const socketId of room) {
                    const s = io.sockets.sockets.get(socketId);
                    if (s) {
                        const tokensToSend = s.role === 'GM' ? fullTokens : safeTokens;
                        s.emit('token:updated', { mapId, tokens: tokensToSend, origin: socket.id });
                    }
                }
            }
        };
        socket.on('token:update', handleTokensUpdate);
        socket.on('tokens:update', handleTokensUpdate);

        // Add new token
        socket.on('token:add', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data || !data.tokenId) return;
            if (RESERVED_OBJECT_KEYS.has(String(data.tokenId))) return;
            if (socket.role !== 'GM' && campaigns[campaignId].isPaused) {
                console.warn(`[Pause] Blocked token:add from player ${socket.username} during active pause`);
                return;
            }

            const camp = campaigns[campaignId];
            const mapId =
                data.mapId ||
                (socket.role === 'GM'
                    ? camp.activeGMMapId || camp.activeMapId
                    : getPlayerMapOverride(camp, socket.username) || camp.activeMapId);
            if (!mapId || RESERVED_OBJECT_KEYS.has(String(mapId)) || !camp.maps?.[mapId]) return;

            // Security check: Players may only add new tokens they control on accessible maps (cannot overwrite existing tokens or spawn on GM layer)
            if (socket.role !== 'GM') {
                const targetMap = camp.maps[mapId];
                const playerOverride = getPlayerMapOverride(camp, socket.username);
                const hasControlledTokenOnMap = Object.values(targetMap.tokens || {}).some((t) =>
                    isTokenControlledBySocket(t, socket, camp)
                );
                const isAllowedMap =
                    mapId === camp.activeMapId ||
                    mapId === playerOverride ||
                    hasControlledTokenOnMap ||
                    targetMap.isPublic === true;
                if (!isAllowedMap) {
                    console.warn(
                        `[Security] Player ${socket.username} attempted token:add on unauthorized map ${mapId}`
                    );
                    return;
                }
                const existingTarget = targetMap.tokens?.[data.tokenId];
                if (existingTarget) {
                    console.warn(
                        `[Security] Player ${socket.username} attempted token:add overwrite on existing token ${data.tokenId}`
                    );
                    return;
                }
                if (data.token?.layer === 'gm' || data.token?.hidden === true || data.token?.isVisible === false) {
                    console.warn(`[Security] Player ${socket.username} attempted to add hidden/GM token`);
                    return;
                }
                const linkedCharId = data.token?.characterId || data.token?.sourceCharacterId;
                if (linkedCharId) {
                    const linkedChar = camp.characters?.[linkedCharId];
                    if (!linkedChar || !isCharacterControlledBySocket(linkedChar, socket)) {
                        console.warn(
                            `[Security] Player ${socket.username} attempted token:add linked to unowned character ${linkedCharId}`
                        );
                        return;
                    }
                }
                if (data.token && typeof data.token === 'object') {
                    data.token.owner = socket.username;
                    data.token.playerOwner = socket.username;
                    data.token.ownerUsername = socket.username;
                    if (Array.isArray(data.token.players)) {
                        data.token.players = [socket.username];
                    }
                }
            }

            if (campaigns[campaignId].maps && campaigns[campaignId].maps[mapId]) {
                const cloned = sanitizeImportedObject(JSON.parse(JSON.stringify(data.token || {})));
                if (!cloned.id) cloned.id = data.tokenId;
                if (cloned._animReq) delete cloned._animReq;
                if (!campaigns[campaignId].maps[mapId].tokens) campaigns[campaignId].maps[mapId].tokens = {};
                campaigns[campaignId].maps[mapId].tokens[data.tokenId] = cloned;
                saveCampaigns();
            }

            const tokenToSend = campaigns[campaignId].maps?.[mapId]?.tokens?.[data.tokenId] || data.token;
            if (tokenToSend && !tokenToSend.id) tokenToSend.id = data.tokenId;

            const isVisibleToPlayers =
                tokenToSend && tokenToSend.layer !== 'gm' && tokenToSend.isVisible !== false && !tokenToSend.hidden;
            const room = io.sockets.adapter.rooms.get(campaignId);
            if (room) {
                for (const socketId of room) {
                    const s = io.sockets.sockets.get(socketId);
                    if (s && (s.role === 'GM' || isVisibleToPlayers)) {
                        s.emit('token:added', { mapId, tokenId: data.tokenId, token: tokenToSend, origin: socket.id });
                    }
                }
            } else {
                io.to(campaignId).emit('token:added', {
                    mapId,
                    tokenId: data.tokenId,
                    token: tokenToSend,
                    origin: socket.id
                });
            }
        });

        // Update specific fields of an existing token (Delta)
        socket.on('token:update_delta', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM' && campaigns[campaignId].isPaused) {
                console.warn(`[Pause] Blocked token:update_delta from player ${socket.username} during active pause`);
                return;
            }

            let mapId =
                data.mapId ||
                (socket.role === 'GM'
                    ? campaigns[campaignId].activeGMMapId || campaigns[campaignId].activeMapId
                    : getPlayerMapOverride(campaigns[campaignId], socket.username) ||
                      campaigns[campaignId].activeMapId);
            let wasVisibleToPlayers = false;
            let isVisibleToPlayers = false;
            let tokenSnapshot = null;
            let appliedChanges = data.changes;

            if (campaigns[campaignId].maps) {
                let targetMap = campaigns[campaignId].maps[mapId];
                let existingToken = targetMap?.tokens?.[data.tokenId];

                if (existingToken) {
                    // Security check: GM can update any token; Players can only update tokens they control
                    if (socket.role !== 'GM') {
                        const isOwner = isTokenControlledBySocket(existingToken, socket, campaigns[campaignId]);
                        if (!isOwner) {
                            console.warn(
                                `[Security] Unauthorized token delta update attempt by ${socket.username} for token ${data.tokenId}`
                            );
                            return;
                        }
                        appliedChanges = filterPlayerTokenDelta(data.changes);
                    } else {
                        appliedChanges = sanitizeImportedObject(data.changes || {});
                    }

                    wasVisibleToPlayers =
                        existingToken.layer !== 'gm' && existingToken.isVisible !== false && !existingToken.hidden;
                    Object.assign(existingToken, appliedChanges);
                    if (!existingToken.id) existingToken.id = data.tokenId;
                    if (existingToken._animReq) delete existingToken._animReq;
                    isVisibleToPlayers =
                        existingToken.layer !== 'gm' && existingToken.isVisible !== false && !existingToken.hidden;
                    tokenSnapshot = structuredClone(existingToken);
                    saveCampaigns();
                }
            }

            const room = io.sockets.adapter.rooms.get(campaignId);
            if (room && tokenSnapshot) {
                for (const socketId of room) {
                    const s = io.sockets.sockets.get(socketId);
                    if (!s) continue;
                    if (s.role === 'GM') {
                        s.emit('token:updated_delta', {
                            mapId,
                            tokenId: data.tokenId,
                            changes: appliedChanges,
                            origin: socket.id
                        });
                    } else {
                        // Visibility transition routing for non-GM players
                        if (!wasVisibleToPlayers && isVisibleToPlayers) {
                            s.emit('token:added', {
                                mapId,
                                tokenId: data.tokenId,
                                token: tokenSnapshot,
                                origin: socket.id
                            });
                        } else if (wasVisibleToPlayers && !isVisibleToPlayers) {
                            s.emit('token:deleted', { mapId, tokenId: data.tokenId, origin: socket.id });
                        } else if (isVisibleToPlayers) {
                            s.emit('token:updated_delta', {
                                mapId,
                                tokenId: data.tokenId,
                                changes: appliedChanges,
                                origin: socket.id
                            });
                        }
                    }
                }
            } else if (tokenSnapshot) {
                io.to(campaignId).emit('token:updated_delta', {
                    mapId,
                    tokenId: data.tokenId,
                    changes: appliedChanges,
                    origin: socket.id
                });
            }
        });

        // Delete token
        socket.on('token:delete', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM' && campaigns[campaignId].isPaused) {
                console.warn(`[Pause] Blocked token:delete from player ${socket.username} during active pause`);
                return;
            }

            if (!data || !data.tokenId) return;
            const mapId =
                data.mapId ||
                (socket.role === 'GM'
                    ? campaigns[campaignId].activeGMMapId || campaigns[campaignId].activeMapId
                    : getPlayerMapOverride(campaigns[campaignId], socket.username) ||
                      campaigns[campaignId].activeMapId);
            if (
                campaigns[campaignId].maps &&
                campaigns[campaignId].maps[mapId] &&
                campaigns[campaignId].maps[mapId].tokens
            ) {
                const existingToken = campaigns[campaignId].maps[mapId].tokens[data.tokenId];
                if (!existingToken) return;

                // Security check: GM can delete any token; Players can only delete tokens they control
                if (socket.role !== 'GM') {
                    const isOwner = isTokenControlledBySocket(existingToken, socket, campaigns[campaignId]);
                    if (!isOwner) {
                        console.warn(
                            `[Security] Unauthorized token delete attempt by ${socket.username} for token ${data.tokenId}`
                        );
                        return;
                    }
                }

                delete campaigns[campaignId].maps[mapId].tokens[data.tokenId];
                saveCampaigns();
            }

            io.to(campaignId).emit('token:deleted', { mapId, tokenId: data.tokenId, origin: socket.id });
        });

        // Sync grid configuration changes (GM only)
        socket.on('grid:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const targetMapId = updateMapProperty(campaigns, campaignId, data.mapId, 'grid', data.grid);
            if (targetMapId) saveCampaigns();

            io.to(campaignId).emit('grid:updated', {
                mapId: targetMapId || data.mapId || campaigns[campaignId].activeMapId,
                grid: data.grid
            });
        });

        // Sync map background updates (GM only)
        socket.on('map:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const targetMapId = updateMapProperty(campaigns, campaignId, data.mapId, 'mapImage', data.mapImage);
            if (targetMapId) saveCampaigns();

            io.to(campaignId).emit('map:updated', {
                mapId: targetMapId || data.mapId || campaigns[campaignId].activeMapId,
                mapImage: data.mapImage
            });
        });

        // Sync partial map updates from the Edit Map modal (grid dimensions, name, url)
        socket.on('map:edit', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            if (data.mapId && data.updates && campaigns[campaignId].maps[data.mapId]) {
                Object.assign(campaigns[campaignId].maps[data.mapId], data.updates);
                saveCampaigns();
                broadcastCampaignPatch(campaignId, {
                    scope: 'map_meta',
                    mapId: data.mapId,
                    updates: data.updates
                });
            }
        });

        // Reorder maps in campaign (GM only)
        socket.on('map:reorder', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const { mapOrder, mapId, targetMapId, position, folder } = data || {};
            const camp = campaigns[campaignId];
            if (!camp.maps) return;

            if (Array.isArray(mapOrder)) {
                const validIds = mapOrder.filter((id) => camp.maps[id]);
                Object.keys(camp.maps).forEach((id) => {
                    if (!validIds.includes(id)) validIds.push(id);
                });
                camp.mapOrder = validIds;
            } else if (mapId && camp.maps[mapId]) {
                let currentOrder = Array.isArray(camp.mapOrder) ? [...camp.mapOrder] : Object.keys(camp.maps);
                currentOrder = currentOrder.filter((id) => id !== mapId && camp.maps[id]);
                if (targetMapId && camp.maps[targetMapId]) {
                    const targetIdx = currentOrder.indexOf(targetMapId);
                    if (targetIdx !== -1) {
                        const insertIdx = position === 'after' ? targetIdx + 1 : targetIdx;
                        currentOrder.splice(insertIdx, 0, mapId);
                    } else {
                        currentOrder.push(mapId);
                    }
                } else {
                    currentOrder.push(mapId);
                }
                camp.mapOrder = currentOrder;
            }

            if (mapId && camp.maps[mapId] && folder !== undefined) {
                camp.maps[mapId].folder = folder;
            }

            saveCampaigns();
            broadcastCampaignPatch(campaignId, {
                scope: 'map_order',
                mapOrder: camp.mapOrder,
                mapId,
                folder
            });
        });

        // Create a new map folder (GM only)
        socket.on('map:folder-create', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || socket.role !== 'GM') return;
            const folderName = (data?.folder || '').trim();
            if (!folderName || folderName === '__ALL__' || folderName === '__UNCATEGORIZED__') return;
            const camp = campaigns[campaignId];
            if (!camp.mapFolders) camp.mapFolders = [];
            if (!camp.mapFolders.includes(folderName)) {
                camp.mapFolders.push(folderName);
                camp.mapFolders.sort();
                saveCampaigns();
                broadcastCampaignPatch(campaignId, {
                    scope: 'map_folders',
                    mapFolders: camp.mapFolders
                });
            }
        });

        // Rename a map folder (GM only)
        socket.on('map:folder-rename', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || socket.role !== 'GM') return;
            const oldFolder = (data?.oldFolder || '').trim();
            const newFolder = (data?.newFolder || '').trim();
            if (!oldFolder || !newFolder || oldFolder === newFolder) return;
            if (newFolder === '__ALL__' || newFolder === '__UNCATEGORIZED__') return;

            const camp = campaigns[campaignId];
            if (camp.mapFolders) {
                const idx = camp.mapFolders.indexOf(oldFolder);
                if (idx !== -1) {
                    camp.mapFolders[idx] = newFolder;
                    camp.mapFolders.sort();
                }
            }
            if (camp.maps) {
                Object.values(camp.maps).forEach((m) => {
                    if (m.folder === oldFolder) {
                        m.folder = newFolder;
                    }
                });
            }
            saveCampaigns();
            broadcastCampaignPatch(campaignId, {
                scope: 'map_folders',
                mapFolders: camp.mapFolders,
                renamedFrom: oldFolder,
                renamedTo: newFolder
            });
        });

        // Delete a map folder (GM only)
        socket.on('map:folder-delete', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || socket.role !== 'GM') return;
            const folderName = (data?.folder || '').trim();
            const mode = data?.mode || 'uncategorize'; // 'uncategorize' or 'cascade'
            const camp = campaigns[campaignId];
            if (camp.mapFolders) {
                camp.mapFolders = camp.mapFolders.filter((f) => f !== folderName);
            }
            if (camp.maps) {
                if (mode === 'cascade') {
                    const mapsInFolder = Object.values(camp.maps).filter((m) => m.folder === folderName);
                    const remainingMapCount = Object.keys(camp.maps).length - mapsInFolder.length;
                    if (remainingMapCount < 1) {
                        socket.emit(
                            'error',
                            'Cannot delete folder and all maps: a campaign must retain at least one map.'
                        );
                        return;
                    }
                    mapsInFolder.forEach((m) => {
                        const mId = m.id;
                        delete camp.maps[mId];
                        if (camp.mapOrder) {
                            camp.mapOrder = camp.mapOrder.filter((id) => id !== mId);
                        }
                        if (camp.playerMapOverrides) {
                            Object.keys(camp.playerMapOverrides).forEach((u) => {
                                if (camp.playerMapOverrides[u] === mId) delete camp.playerMapOverrides[u];
                            });
                        }
                        if (camp.activeGMMapId === mId) camp.activeGMMapId = camp.activeMapId;
                    });
                } else {
                    Object.values(camp.maps).forEach((m) => {
                        if (m.folder === folderName) m.folder = '';
                    });
                }
            }
            saveCampaigns();
            broadcastCampaignSync(campaignId);
        });

        // Sync wall updates (GM only)
        socket.on('walls:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const targetMapId = updateMapProperty(campaigns, campaignId, data.mapId, 'walls', data.walls);
            if (targetMapId) saveCampaigns();

            io.to(campaignId).emit('walls:updated', {
                mapId: targetMapId || data.mapId || campaigns[campaignId].activeMapId,
                walls: data.walls
            });
        });

        // Dedicated door/window toggle handler (permitted for non-GMs when unlocked)
        socket.on('door:toggle', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data) return;

            const camp = campaigns[campaignId];
            const targetMapId =
                data.mapId ||
                (socket.role === 'GM'
                    ? camp.activeGMMapId || camp.activeMapId
                    : getPlayerMapOverride(camp, socket.username) || camp.activeMapId);

            const map = camp.maps?.[targetMapId];
            if (!map || !Array.isArray(map.walls)) return;

            // Find wall by wallId or wallIdx
            let targetWall = null;
            let resolvedIdx = -1;
            if (data.wallId) {
                resolvedIdx = map.walls.findIndex((w) => w && w.id === data.wallId);
                if (resolvedIdx !== -1) targetWall = map.walls[resolvedIdx];
            }
            if (!targetWall && typeof data.wallIdx === 'number' && map.walls[data.wallIdx]) {
                resolvedIdx = data.wallIdx;
                targetWall = map.walls[resolvedIdx];
            }
            if (!targetWall) return;

            // Validate that the wall is a door or window
            if (targetWall.type !== 'door' && targetWall.type !== 'window') return;

            // Locked and secret doors can only be toggled by the GM
            if ((targetWall.isLocked || targetWall.isSecret) && socket.role !== 'GM') return;

            targetWall.isOpen = !targetWall.isOpen;
            saveCampaigns();

            io.to(campaignId).emit('door:toggled', {
                mapId: targetMapId,
                wallId: targetWall.id,
                wallIdx: resolvedIdx,
                isOpen: targetWall.isOpen
            });
        });

        socket.on('lights:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const targetMapId = updateMapProperty(campaigns, campaignId, data.mapId, 'lights', data.lights);
            if (targetMapId) saveCampaigns();

            io.to(campaignId).emit('lights:updated', {
                mapId: targetMapId || data.mapId || campaigns[campaignId].activeMapId,
                lights: data.lights
            });
        });

        socket.on('notes:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data) return;
            if (socket.role !== 'GM') return;

            const notesList = data.notes || [];
            const targetMapId = updateMapProperty(campaigns, campaignId, data.mapId, 'notes', notesList);
            if (targetMapId) saveCampaigns();

            const outMapId = targetMapId || data.mapId || campaigns[campaignId].activeMapId;
            emitToCampaignSockets(campaignId, 'notes:updated', (s) => ({
                mapId: outMapId,
                notes: s.role === 'GM' ? notesList : filterNotesForPlayer(notesList, s.username)
            }));
        });

        socket.on('traps:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data) return;
            if (socket.role !== 'GM') return;

            const trapsList = data.traps || [];
            const targetMapId = updateMapProperty(campaigns, campaignId, data.mapId, 'traps', trapsList);
            if (targetMapId) saveCampaigns();

            const outMapId = targetMapId || data.mapId || campaigns[campaignId].activeMapId;
            emitToCampaignSockets(campaignId, 'traps:updated', (s) => ({
                mapId: outMapId,
                traps: s.role === 'GM' ? trapsList : filterTrapsForPlayer(trapsList)
            }));
        });

        socket.on('portals:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data) return;
            if (socket.role !== 'GM') return;

            const portalsList = data.portals || [];
            const targetMapId = updateMapProperty(campaigns, campaignId, data.mapId, 'portals', portalsList);
            if (targetMapId) saveCampaigns();

            const outMapId = targetMapId || data.mapId || campaigns[campaignId].activeMapId;
            emitToCampaignSockets(campaignId, 'portals:updated', (s) => ({
                mapId: outMapId,
                portals: s.role === 'GM' ? portalsList : filterPortalsForPlayer(portalsList)
            }));
        });

        socket.on('maptools:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data) return;
            if (socket.role !== 'GM') return;
            let saved = false;
            if (Array.isArray(data.traps)) {
                const mapId = updateMapProperty(campaigns, campaignId, data.mapId, 'traps', data.traps);
                if (mapId) {
                    saved = true;
                    emitToCampaignSockets(campaignId, 'traps:updated', (s) => ({
                        mapId,
                        traps: s.role === 'GM' ? data.traps : filterTrapsForPlayer(data.traps)
                    }));
                }
            }
            if (Array.isArray(data.portals)) {
                const mapId = updateMapProperty(campaigns, campaignId, data.mapId, 'portals', data.portals);
                if (mapId) {
                    saved = true;
                    emitToCampaignSockets(campaignId, 'portals:updated', (s) => ({
                        mapId,
                        portals: s.role === 'GM' ? data.portals : filterPortalsForPlayer(data.portals)
                    }));
                }
            }
            if (saved) saveCampaigns();
        });

        socket.on('trap:trigger', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data) return;
            const camp = campaigns[campaignId];
            const mapId = data.mapId || camp.activeMapId;
            if (!camp.maps || !camp.maps[mapId] || !Array.isArray(camp.maps[mapId].traps)) return;

            const tr = camp.maps[mapId].traps.find((t) => t.id === data.trapId);
            if (!tr) {
                console.warn(
                    `[Security] Rejected trap trigger from ${socket.username}: trap ${data.trapId} not found on map ${mapId}`
                );
                return;
            }

            // Security check: non-GMs can only trigger traps with tokens they control
            let triggeringToken = null;
            if (data.tokenId && camp.maps[mapId].tokens) {
                triggeringToken = camp.maps[mapId].tokens[data.tokenId];
            }
            if (socket.role !== 'GM') {
                if (!triggeringToken || !isTokenControlledBySocket(triggeringToken, socket, camp)) {
                    console.warn(
                        `[Security] Unauthorized trap trigger attempt by ${socket.username} for token ${data.tokenId}`
                    );
                    return;
                }
            }

            tr.isRevealed = true;
            if (!tr.repeatTrigger) tr.isSpent = true;
            saveCampaigns();
            emitToCampaignSockets(campaignId, 'traps:updated', (s) => ({
                mapId,
                traps: s.role === 'GM' ? camp.maps[mapId].traps : filterTrapsForPlayer(camp.maps[mapId].traps)
            }));

            const tokenName =
                (triggeringToken && triggeringToken.name) ||
                (typeof data.tokenName === 'string' ? data.tokenName.slice(0, 50) : 'A creature');
            const trapName = tr.name || 'A concealed trap';

            const chatMsg = {
                id: `chat_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                username: 'SYSTEM',
                role: 'GM',
                text: `**TRAP TRIGGERED:** ${trapName}`,
                roll: data.damageRoll || null,
                trapCard: {
                    trapId: tr.id,
                    trapName: trapName,
                    tokenId: (triggeringToken && triggeringToken.id) || data.tokenId,
                    tokenName: tokenName,
                    saveAbility: tr.saveAbility || data.saveAbility || 'DEX',
                    saveDc: tr.saveDc || data.saveDc || 15,
                    damage: tr.damage || data.damage || '',
                    damageType: tr.damageType || data.damageType || 'piercing',
                    damageRoll: data.damageRoll || null,
                    flavor: tr.flavor || data.flavor || 'A concealed hazard is sprung upon entry!'
                },
                timestamp: Date.now(),
                hidden: false,
                whisperToGM: false
            };
            if (!chatLogs[campaignId]) chatLogs[campaignId] = [];
            chatLogs[campaignId].push(chatMsg);
            if (chatLogs[campaignId].length > 500) chatLogs[campaignId].shift();
            saveChat();
            io.to(campaignId).emit('chat:msg', chatMsg);
            io.to(campaignId).emit('trap:triggered', {
                ...data,
                trapName,
                tokenName,
                saveAbility: tr.saveAbility,
                saveDc: tr.saveDc,
                damage: tr.damage,
                damageType: tr.damageType || data.damageType || 'piercing',
                flavor: tr.flavor
            });
        });

        // Helper to resolve player username for a token
        function resolveTokenPlayerUsername(camp, token) {
            if (!token) return null;
            if (token.owner) return token.owner;
            if (token.playerUsername) return token.playerUsername;
            if (token.characterId && camp.characters && camp.characters[token.characterId]) {
                const c = camp.characters[token.characterId];
                return c.player || c.username || c.owner || null;
            }
            return null;
        }

        function getPortalCenterPoint(portal) {
            if (!portal || !portal.geom) return null;
            const g = portal.geom;
            if (portal.shape === 'rect') {
                return { x: (g.x || 0) + (g.w || 50) / 2, y: (g.y || 0) + (g.h || 50) / 2 };
            } else if (portal.shape === 'circle') {
                return { x: g.cx || 0, y: g.cy || 0 };
            } else if (portal.shape === 'line') {
                return { x: ((g.x1 || 0) + (g.x2 || 0)) / 2, y: ((g.y1 || 0) + (g.y2 || 0)) / 2 };
            } else if (portal.shape === 'polygon' && Array.isArray(g.points) && g.points.length > 0) {
                const total = g.points.reduce((acc, p) => ({ x: acc.x + p.x, y: acc.y + p.y }), { x: 0, y: 0 });
                return { x: total.x / g.points.length, y: total.y / g.points.length };
            }
            return null;
        }

        function validatePortalTransition(camp, sourceMap, targetMapId, token, targetPortalId, socket) {
            if (socket.role === 'GM') return true;
            if (camp.isPaused) return false;
            // Token must be controlled by player
            if (!isTokenControlledBySocket(token, socket, camp)) {
                console.warn(
                    `[Security] Unauthorized portal teleport attempt by ${socket.username} for token ${token.id}`
                );
                return false;
            }
            // Must have a valid non-secret connecting portal on source map targeting targetMapId
            const portals = sourceMap.portals || [];
            const matchingPortal = portals.find((p) => {
                if (!p || p.disabled || p.isLocked || p.locked || p.isSecret) return false;
                const matchesMap = p.targetMapId === targetMapId;
                const matchesPortal = !targetPortalId || !p.targetPortalId || p.targetPortalId === targetPortalId;
                return matchesMap && matchesPortal;
            });
            if (!matchingPortal) {
                console.warn(
                    `[Security] Invalid portal teleport requested by ${socket.username}: no matching portal on map`
                );
                return false;
            }

            // Proximity check: token must be reasonably close to the portal (within 400px / ~8 grid cells)
            const pCenter = getPortalCenterPoint(matchingPortal);
            if (pCenter && typeof token.x === 'number' && typeof token.y === 'number') {
                const distSq =
                    (token.x - pCenter.x) * (token.x - pCenter.x) + (token.y - pCenter.y) * (token.y - pCenter.y);
                if (distSq > 400 * 400) {
                    console.warn(
                        `[Security] Portal teleport distance check failed for ${socket.username} on token ${token.id}`
                    );
                    return false;
                }
            }
            return true;
        }

        socket.on('portal:teleport_inter_map', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            const { sourceMapId, targetMapId, tokenId, targetX, targetY, username, targetPortalId } = data;
            const camp = campaigns[campaignId];
            if (!camp.maps || !camp.maps[sourceMapId] || !camp.maps[targetMapId]) return;

            const sourceMap = camp.maps[sourceMapId];
            const targetMap = camp.maps[targetMapId];
            if (sourceMap.tokens && sourceMap.tokens[tokenId]) {
                const token = sourceMap.tokens[tokenId];
                if (!validatePortalTransition(camp, sourceMap, targetMapId, token, targetPortalId, socket)) {
                    return;
                }

                delete sourceMap.tokens[tokenId];
                token.x = targetX;
                token.y = targetY;
                if (!targetMap.tokens) targetMap.tokens = {};
                targetMap.tokens[tokenId] = token;

                if (!camp.playerMapOverrides) camp.playerMapOverrides = {};
                const tokenOwner = resolveTokenPlayerUsername(camp, token);
                const affectedOwners = new Set();
                if (socket.role === 'GM') {
                    if (tokenOwner) {
                        camp.playerMapOverrides[tokenOwner] = targetMapId;
                        affectedOwners.add(tokenOwner);
                    } else if (username && username !== 'GM') {
                        camp.playerMapOverrides[username] = targetMapId;
                        affectedOwners.add(username);
                    }
                } else if (socket.username) {
                    // Non-GM players can only override their own view
                    camp.playerMapOverrides[socket.username] = targetMapId;
                    affectedOwners.add(socket.username);
                }

                saveCampaigns();
                const isTokenVisibleToPlayers = token.layer !== 'gm' && token.isVisible !== false && !token.hidden;
                const safeTokForPlayer = sanitizeTokenForPlayer(token);
                io.to(campaignId).emit('token:deleted', { mapId: sourceMapId, tokenId, origin: socket.id });
                emitToCampaignSockets(campaignId, 'token:added', (s) => {
                    if (s.role !== 'GM' && !isTokenVisibleToPlayers) return undefined;
                    return {
                        mapId: targetMapId,
                        tokenId,
                        token: s.role === 'GM' ? token : safeTokForPlayer,
                        origin: socket.id
                    };
                });
                syncPortalTeleportationRecipients({
                    campaignId,
                    camp,
                    targetMapId,
                    targetMap,
                    affectedOwners
                });
                emitToCampaignSockets(campaignId, 'portal:teleported', (s) => {
                    if (s.role !== 'GM' && !isTokenVisibleToPlayers) return undefined;
                    return {
                        tokenId,
                        tokenName: token.name || 'Token',
                        sourceMapId,
                        targetMapId,
                        targetPortalId: targetPortalId || null,
                        targetMapName: targetMap.name || 'New Map',
                        targetX,
                        targetY,
                        username: socket.role === 'GM' ? tokenOwner || username : socket.username
                    };
                });
            }
        });

        // Batch inter-map portal teleportation (multi-token transit)
        socket.on('portal:teleport_inter_map_batch', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            const { sourceMapId, targetMapId, targetPortalId, transitions } = data;
            if (!Array.isArray(transitions) || transitions.length === 0) return;
            const camp = campaigns[campaignId];
            if (!camp.maps || !camp.maps[sourceMapId] || !camp.maps[targetMapId]) return;

            const sourceMap = camp.maps[sourceMapId];
            const targetMap = camp.maps[targetMapId];
            if (!sourceMap.tokens) return;
            if (!targetMap.tokens) targetMap.tokens = {};
            if (!camp.playerMapOverrides) camp.playerMapOverrides = {};

            const movedTokens = [];
            const affectedOwners = new Set();

            transitions.forEach((tr) => {
                const { tokenId, targetX, targetY, username, targetPortalId: trPortalId } = tr;
                if (sourceMap.tokens[tokenId]) {
                    const token = sourceMap.tokens[tokenId];
                    if (
                        !validatePortalTransition(
                            camp,
                            sourceMap,
                            targetMapId,
                            token,
                            trPortalId || targetPortalId,
                            socket
                        )
                    ) {
                        return;
                    }

                    delete sourceMap.tokens[tokenId];
                    token.x = targetX;
                    token.y = targetY;
                    targetMap.tokens[tokenId] = token;

                    const owner = resolveTokenPlayerUsername(camp, token);
                    if (socket.role === 'GM') {
                        if (owner) {
                            camp.playerMapOverrides[owner] = targetMapId;
                            affectedOwners.add(owner);
                        } else if (username && username !== 'GM') {
                            camp.playerMapOverrides[username] = targetMapId;
                            affectedOwners.add(username);
                        }
                    } else if (socket.username) {
                        camp.playerMapOverrides[socket.username] = targetMapId;
                        affectedOwners.add(socket.username);
                    }

                    const isVisibleToPlayers = token.layer !== 'gm' && token.isVisible !== false && !token.hidden;
                    movedTokens.push({
                        tokenId,
                        token,
                        isVisibleToPlayers,
                        tokenName: token.name || 'Token',
                        targetPortalId: trPortalId || targetPortalId || null,
                        targetX,
                        targetY,
                        owner: socket.role === 'GM' ? owner || username : socket.username
                    });

                    io.to(campaignId).emit('token:deleted', { mapId: sourceMapId, tokenId, origin: socket.id });
                    emitToCampaignSockets(campaignId, 'token:added', (s) => {
                        if (s.role !== 'GM' && !isVisibleToPlayers) return undefined;
                        return {
                            mapId: targetMapId,
                            tokenId,
                            token: s.role === 'GM' ? token : sanitizeTokenForPlayer(token),
                            origin: socket.id
                        };
                    });
                }
            });

            if (movedTokens.length > 0) {
                saveCampaigns();
                syncPortalTeleportationRecipients({
                    campaignId,
                    camp,
                    targetMapId,
                    targetMap,
                    affectedOwners
                });
                emitToCampaignSockets(campaignId, 'portal:teleported_batch', (s) => {
                    const filtered =
                        s.role === 'GM'
                            ? movedTokens
                            : movedTokens
                                  .filter((mt) => mt.isVisibleToPlayers)
                                  .map((mt) => ({ ...mt, token: sanitizeTokenForPlayer(mt.token) }));
                    if (filtered.length === 0) return undefined;
                    return {
                        sourceMapId,
                        targetMapId,
                        targetPortalId: targetPortalId || null,
                        targetMapName: targetMap.name || 'New Map',
                        tokens: filtered
                    };
                });
                // Also emit individual notifications for compatibility with toast banners
                movedTokens.forEach((mt) => {
                    emitToCampaignSockets(campaignId, 'portal:teleported', (s) => {
                        if (s.role !== 'GM' && !mt.isVisibleToPlayers) return undefined;
                        return {
                            tokenId: mt.tokenId,
                            tokenName: mt.tokenName,
                            sourceMapId,
                            targetMapId,
                            targetPortalId: mt.targetPortalId || targetPortalId || null,
                            targetMapName: targetMap.name || 'New Map',
                            targetX: mt.targetX,
                            targetY: mt.targetY,
                            username: mt.owner || socket.username
                        };
                    });
                });
            }
        });

        // Sync combat initiative
        socket.on('initiative:update', (data) => {
            try {
                const { campaignId, role } = socket;
                if (!campaignId || !campaigns[campaignId] || !data || !data.initiative) return;
                const camp = campaigns[campaignId];

                if (role === 'GM') {
                    camp.initiative = data.initiative;
                } else {
                    if (camp.isPaused) return;
                    const currentInit = camp.initiative || {
                        combatants: [],
                        currentRound: 1,
                        activeTurnIndex: -1,
                        isVisible: false
                    };
                    const existingCombatants = Array.isArray(currentInit.combatants) ? [...currentInit.combatants] : [];
                    const incomingCombatants = Array.isArray(data.initiative.combatants)
                        ? data.initiative.combatants
                        : [];

                    // Filter incoming combatants: players can only add/update combatants for characters/tokens they control
                    const allowedNewCombatants = incomingCombatants.filter((c) => {
                        if (!c || typeof c !== 'object') return false;
                        if (c.tokenId) {
                            for (const mId in camp.maps || {}) {
                                const tok = camp.maps[mId]?.tokens?.[c.tokenId];
                                if (tok && isTokenControlledBySocket(tok, socket, camp)) return true;
                            }
                        }
                        if (c.characterId && camp.characters?.[c.characterId]) {
                            return isCharacterControlledBySocket(camp.characters[c.characterId], socket);
                        }
                        // Fallback: check if combatant name matches any character controlled by the user
                        if (typeof c.name === 'string' && c.name.trim()) {
                            const cNameLower = c.name.trim().toLowerCase();
                            for (const charId in camp.characters || {}) {
                                const ch = camp.characters[charId];
                                if (ch && typeof ch.name === 'string' && ch.name.toLowerCase() === cNameLower) {
                                    if (isCharacterControlledBySocket(ch, socket)) return true;
                                }
                            }
                        }
                        return false;
                    });

                    // Helper to check if an existing combatant is controlled by this socket
                    const isExistingCombatantControlled = (ec) => {
                        if (!ec) return false;
                        if (ec.tokenId) {
                            for (const mId in camp.maps || {}) {
                                const tok = camp.maps[mId]?.tokens?.[ec.tokenId];
                                if (tok && isTokenControlledBySocket(tok, socket, camp)) return true;
                            }
                        }
                        if (ec.characterId && camp.characters?.[ec.characterId]) {
                            return isCharacterControlledBySocket(camp.characters[ec.characterId], socket);
                        }
                        if (typeof ec.name === 'string' && ec.name.trim()) {
                            const ecNameLower = ec.name.trim().toLowerCase();
                            for (const charId in camp.characters || {}) {
                                const ch = camp.characters[charId];
                                if (ch && typeof ch.name === 'string' && ch.name.toLowerCase() === ecNameLower) {
                                    if (isCharacterControlledBySocket(ch, socket)) return true;
                                }
                            }
                        }
                        return false;
                    };

                    // Upsert allowed combatants into existing combatants list without touching others
                    allowedNewCombatants.forEach((rawAllowed) => {
                        const allowed = sanitizeImportedObject(rawAllowed);
                        if (!allowed || typeof allowed !== 'object') return;
                        if (typeof allowed.name === 'string') {
                            allowed.name = stripTags(allowed.name).slice(0, 100);
                        }
                        if (allowed.score !== undefined) {
                            const numScore = parseFloat(allowed.score);
                            allowed.score = Number.isFinite(numScore) ? Math.max(-100, Math.min(1000, numScore)) : 0;
                        }
                        const allowedNameLower = typeof allowed.name === 'string' ? allowed.name.toLowerCase() : null;

                        const matchIdx = existingCombatants.findIndex((ec) => {
                            if (!ec) return false;
                            const ecNameLower = typeof ec.name === 'string' ? ec.name.toLowerCase() : null;
                            const matchesId = allowed.id && ec.id === allowed.id;
                            const matchesToken = allowed.tokenId && ec.tokenId === allowed.tokenId;
                            const matchesName = allowedNameLower && ecNameLower && allowedNameLower === ecNameLower;
                            if (matchesId || matchesToken || matchesName) {
                                // CRITICAL: Only allow matching if the target combatant is also controlled by this player!
                                return isExistingCombatantControlled(ec);
                            }
                            return false;
                        });

                        if (matchIdx !== -1) {
                            const target = existingCombatants[matchIdx];
                            existingCombatants[matchIdx] = {
                                ...target,
                                ...allowed,
                                id: target.id,
                                tokenId: target.tokenId || allowed.tokenId,
                                characterId: target.characterId || allowed.characterId
                            };
                        } else {
                            existingCombatants.push(allowed);
                        }
                    });

                    // Sort descending
                    existingCombatants.sort((a, b) => (parseFloat(b.score) || 0) - (parseFloat(a.score) || 0));

                    camp.initiative = {
                        ...currentInit,
                        combatants: existingCombatants
                    };
                }

                saveCampaigns();

                io.to(campaignId).emit('initiative:updated', { initiative: camp.initiative });
            } catch (err) {
                console.error('[Socket] Error handling initiative:update:', err);
            }
        });

        // Sync initiative settings (e.g. visibility toggle to players - GM only)
        socket.on('initiative:settings', (settings) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            if (settings && typeof settings.visible === 'boolean') {
                if (!campaigns[campaignId].initiative) {
                    campaigns[campaignId].initiative = {
                        combatants: [],
                        currentRound: 1,
                        activeTurnIndex: -1,
                        isVisible: false
                    };
                }
                campaigns[campaignId].initiative.isVisible = settings.visible;
                saveCampaigns();
            }

            io.to(campaignId).emit('initiative:settings', settings);
        });

        // Sync persistent shapes/effects
        socket.on('shapes:update', (data) => {
            const { campaignId, role, username } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            const camp = campaigns[campaignId];
            if (role !== 'GM' && camp.isPaused) return;
            const targetMapId = data.mapId || camp.activeMapId;
            const currentMap = camp.maps?.[targetMapId];
            if (!currentMap) return;

            let finalShapes = data.shapes;
            if (role !== 'GM') {
                const existingShapes = currentMap.shapes || {};
                const mergedShapes = { ...existingShapes };
                const newShapes = data.shapes || {};

                for (const id in existingShapes) {
                    if (RESERVED_OBJECT_KEYS.has(id)) continue;
                    const s = existingShapes[id];
                    if (s && s.ownerUsername && s.ownerUsername.toLowerCase() === (username || '').toLowerCase()) {
                        if (!newShapes[id]) {
                            delete mergedShapes[id];
                        }
                    }
                }

                for (const id in newShapes) {
                    if (RESERVED_OBJECT_KEYS.has(id)) continue;
                    const s = newShapes[id];
                    const existing = existingShapes[id];
                    if (
                        existing &&
                        (!existing.ownerUsername ||
                            existing.ownerUsername.toLowerCase() !== (username || '').toLowerCase())
                    ) {
                        continue;
                    }
                    mergedShapes[id] = {
                        ...sanitizeImportedObject(s),
                        ownerUsername: username
                    };
                }
                finalShapes = mergedShapes;
            }

            const savedMapId = updateMapProperty(campaigns, campaignId, targetMapId, 'shapes', finalShapes);
            if (savedMapId) saveCampaigns();

            io.to(campaignId).emit('shapes:updated', {
                mapId: savedMapId || targetMapId,
                shapes: finalShapes,
                origin: socket.id
            });
        });

        // Delta sync for persistent object-keyed map layers (shapes, drawings)
        socket.on('map:layer_delta', (data) => {
            const { campaignId, role, username } = socket;
            if (!campaignId || !campaigns[campaignId] || !data) return;
            const camp = campaigns[campaignId];
            if (role !== 'GM' && camp.isPaused) return;
            const layer = data.layer;
            if (layer !== 'shapes' && layer !== 'drawings') return;
            const id = typeof data.id === 'string' ? data.id : '';
            if (!id || RESERVED_OBJECT_KEYS.has(id)) return;
            const op = data.op === 'delete' ? 'delete' : 'upsert';
            const targetMapId = data.mapId || camp.activeMapId;
            const currentMap = camp.maps?.[targetMapId];
            if (!currentMap) return;
            if (!currentMap[layer] || typeof currentMap[layer] !== 'object') {
                currentMap[layer] = {};
            }
            const layerMap = currentMap[layer];
            const existing = layerMap[id];
            if (role !== 'GM') {
                if (
                    existing &&
                    (!existing.ownerUsername || existing.ownerUsername.toLowerCase() !== (username || '').toLowerCase())
                ) {
                    return;
                }
            }
            let outItem = null;
            if (op === 'delete') {
                delete layerMap[id];
            } else {
                const sanitized = sanitizeImportedObject(data.item || {});
                if (role !== 'GM') sanitized.ownerUsername = username;
                if (!sanitized.id) sanitized.id = id;
                layerMap[id] = sanitized;
                outItem = sanitized;
            }
            saveCampaigns();
            io.to(campaignId).emit('map:layer_delta', {
                mapId: targetMapId,
                layer,
                op,
                id,
                item: outItem,
                origin: socket.id
            });
        });

        // Sync persistent drawings/paint objects
        socket.on('drawings:update', (data) => {
            const { campaignId, role, username } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            const camp = campaigns[campaignId];
            if (role !== 'GM' && camp.isPaused) return;
            const targetMapId = data.mapId || camp.activeMapId;
            const currentMap = camp.maps?.[targetMapId];
            if (!currentMap) return;

            let finalDrawings = data.drawings;
            if (role !== 'GM') {
                const existingDrawings = currentMap.drawings || {};
                const mergedDrawings = { ...existingDrawings };
                const newDrawings = data.drawings || {};

                for (const id in existingDrawings) {
                    if (RESERVED_OBJECT_KEYS.has(id)) continue;
                    const d = existingDrawings[id];
                    if (d && d.ownerUsername && d.ownerUsername.toLowerCase() === (username || '').toLowerCase()) {
                        if (!newDrawings[id]) {
                            delete mergedDrawings[id];
                        }
                    }
                }

                for (const id in newDrawings) {
                    if (RESERVED_OBJECT_KEYS.has(id)) continue;
                    const d = newDrawings[id];
                    const existing = existingDrawings[id];
                    if (
                        existing &&
                        (!existing.ownerUsername ||
                            existing.ownerUsername.toLowerCase() !== (username || '').toLowerCase())
                    ) {
                        continue;
                    }
                    mergedDrawings[id] = {
                        ...sanitizeImportedObject(d),
                        ownerUsername: username
                    };
                }
                finalDrawings = mergedDrawings;
            }

            const savedMapId = updateMapProperty(campaigns, campaignId, targetMapId, 'drawings', finalDrawings);
            if (savedMapId) saveCampaigns();

            io.to(campaignId).emit('drawings:updated', {
                mapId: savedMapId || targetMapId,
                drawings: finalDrawings,
                origin: socket.id
            });
        });

        // Sync HP bar visibilities & settings (GM only)
        socket.on('settings:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            campaigns[campaignId].settings = data.settings;
            saveCampaigns();

            io.to(campaignId).emit('settings:updated', { settings: data.settings });
        });

        // Create or update a character
        socket.on('character:update', (data) => {
            const { campaignId } = socket;
            if (
                !campaignId ||
                !campaigns[campaignId] ||
                !data ||
                !data.character ||
                typeof data.character !== 'object'
            ) {
                return;
            }
            if (!campaigns[campaignId].characters) campaigns[campaignId].characters = {};

            const sanitizedCharacter = sanitizeImportedObject(data.character);
            const charId = sanitizedCharacter?.id;
            if (!charId || RESERVED_OBJECT_KEYS.has(String(charId))) return;

            if (socket.role !== 'GM') {
                if (campaigns[campaignId].isPaused) return;
                const existing = campaigns[campaignId].characters[charId];
                if (existing) {
                    const isOwner = isCharacterControlledBySocket(existing, socket);
                    if (!isOwner) {
                        console.warn(
                            `[Security] Unauthorized character update attempt by ${socket.username} for character ${charId}`
                        );
                        return;
                    }
                    sanitizedCharacter.owner = existing.owner;
                    sanitizedCharacter.ownerUsername = existing.ownerUsername;
                    sanitizedCharacter.assignedPlayers = existing.assignedPlayers;
                    sanitizedCharacter.players = existing.players;
                    if (existing.isCompanion) {
                        sanitizedCharacter.isCompanion = true;
                    } else {
                        delete sanitizedCharacter.isCompanion;
                    }
                    if (existing.isCustomNpc) {
                        sanitizedCharacter.isCustomNpc = true;
                    } else {
                        delete sanitizedCharacter.isCustomNpc;
                    }
                    if (existing.monsterData !== undefined) {
                        sanitizedCharacter.monsterData = existing.monsterData;
                    } else {
                        delete sanitizedCharacter.monsterData;
                    }
                } else {
                    const ownedCount = Object.values(campaigns[campaignId].characters).filter((ch) =>
                        isCharacterControlledBySocket(ch, socket)
                    ).length;
                    if (ownedCount >= 10) return;
                    if (sanitizedCharacter.isCompanion || sanitizedCharacter.isCustomNpc) {
                        console.warn(
                            `[Security] Non-GM user ${socket.username} attempted to create companion/NPC ${charId}`
                        );
                    }
                    delete sanitizedCharacter.isCompanion;
                    delete sanitizedCharacter.isCustomNpc;
                    delete sanitizedCharacter.monsterData;
                    sanitizedCharacter.owner = socket.username;
                    sanitizedCharacter.ownerUsername = socket.username;
                    sanitizedCharacter.assignedPlayers = [socket.username];
                    sanitizedCharacter.players = [socket.username];
                }
            }

            campaigns[campaignId].characters[charId] = sanitizedCharacter;
            saveCampaigns();

            emitToCampaignSockets(campaignId, 'character:updated', (s) => {
                if (s.role === 'GM') {
                    return { character: sanitizedCharacter, origin: socket.id };
                }
                const canSee =
                    sanitizedCharacter.isPublic === true ||
                    (Array.isArray(sanitizedCharacter.players) && sanitizedCharacter.players.includes('*')) ||
                    isCharacterControlledBySocket(sanitizedCharacter, s);
                if (!canSee) return undefined;
                const safeChar = { ...sanitizedCharacter };
                delete safeChar.gmNotes;
                return { character: safeChar, origin: socket.id };
            });
        });

        // Delete a character
        socket.on('character:delete', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !campaigns[campaignId].characters || !data || !data.id) return;
            if (RESERVED_OBJECT_KEYS.has(String(data.id))) return;

            const existing = campaigns[campaignId].characters[data.id];
            if (!existing) return;

            if (socket.role !== 'GM') {
                if (campaigns[campaignId].isPaused) return;
                const isOwner = isCharacterControlledBySocket(existing, socket);
                if (!isOwner) {
                    console.warn(
                        `[Security] Unauthorized character delete attempt by ${socket.username} for character ${data.id}`
                    );
                    return;
                }
            }

            delete campaigns[campaignId].characters[data.id];
            saveCampaigns();

            // Broadcast delete to everyone (including sender)
            io.to(campaignId).emit('character:deleted', { id: data.id });
        });

        // Create a new map (GM only)
        socket.on('map:create', (data) => {
            const { campaignId } = socket;
            console.log(`[map:create] received - campaignId=${campaignId}, role=${socket.role}, name=${data?.name}`);
            if (!campaignId || !campaigns[campaignId]) {
                console.log(`[map:create] REJECTED: no campaignId or campaign not found`);
                return;
            }
            if (socket.role !== 'GM') {
                console.log(`[map:create] REJECTED: socket.role is "${socket.role}", expected "GM"`);
                return;
            }

            const mapId = `map_${campaignId}_${Date.now()}`;
            const newMap = {
                id: mapId,
                name: data.name || 'Unnamed Map',
                folder: (data.folder || '').trim(),
                mapImage: data.mapImage || '',
                thumbnail: data.thumbnail || data.mapImage || '',
                gridWidth: data.gridWidth,
                gridHeight: data.gridHeight,
                grid: data.grid || { size: 50, offsetX: 0, offsetY: 0, scale: 1, feetPerSquare: 5, type: 'square' },
                tokens: data.tokens || {},
                walls: data.walls || [],
                notes: data.notes || [],
                lights: data.lights || [],
                shapes: data.shapes || {},
                drawings: data.drawings || {},
                traps: data.traps || [],
                portals: data.portals || []
            };

            if (!campaigns[campaignId].maps) campaigns[campaignId].maps = {};
            campaigns[campaignId].maps[mapId] = newMap;
            if (!campaigns[campaignId].mapOrder)
                campaigns[campaignId].mapOrder = Object.keys(campaigns[campaignId].maps).filter((id) => id !== mapId);
            if (!campaigns[campaignId].mapOrder.includes(mapId)) campaigns[campaignId].mapOrder.push(mapId);
            campaigns[campaignId].activeGMMapId = mapId; // GM previews new map instantly
            saveCampaigns();

            console.log(
                `[map:create] SUCCESS: created map "${newMap.name}" (${mapId}), broadcasting campaign:state-sync to room ${campaignId}`
            );
            broadcastCampaignSync(campaignId);
        });

        // Bulk create multiple maps in a single transaction without switching GM active map (GM only)
        socket.on('map:bulk-create', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || socket.role !== 'GM') return;
            const mapList = Array.isArray(data?.maps) ? data.maps : [];
            if (mapList.length === 0) return;

            const camp = campaigns[campaignId];
            if (!camp.maps) camp.maps = {};
            if (!camp.mapOrder) camp.mapOrder = Object.keys(camp.maps);

            const targetFolder = (data?.targetFolder || '').trim();
            if (targetFolder && targetFolder !== '__ALL__' && targetFolder !== '__UNCATEGORIZED__') {
                if (!camp.mapFolders) camp.mapFolders = [];
                if (!camp.mapFolders.includes(targetFolder)) {
                    camp.mapFolders.push(targetFolder);
                    camp.mapFolders.sort();
                }
            }

            mapList.forEach((m, idx) => {
                const mapId = `map_${campaignId}_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 5)}`;
                const newMap = {
                    id: mapId,
                    name: m.name || `Imported Map ${idx + 1}`,
                    folder: (m.folder || targetFolder || '').trim(),
                    mapImage: m.mapImage || '',
                    thumbnail: m.thumbnail || m.mapImage || '',
                    gridWidth: m.gridWidth,
                    gridHeight: m.gridHeight,
                    grid: m.grid || { size: 50, offsetX: 0, offsetY: 0, scale: 1, feetPerSquare: 5, type: 'square' },
                    tokens: m.tokens || {},
                    walls: m.walls || [],
                    notes: m.notes || [],
                    lights: m.lights || [],
                    shapes: m.shapes || {},
                    drawings: m.drawings || {},
                    traps: m.traps || [],
                    portals: m.portals || []
                };
                camp.maps[mapId] = newMap;
                if (!camp.mapOrder.includes(mapId)) {
                    camp.mapOrder.push(mapId);
                }
            });

            saveCampaigns();
            console.log(`[map:bulk-create] SUCCESS: created ${mapList.length} maps in room ${campaignId}`);
            broadcastCampaignSync(campaignId);
        });

        // Duplicate an existing map (GM only)
        socket.on('map:duplicate', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const { mapId } = data || {};
            const sourceMap = campaigns[campaignId].maps?.[mapId];
            if (!sourceMap) return;

            const newMapId = `map_${campaignId}_${Date.now()}`;
            const cloned = JSON.parse(JSON.stringify(sourceMap));
            cloned.id = newMapId;
            cloned.name = `${sourceMap.name || 'Map'} (Copy)`;

            // Ensure cloned tokens have new IDs if needed so token state is independent
            if (cloned.tokens && typeof cloned.tokens === 'object') {
                const remappedTokens = {};
                for (const [tId, tVal] of Object.entries(cloned.tokens)) {
                    const newTId = `token_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
                    remappedTokens[newTId] = { ...tVal, id: newTId };
                }
                cloned.tokens = remappedTokens;
            }

            // Remap portals, traps, lights IDs and unlink cross-map portal links
            if (Array.isArray(cloned.portals)) {
                cloned.portals = cloned.portals.map((p) => ({
                    ...p,
                    id: `portal_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
                    targetPortalId: null
                }));
            }
            if (Array.isArray(cloned.traps)) {
                cloned.traps = cloned.traps.map((tr) => ({
                    ...tr,
                    id: `trap_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`
                }));
            }
            if (Array.isArray(cloned.lights)) {
                cloned.lights = cloned.lights.map((l) => ({
                    ...l,
                    id: `light_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`
                }));
            }

            campaigns[campaignId].maps[newMapId] = cloned;
            if (!campaigns[campaignId].mapOrder)
                campaigns[campaignId].mapOrder = Object.keys(campaigns[campaignId].maps).filter(
                    (id) => id !== newMapId
                );
            const srcIdx = campaigns[campaignId].mapOrder.indexOf(mapId);
            if (srcIdx !== -1) {
                campaigns[campaignId].mapOrder.splice(srcIdx + 1, 0, newMapId);
            } else {
                campaigns[campaignId].mapOrder.push(newMapId);
            }
            saveCampaigns();
            console.log(
                `[map:duplicate] SUCCESS: duplicated map "${sourceMap.name}" into "${cloned.name}" (${newMapId})`
            );
            broadcastCampaignSync(campaignId);
        });

        // Rename a map (GM only)
        socket.on('map:rename', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const { mapId, name } = data;
            if (campaigns[campaignId].maps && campaigns[campaignId].maps[mapId]) {
                campaigns[campaignId].maps[mapId].name = name;
                saveCampaigns();
            }

            broadcastCampaignPatch(campaignId, {
                scope: 'map_meta',
                mapId,
                updates: { name }
            });
        });

        // Delete a map (GM only)
        socket.on('map:delete', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const { mapId } = data || {};
            const camp = campaigns[campaignId];
            if (camp.maps && camp.maps[mapId]) {
                // Safeguard 1: Disallow deleting the only remaining map
                if (Object.keys(camp.maps).length <= 1) {
                    socket.emit(
                        'error',
                        'Cannot delete the only map in the campaign. A campaign must retain at least one map.'
                    );
                    return;
                }

                // Safeguard 2: Check active connected player sockets in this campaign room
                const room = io.sockets.adapter.rooms.get(campaignId);
                let activeConnectedViewing = false;
                if (room) {
                    for (const sId of room) {
                        const s = io.sockets.sockets.get(sId);
                        if (s && s.role !== 'GM') {
                            const effectivePlayerMap = getPlayerMapOverride(camp, s.username) || camp.activeMapId;
                            if (effectivePlayerMap === mapId) {
                                activeConnectedViewing = true;
                                break;
                            }
                        }
                    }
                }

                if (activeConnectedViewing || (camp.activeMapId === mapId && room && room.size > 1)) {
                    socket.emit(
                        'error',
                        'Cannot delete map while players are actively viewing it. Move players to another map first.'
                    );
                    return;
                }

                // Auto-prune offline player overrides that were mapped to this map
                if (camp.playerMapOverrides) {
                    for (const [user, targetId] of Object.entries(camp.playerMapOverrides)) {
                        if (targetId === mapId) {
                            delete camp.playerMapOverrides[user];
                        }
                    }
                }

                delete camp.maps[mapId];
                if (camp.mapOrder) {
                    camp.mapOrder = camp.mapOrder.filter((id) => id !== mapId);
                }
                const remainingMapIds = Object.keys(camp.maps);
                if (camp.activeMapId === mapId) {
                    camp.activeMapId = remainingMapIds[0];
                }
                if (camp.activeGMMapId === mapId) {
                    camp.activeGMMapId = camp.activeMapId;
                }
                saveCampaigns();
            }

            broadcastCampaignSync(campaignId);
        });

        // GM switches local viewed map (GM only)
        const handleMapSwitchGm = (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const { mapId } = data || {};
            const camp = campaigns[campaignId];
            if (camp.maps && camp.maps[mapId]) {
                camp.activeGMMapId = mapId;
                saveCampaigns();
            }

            socket.emit(
                'campaign:state-sync',
                getSanitizedCampaignSync(camp, socket.role, socket.username, campaignId)
            );
        };
        socket.on('map:switch-gm', handleMapSwitchGm);
        socket.on('map:switch', handleMapSwitchGm); // Backwards-compatibility alias

        // Player switches map (e.g. via token locator to jump to a map where they control a token)
        const handleMapSwitchPlayer = (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;

            const { mapId } = data || {};
            const camp = campaigns[campaignId];
            if (!camp.maps || !camp.maps[mapId]) return;

            // Security check: If not GM, ensure player controls at least one token on target map
            if (socket.role !== 'GM') {
                const targetTokens = camp.maps[mapId].tokens || {};
                const controlsToken = Object.values(targetTokens).some((tok) =>
                    isTokenControlledBySocket(tok, socket, camp)
                );
                if (!controlsToken) {
                    console.warn(`[Security] Player ${socket.username} attempted unauthorized map switch to ${mapId}`);
                    return;
                }
            }

            if (!camp.playerMapOverrides) camp.playerMapOverrides = {};
            camp.playerMapOverrides[socket.username] = mapId;
            saveCampaigns();

            broadcastCampaignSync(campaignId);
        };
        socket.on('map:switch-player', handleMapSwitchPlayer);
        socket.on('player:map_override', handleMapSwitchPlayer); // Backwards-compatibility alias

        // Client updates campaign settings/activeGMMapId
        socket.on('campaign:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const camp = campaigns[campaignId];
            if (data.activeGMMapId && camp.maps && camp.maps[data.activeGMMapId]) {
                camp.activeGMMapId = data.activeGMMapId;
                saveCampaigns();
                socket.emit(
                    'campaign:state-sync',
                    getSanitizedCampaignSync(camp, socket.role, socket.username, campaignId)
                );
            }
        });

        // Activate map for players (GM only)
        socket.on('map:activate-players', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            if (socket.role !== 'GM') return;

            const { mapId, targetPlayers } = data; // targetPlayers = array of usernames, or 'all', or undefined
            const camp = campaigns[campaignId];
            if (camp.maps && camp.maps[mapId]) {
                const isAll =
                    !targetPlayers ||
                    targetPlayers === 'all' ||
                    (Array.isArray(targetPlayers) &&
                        camp.knownPlayers &&
                        camp.knownPlayers.length > 0 &&
                        camp.knownPlayers.every((p) => targetPlayers.includes(p)));

                if (isAll) {
                    camp.activeMapId = mapId;
                    camp.activeGMMapId = mapId;
                    camp.playerMapOverrides = {};
                } else {
                    if (!camp.playerMapOverrides) camp.playerMapOverrides = {};

                    // Push specific players without carrying token state between maps.
                    targetPlayers.forEach((p) => {
                        camp.playerMapOverrides[p] = mapId;
                    });
                }

                saveCampaigns();

                // Direct fast-path notification for instantaneous player & GM reaction
                io.to(campaignId).emit('map:activated', {
                    mapId,
                    mapName: camp.maps[mapId]?.name || 'Map',
                    targetPlayers: isAll ? 'all' : targetPlayers,
                    activeMapId: camp.activeMapId,
                    activeGMMapId: camp.activeGMMapId
                });
            }

            broadcastCampaignSync(campaignId);
        });

        // Client requests full data for a specific map (non-GM players restricted to active player map & sanitized)
        socket.on('map:request_sync', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId]) return;
            const playerActiveMap =
                getPlayerMapOverride(campaigns[campaignId], socket.username) || campaigns[campaignId].activeMapId;
            const targetMapId =
                socket.role === 'GM'
                    ? data?.mapId || campaigns[campaignId].activeGMMapId || campaigns[campaignId].activeMapId
                    : playerActiveMap;
            if (campaigns[campaignId].maps && campaigns[campaignId].maps[targetMapId]) {
                const rawMap = campaigns[campaignId].maps[targetMapId];
                const payloadMap = socket.role === 'GM' ? rawMap : sanitizeMapForPlayer(rawMap, socket.username);
                socket.emit('map:full_data', { mapId: targetMapId, map: payloadMap });
            }
        });

        // Client requests full token data (e.g. self-healing on incomplete delta or layer transition)
        socket.on('token:request_sync', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !campaigns[campaignId] || !data?.tokenId) return;
            let targetMapId =
                data.mapId ||
                (socket.role === 'GM'
                    ? campaigns[campaignId].activeGMMapId || campaigns[campaignId].activeMapId
                    : getPlayerMapOverride(campaigns[campaignId], socket.username) ||
                      campaigns[campaignId].activeMapId);

            let token = campaigns[campaignId].maps?.[targetMapId]?.tokens?.[data.tokenId];
            if (!token && campaigns[campaignId].maps) {
                for (const mId in campaigns[campaignId].maps) {
                    if (campaigns[campaignId].maps[mId]?.tokens?.[data.tokenId]) {
                        targetMapId = mId;
                        token = campaigns[campaignId].maps[mId].tokens[data.tokenId];
                        break;
                    }
                }
            }

            if (token) {
                const isVisible =
                    socket.role === 'GM' || (token.layer !== 'gm' && token.isVisible !== false && !token.hidden);
                if (isVisible) {
                    const cloned = JSON.parse(JSON.stringify(token));
                    if (!cloned.id) cloned.id = data.tokenId;
                    socket.emit('token:added', {
                        mapId: targetMapId,
                        tokenId: data.tokenId,
                        token: cloned,
                        origin: 'server_sync'
                    });
                }
            }
        });

        // Sync chat message & dice rolls
        socket.on('chat:msg', (msg) => {
            const { campaignId } = socket;
            if (!campaignId) return;

            const safeMsg = msg && typeof msg === 'object' ? sanitizeImportedObject(msg) : {};
            let cleanRoll = safeMsg.roll;
            if (cleanRoll && typeof cleanRoll === 'object') {
                cleanRoll = {
                    ...cleanRoll,
                    total: typeof cleanRoll.total === 'number' ? cleanRoll.total : stripTags(cleanRoll.total),
                    formula: stripTags(cleanRoll.formula),
                    breakdownStr: stripTags(cleanRoll.breakdownStr),
                    compactBreakdown: stripTags(cleanRoll.compactBreakdown)
                };
            }

            let cleanMacro = safeMsg.macroCard;
            if (cleanMacro && typeof cleanMacro === 'object') {
                cleanMacro = {
                    ...cleanMacro,
                    charName: stripTags(cleanMacro.charName),
                    macroName: stripTags(cleanMacro.macroName),
                    saveDc: stripTags(cleanMacro.saveDc),
                    saveAbility: stripTags(cleanMacro.saveAbility),
                    linkedTable: cleanMacro.linkedTable
                        ? {
                              id: stripTags(cleanMacro.linkedTable.id),
                              name: stripTags(cleanMacro.linkedTable.name)
                          }
                        : null,
                    dmgRolls: Array.isArray(cleanMacro.dmgRolls)
                        ? cleanMacro.dmgRolls.map((dr) => ({
                              ...dr,
                              type: stripTags(dr.type),
                              label: stripTags(dr.label),
                              formula: stripTags(dr.formula)
                          }))
                        : cleanMacro.dmgRolls
                };
            }

            const normLang =
                safeMsg.language && typeof safeMsg.language === 'object' && safeMsg.language.id
                    ? normalizeLanguage(stripTags(safeMsg.language.id))
                    : typeof safeMsg.language === 'string' && safeMsg.language.trim()
                      ? normalizeLanguage(stripTags(safeMsg.language))
                      : null;

            let cleanSpeaker = null;
            if (safeMsg.speaker && typeof safeMsg.speaker === 'object' && safeMsg.speaker.name) {
                cleanSpeaker = {
                    name: stripTags(safeMsg.speaker.name).slice(0, 80),
                    actorId: safeMsg.speaker.actorId ? stripTags(safeMsg.speaker.actorId).slice(0, 120) : null,
                    actorType: safeMsg.speaker.actorType === 'creature' ? 'creature' : 'character'
                };
            }

            const chatMsg = {
                id: `chat_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                username: socket.username,
                role: socket.role,
                speaker: cleanSpeaker,
                language: normLang && normLang.id !== 'common' ? { id: normLang.id, name: normLang.name } : null,
                text: safeMsg.text !== undefined ? stripTags(safeMsg.text) : safeMsg.text,
                roll: cleanRoll || null,
                abilityCard: safeMsg.abilityCard ? stripTagsDeep(safeMsg.abilityCard) : null,
                macroCard: cleanMacro || null,
                itemCard: safeMsg.itemCard ? stripTagsDeep(safeMsg.itemCard) : null,
                saveResolveCard: safeMsg.saveResolveCard ? stripTagsDeep(safeMsg.saveResolveCard) : null,
                massAttackCard: safeMsg.massAttackCard ? stripTagsDeep(safeMsg.massAttackCard) : null,
                rollTableCard: safeMsg.rollTableCard ? stripTagsDeep(safeMsg.rollTableCard) : null,
                cardDrawCard: safeMsg.cardDrawCard ? stripTagsDeep(safeMsg.cardDrawCard) : null,
                timestamp: Date.now(),
                hidden: false,
                whisperToGM: safeMsg.whisperToGM || false,
                whisperTo: safeMsg.whisperTo ? stripTags(safeMsg.whisperTo) : null
            };

            if (!chatLogs[campaignId]) chatLogs[campaignId] = [];
            chatLogs[campaignId].push(chatMsg);
            // Keep chat history capped
            if (chatLogs[campaignId].length > 500) chatLogs[campaignId].shift();
            const campCharacters = campaigns[campaignId]?.characters || [];
            const projectFor = (targetSocket) =>
                projectChatMessageForUser(chatMsg, {
                    role: targetSocket.role,
                    username: targetSocket.username,
                    characters: campCharacters
                });

            if (chatMsg.whisperToGM) {
                socket.emit('chat:msg', projectFor(socket));
                const room = io.sockets.adapter.rooms.get(campaignId);
                if (room) {
                    for (const sId of room) {
                        const clientSocket = io.sockets.sockets.get(sId);
                        if (clientSocket && clientSocket.role === 'GM' && clientSocket.id !== socket.id) {
                            clientSocket.emit('chat:msg', projectFor(clientSocket));
                        }
                    }
                }
            } else if (chatMsg.whisperTo) {
                // Targeted player whisper: delivered to sender, recipient, and table GM
                socket.emit('chat:msg', projectFor(socket));
                const targetLower = String(chatMsg.whisperTo).toLowerCase().trim();
                const room = io.sockets.adapter.rooms.get(campaignId);
                if (room) {
                    for (const sId of room) {
                        const clientSocket = io.sockets.sockets.get(sId);
                        if (!clientSocket || clientSocket.id === socket.id) continue;
                        const uMatch = (clientSocket.username || '').toLowerCase().trim() === targetLower;
                        const isGm = clientSocket.role === 'GM';
                        if (uMatch || isGm) {
                            clientSocket.emit('chat:msg', projectFor(clientSocket));
                        }
                    }
                }
            } else if (chatMsg.language) {
                const room = io.sockets.adapter.rooms.get(campaignId);
                if (room) {
                    for (const sId of room) {
                        const clientSocket = io.sockets.sockets.get(sId);
                        if (clientSocket) {
                            clientSocket.emit('chat:msg', projectFor(clientSocket));
                        }
                    }
                }
            } else {
                io.to(campaignId).emit('chat:msg', chatMsg);
            }
            saveChat();
        });

        // Resolve save resolution card in chat (GM only)
        socket.on('chat:save_resolved', (data) => {
            const { campaignId } = socket;
            if (!campaignId || socket.role !== 'GM' || !data || !data.id) return;
            if (chatLogs[campaignId]) {
                const msg = chatLogs[campaignId].find((m) => m.id === data.id);
                if (msg && msg.saveResolveCard) {
                    msg.saveResolveCard.resolved = data.resolution;
                    if (data.results) {
                        msg.saveResolveCard.results = data.results;
                    }
                    saveChat();
                    io.to(campaignId).emit('chat:save_resolved', data);
                }
            }
        });

        // Resolve mass attack card in chat (GM only)
        socket.on('chat:mass_attack_resolved', (data) => {
            const { campaignId } = socket;
            if (!campaignId || socket.role !== 'GM' || !data || !data.id) return;
            if (chatLogs[campaignId]) {
                const msg = chatLogs[campaignId].find((m) => m.id === data.id);
                if (msg && msg.massAttackCard) {
                    msg.massAttackCard.resolved = data.resolution || true;
                    if (data.attacks) {
                        msg.massAttackCard.attacks = data.attacks;
                    }
                    if (data.summary) {
                        msg.massAttackCard.summary = data.summary;
                    }
                    saveChat();
                    io.to(campaignId).emit('chat:mass_attack_resolved', data);
                }
            }
        });

        // Resolve macro card in chat (GM only)
        socket.on('chat:macro_resolved', (data) => {
            const { campaignId } = socket;
            if (!campaignId || socket.role !== 'GM' || !data || !data.id) return;
            if (chatLogs[campaignId]) {
                const msg = chatLogs[campaignId].find((m) => m.id === data.id);
                if (msg && msg.macroCard) {
                    msg.macroCard.resolved = data.resolution || true;
                    if (data.results) {
                        msg.macroCard.results = data.results;
                    }
                    if (data.summary) {
                        msg.macroCard.summary = data.summary;
                    }
                    saveChat();
                    io.to(campaignId).emit('chat:macro_resolved', data);
                }
            }
        });

        // Delete chat message (GM only)
        socket.on('chat:delete', (msgId) => {
            const { campaignId } = socket;
            if (!campaignId || socket.role !== 'GM') return;
            if (chatLogs[campaignId]) {
                chatLogs[campaignId] = chatLogs[campaignId].filter((m) => m.id !== msgId);
                saveChat();
                io.to(campaignId).emit('chat:deleted', { id: msgId });
            }
        });

        // Hide chat message (GM only)
        socket.on('chat:hide', (msgId) => {
            const { campaignId } = socket;
            if (!campaignId || socket.role !== 'GM') return;
            if (chatLogs[campaignId]) {
                const msg = chatLogs[campaignId].find((m) => m.id === msgId);
                if (msg) {
                    msg.hidden = !msg.hidden;
                    saveChat();
                    io.to(campaignId).emit('chat:hidden_toggled', { id: msgId, hidden: msg.hidden });
                }
            }
        });

        // Private whisper (GM-only creature sheet rolls) — sent only back to the sender
        socket.on('chat:whisper', (msg) => {
            if (!socket.campaignId) return;
            const safeMsg = msg && typeof msg === 'object' ? sanitizeImportedObject(msg) : {};
            const whisperMsg = {
                username: socket.username,
                role: socket.role,
                text: safeMsg.text !== undefined ? stripTags(safeMsg.text) : safeMsg.text,
                roll: safeMsg.roll ? stripTagsDeep(safeMsg.roll) : null,
                macroCard: safeMsg.macroCard ? stripTagsDeep(safeMsg.macroCard) : null,
                spellCard: safeMsg.spellCard ? stripTagsDeep(safeMsg.spellCard) : null,
                abilityCard: safeMsg.abilityCard ? stripTagsDeep(safeMsg.abilityCard) : null,
                itemCard: safeMsg.itemCard ? stripTagsDeep(safeMsg.itemCard) : null,
                saveResolveCard: safeMsg.saveResolveCard ? stripTagsDeep(safeMsg.saveResolveCard) : null,
                massAttackCard: safeMsg.massAttackCard ? stripTagsDeep(safeMsg.massAttackCard) : null,
                timestamp: Date.now()
            };
            // Send only to the requesting socket (GM sees it privately)
            socket.emit('chat:whisper', whisperMsg);
        });

        // Sync map ping event
        socket.on('map:ping', (data) => {
            const { campaignId } = socket;
            if (!campaignId) return;
            socket.to(campaignId).emit('map:pinged', {
                x: data.x,
                y: data.y,
                username: socket.username,
                role: socket.role
            });
        });

        // Sync map pan event (GM only)
        socket.on('map:panTo', (data) => {
            const { campaignId } = socket;
            if (!campaignId || socket.role !== 'GM') return;
            socket.to(campaignId).emit('map:pannedTo', {
                mapId: data.mapId,
                x: data.x,
                y: data.y,
                zoom: data.zoom
            });
        });

        // Sync presentation continuous camera mirror (GM only)
        socket.on('presentation:camSync', (data) => {
            const { campaignId } = socket;
            if (!campaignId || socket.role !== 'GM') return;
            socket.to(campaignId).emit('presentation:camSynced', {
                mapId: data?.mapId,
                x: data?.x,
                y: data?.y,
                zoom: data?.zoom,
                force: Boolean(data?.force)
            });
        });

        socket.on('presentation:camLock', (data) => {
            const { campaignId } = socket;
            if (!campaignId || socket.role !== 'GM') return;
            socket.to(campaignId).emit('presentation:camLocked', {
                locked: Boolean(data?.locked)
            });
        });

        socket.on('presentation:requestSync', () => {
            const { campaignId } = socket;
            if (!campaignId) return;
            socket.to(campaignId).emit('presentation:syncRequested', {
                username: socket.username || 'Presentation Display'
            });
        });

        // Sync atmospheric theme broadcast (GM only)
        socket.on('theme:broadcast', (data) => {
            const { campaignId } = socket;
            if (!campaignId || socket.role !== 'GM') return;
            socket.to(campaignId).emit('theme:broadcasted', {
                themeId: data.themeId,
                gmName: socket.username || 'GM'
            });
        });

        // Sync real-time shape measurement drawing
        socket.on('measure:update', (data) => {
            const { campaignId } = socket;
            if (!campaignId) return;
            const cleanData = data && typeof data === 'object' ? sanitizeImportedObject(data) : {};
            socket.to(campaignId).emit('measure:updated', {
                ...cleanData,
                socketId: socket.id,
                username: socket.username,
                role: socket.role
            });
        });

        socket.on('measure:clear', () => {
            const { campaignId } = socket;
            if (!campaignId) return;
            socket.to(campaignId).emit('measure:cleared', {
                socketId: socket.id
            });
        });

        // Sync token force select event (GM only)
        socket.on('token:force_select_gm', (data) => {
            const { campaignId } = socket;
            if (!campaignId || socket.role !== 'GM' || !data || !data.tokenId) return;
            socket.to(campaignId).emit('token:force_selected_gm', {
                tokenId: data.tokenId,
                username: socket.username
            });
        });

        // Sync damage visual FX across all clients
        socket.on('tokens:damage_fx', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !data) return;
            const targetIds = Array.isArray(data.tokenIds) ? data.tokenIds : data.tokenId ? [data.tokenId] : [];
            if (targetIds.length === 0) return;
            const camp = campaigns[campaignId];
            if (camp?.isPaused && socket.role !== 'GM') return;
            if (socket.role !== 'GM') {
                const mapId = data.mapId || camp?.activeMapId;
                const mapTokens = camp?.maps?.[mapId]?.tokens || {};
                const allOwned = targetIds.every(
                    (id) => mapTokens[id] && isTokenControlledBySocket(mapTokens[id], socket, camp)
                );
                if (!allOwned) return;
            }
            data.origin = data.origin || socket.id;
            io.to(campaignId).emit('tokens:damage_fx', data);
        });

        // Sync healing visual FX across all clients
        socket.on('tokens:heal_fx', (data) => {
            const { campaignId } = socket;
            if (!campaignId || !data) return;
            const targetIds = Array.isArray(data.tokenIds) ? data.tokenIds : data.tokenId ? [data.tokenId] : [];
            if (targetIds.length === 0) return;
            const camp = campaigns[campaignId];
            if (camp?.isPaused && socket.role !== 'GM') return;
            if (socket.role !== 'GM') {
                const mapId = data.mapId || camp?.activeMapId;
                const mapTokens = camp?.maps?.[mapId]?.tokens || {};
                const allOwned = targetIds.every(
                    (id) => mapTokens[id] && isTokenControlledBySocket(mapTokens[id], socket, camp)
                );
                if (!allOwned) return;
            }
            data.origin = data.origin || socket.id;
            io.to(campaignId).emit('tokens:heal_fx', data);
        });

        socket.on('disconnect', () => {
            if (socket.gmSessionToken) {
                // Grace period: allow 60s for transient network reconnects before invalidating GM token
                const tokenToPurge = socket.gmSessionToken;
                setTimeout(() => {
                    activeGmTokens.delete(tokenToPurge);
                }, 60000);
            }
            if (socket.playerSessionToken) {
                const pTokenToPurge = socket.playerSessionToken;
                setTimeout(() => {
                    revokePlayerSessionToken(pTokenToPurge);
                }, 60000);
            }
            console.log(`User disconnected: ${socket.id}${socket.isSubWindow ? ' (Sub-Window)' : ''}`);
            if (socket.campaignId && socket.username && !socket.isSubWindow) {
                socket.to(socket.campaignId).emit('sys_message', {
                    text: `${socket.username} has left the game.`,
                    timestamp: Date.now()
                });
                broadcastPresence(socket.campaignId);
            }
        });
    });
}
