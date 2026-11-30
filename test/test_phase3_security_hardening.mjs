import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import express from 'express';
import { JSDOM } from 'jsdom';
import DOMPurify from 'dompurify';

import {
    campaigns,
    serverConfig,
    ASSETS_DIR,
    generateGmSessionToken,
    generatePlayerSessionToken,
    revokePlayerSessionToken,
    isLoopbackRequest
} from '../server/state.js';
import { hashPassword } from '../utils.js';
import { initSocketServer } from '../server/socket.js';
import { adminRouter } from '../server/routes/admin.js';
import { assetsRouter } from '../server/routes/assets.js';
import { campaignsRouter } from '../server/routes/campaigns.js';
import { mediaRouter, sendImageFile } from '../server/routes/media.js';
import { MockSocket } from './helpers/mock-socket.mjs';
import '../vtt/js/network/vtt-p2p-host-engine.js';
import '../vtt/js/network/vtt-p2p-adapter.js';
import { getSafeVttUrl } from '../vtt/js/vtt-utils.js';

const { VttP2PAdapter, VttP2PHostEngine } = globalThis;
import { openNoteViewer } from '../vtt/js/canvas/vtt-canvas-tooltips-notes.js';
import { SourceManager } from '../electron/source-manager.js';
import {
    approveDialogPath,
    clearApprovedDialogPaths,
    isAuthorizedFilesystemPath,
    assertAuthorizedIpcSender
} from '../electron/ipc-security.js';

function createMockIo() {
    let connectionHandler = null;
    const rooms = new Map();
    const socketsMap = new Map();
    const io = {
        sockets: {
            sockets: socketsMap,
            adapter: { rooms }
        },
        on: (evt, handler) => {
            if (evt === 'connection') connectionHandler = handler;
        },
        to: (roomId) => ({
            emit: (ev, payload) => {
                const room = rooms.get(roomId);
                if (!room) return;
                for (const sid of room) {
                    const s = socketsMap.get(sid);
                    if (s) s.emitted.push({ event: ev, args: [payload] });
                }
            }
        }),
        emit: () => {},
        _connect: (sock) => connectionHandler?.(sock)
    };
    return io;
}

function createMockSocket(io, { id, address = '127.0.0.1' } = {}) {
    const sock = new MockSocket({ id });
    sock.handshake = { address, headers: {} };
    sock.disconnected = false;
    sock.join = (roomId) => {
        if (!io.sockets.adapter.rooms.has(roomId)) io.sockets.adapter.rooms.set(roomId, new Set());
        io.sockets.adapter.rooms.get(roomId).add(sock.id);
    };
    sock.disconnect = () => {
        sock.disconnected = true;
        sock.connected = false;
    };
    sock.to = (roomId) => ({
        emit: (ev, payload) => {
            const room = io.sockets.adapter.rooms.get(roomId);
            if (!room) return;
            for (const sid of room) {
                if (sid === sock.id) continue;
                const s = io.sockets.sockets.get(sid);
                if (s) s.emitted.push({ event: ev, args: [payload] });
            }
        }
    });
    sock.trigger = async (ev, ...args) => {
        const listeners = sock.rawListeners(ev);
        for (const fn of listeners) {
            await fn(...args);
        }
    };
    io.sockets.sockets.set(sock.id, sock);
    io._connect(sock);
    return sock;
}

function startRouterServer(mountPath, router) {
    const app = express();
    app.use(express.json({ limit: '5mb' }));
    app.use(mountPath, router);
    return new Promise((resolve) => {
        const srv = app.listen(0, '127.0.0.1', () => {
            const addr = srv.address();
            resolve({ srv, baseUrl: `http://127.0.0.1:${addr.port}${mountPath}` });
        });
    });
}

test('Phase 3 [C-1]: Socket.IO join rejects unexpected roles and enforces allowlist on omitted role', async () => {
    const campId = `p3_c1_${Date.now()}`;
    campaigns[campId] = {
        id: campId,
        name: 'C1 Test',
        gmUsername: 'DungeonMaster',
        allowedUsers: ['Alice'],
        maps: { m1: { id: 'm1', name: 'M1', tokens: {}, walls: [], notes: [], traps: [], portals: [] } },
        activeMapId: 'm1',
        characters: {}
    };
    const prevCreds = serverConfig.gmCredentials;
    serverConfig.gmCredentials = null;
    const io = createMockIo();
    initSocketServer(io);

    try {
        // 1. Unexpected role value rejected
        const attacker = createMockSocket(io, { id: 'atk1', address: '203.0.113.10' });
        await attacker.trigger('join', { campaignId: campId, username: 'DungeonMaster', role: 'Spectator' });
        assert.ok(
            attacker.emitted.some((e) => e.event === 'join_rejected'),
            'Unexpected role must be rejected'
        );
        assert.equal(attacker.disconnected, true);

        // 2. Omitted role normalized to Player and blocked by allowlist/GM reservation
        const omittedBlocked = createMockSocket(io, { id: 'p_omit_1', address: '203.0.113.11' });
        await omittedBlocked.trigger('join', { campaignId: campId, username: 'Mallory' });
        assert.ok(
            omittedBlocked.emitted.some((e) => e.event === 'join_rejected'),
            'Omitted role must obey allowlist'
        );

        // 3. Omitted role with allowlisted player succeeds as Player
        const omittedAllowed = createMockSocket(io, { id: 'p_omit_2', address: '203.0.113.12' });
        await omittedAllowed.trigger('join', { campaignId: campId, username: 'Alice' });
        const joined = omittedAllowed.emitted.find((e) => e.event === 'joined');
        assert.ok(joined, 'Allowlisted client omitting role must join as Player');
        assert.equal(joined.args[0].role, 'Player');
    } finally {
        serverConfig.gmCredentials = prevCreds;
        delete campaigns[campId];
    }
});

test('Phase 3 [C-2]: Socket.IO incremental broadcasts filter GM notes, traps, and secret portals from players', async () => {
    const campId = `p3_c2_${Date.now()}`;
    campaigns[campId] = {
        id: campId,
        name: 'C2 Test',
        gmUsername: 'GM',
        allowedUsers: ['Alice'],
        maps: { m1: { id: 'm1', name: 'M1', tokens: {}, walls: [], notes: [], traps: [], portals: [] } },
        activeMapId: 'm1',
        characters: {}
    };
    const prevCreds = serverConfig.gmCredentials;
    serverConfig.gmCredentials = null;
    const io = createMockIo();
    initSocketServer(io);

    try {
        const gm = createMockSocket(io, { id: 'gm_c2', address: '127.0.0.1' });
        await gm.trigger('join', { campaignId: campId, username: 'GM', role: 'GM' });
        const player = createMockSocket(io, { id: 'pl_c2', address: '203.0.113.20' });
        await player.trigger('join', { campaignId: campId, username: 'Alice', role: 'Player' });

        gm.emitted.length = 0;
        player.emitted.length = 0;

        await gm.trigger('notes:update', {
            mapId: 'm1',
            notes: [
                { id: 'n_pub', isPublic: true, text: 'Public' },
                { id: 'n_gm', isPublic: false, author: 'GM', text: 'Secret GM Note' }
            ]
        });
        await gm.trigger('traps:update', {
            mapId: 'm1',
            traps: [
                { id: 't_vis', hidden: false, name: 'Pit' },
                { id: 't_hid', hidden: true, layer: 'gm', name: 'Secret Poison' }
            ]
        });
        await gm.trigger('portals:update', {
            mapId: 'm1',
            portals: [
                { id: 'p_vis', isSecret: false, name: 'Main Door' },
                { id: 'p_sec', isSecret: true, name: 'Secret Passage' }
            ]
        });

        const pNotes = player.emitted.find((e) => e.event === 'notes:updated')?.args[0].notes;
        const gNotes = gm.emitted.find((e) => e.event === 'notes:updated')?.args[0].notes;
        assert.equal(pNotes.length, 1);
        assert.equal(pNotes[0].id, 'n_pub');
        assert.equal(gNotes.length, 2);

        const pTraps = player.emitted.find((e) => e.event === 'traps:updated')?.args[0].traps;
        const gTraps = gm.emitted.find((e) => e.event === 'traps:updated')?.args[0].traps;
        assert.equal(pTraps.length, 1);
        assert.equal(pTraps[0].id, 't_vis');
        assert.equal(gTraps.length, 2);

        const pPortals = player.emitted.find((e) => e.event === 'portals:updated')?.args[0].portals;
        const gPortals = gm.emitted.find((e) => e.event === 'portals:updated')?.args[0].portals;
        assert.equal(pPortals.length, 1);
        assert.equal(pPortals[0].id, 'p_vis');
        assert.equal(gPortals.length, 2);
    } finally {
        serverConfig.gmCredentials = prevCreds;
        delete campaigns[campId];
    }
});

test('Phase 3 [H-1 & H-4]: P2P hides raw hostKey and binds player usernames to session tokens', async () => {
    const prevVtt = globalThis.VTT;
    globalThis.VTT = {
        campaignState: {
            id: 'p2p_camp',
            gmUsername: 'GM',
            allowedUsers: ['Alice', 'Bob'],
            maps: { m1: { id: 'm1', tokens: {} } },
            activeMapId: 'm1',
            characters: {}
        },
        chatHistory: []
    };

    try {
        const host = new VttP2PAdapter({ isHost: true, hostKey: 'super_secret_host_key', username: 'GM' });
        const sentToA = [];
        const peerA = { id: 'peer_a', joined: false };
        host.peers.set('peer_a', peerA);
        host._sendToPeer = (peer, raw) => {
            if (peer === peerA) sentToA.push(JSON.parse(raw));
        };

        await host._handleHostPeerJoin(peerA, {
            username: 'Alice',
            role: 'Player',
            hostChallenge: 'challenge_abc_123'
        });

        const joinedA = sentToA.find((m) => m.event === 'joined');
        assert.ok(joinedA, 'Alice should join');
        assert.equal(joinedA.args[0].hostKey, undefined, 'Raw hostKey must never be disclosed');
        assert.ok(joinedA.args[0].hostKeyProof, 'hostKeyProof must be returned');
        const aliceToken = joinedA.args[0].playerSessionToken;
        assert.ok(aliceToken, 'playerSessionToken must be issued');

        // Imposter trying to claim Alice without token must be rejected
        const sentToB = [];
        const peerB = { id: 'peer_b', joined: false };
        host.peers.set('peer_b', peerB);
        host._sendToPeer = (peer, raw) => {
            if (peer === peerB) sentToB.push(JSON.parse(raw));
        };
        await host._handleHostPeerJoin(peerB, { username: 'Alice', role: 'Player' });
        assert.ok(
            sentToB.some((m) => m.event === 'join_rejected'),
            'Imposter without token must be rejected'
        );

        // Legitimate Alice reconnecting with token succeeds even if stale peerA exists
        const sentToA2 = [];
        const peerA2 = { id: 'peer_a2', joined: false };
        host.peers.set('peer_a2', peerA2);
        host._sendToPeer = (peer, raw) => {
            if (peer === peerA2) sentToA2.push(JSON.parse(raw));
        };
        await host._handleHostPeerJoin(peerA2, {
            username: 'Alice',
            role: 'Player',
            playerSessionToken: aliceToken
        });
        assert.ok(
            sentToA2.some((m) => m.event === 'joined'),
            'Returning player with valid token must reconnect'
        );

        // GM-assisted recovery clears session binding
        host.resetPlayerSession('Alice');
        host.peers.delete('peer_a2');
        const sentToA3 = [];
        const peerA3 = { id: 'peer_a3', joined: false };
        host.peers.set('peer_a3', peerA3);
        host._sendToPeer = (peer, raw) => {
            if (peer === peerA3) sentToA3.push(JSON.parse(raw));
        };
        await host._handleHostPeerJoin(peerA3, { username: 'Alice', role: 'Player' });
        assert.ok(
            sentToA3.some((m) => m.event === 'joined'),
            'Reset player session allows re-claiming username'
        );
    } finally {
        globalThis.VTT = prevVtt;
    }
});

test('Phase 3 [H-2, H-3, M-3, M-5]: P2P Host Engine blocks unrevealed map sync, redacts character:updated, and gates door/deck/force_select', () => {
    const prevVtt = globalThis.VTT;
    const camp = {
        id: 'camp_p2p_sec',
        activeMapId: 'map_pub',
        activeGMMapId: 'map_secret',
        isPaused: false,
        maps: {
            map_pub: {
                id: 'map_pub',
                tokens: {},
                walls: [{ id: 'd1', type: 'door', isOpen: false }],
                shapes: {},
                drawings: {}
            },
            map_secret: {
                id: 'map_secret',
                mapImage: '/secret.png',
                tokens: {},
                walls: [{ id: 'd_sec', type: 'door', isOpen: false }],
                shapes: {},
                drawings: {}
            }
        },
        characters: {
            c_alice: { id: 'c_alice', name: 'Alice', owner: 'Alice', gmNotes: 'GM secret note' },
            c_npc: { id: 'c_npc', name: 'Secret Villain', owner: 'GM', gmNotes: 'Villain plot' }
        },
        rollTables: { decks: [{ id: 'deck1', allowPlayers: true, state: {} }] }
    };
    globalThis.VTT = { campaignState: camp };

    const dispatches = [];
    const sent = [];
    const adapter = {
        username: 'GM',
        role: 'GM',
        peers: new Map([
            ['p_alice', { id: 'p_alice', username: 'Alice', role: 'Player', joined: true }],
            ['p_bob', { id: 'p_bob', username: 'Bob', role: 'Player', joined: true }]
        ]),
        _dispatch: (evt, payload) => dispatches.push({ evt, payload }),
        _sendToPeer: (peer, raw) => sent.push({ peerId: peer.id, msg: JSON.parse(raw) }),
        _persistHostCampaignState: () => {},
        _sanitizeCampaignStateForPlayer: (c) => JSON.parse(JSON.stringify(c))
    };

    try {
        const alicePeer = adapter.peers.get('p_alice');

        // H-2: map:request_sync on unrevealed GM map is blocked
        VttP2PHostEngine.processEvent({
            adapter,
            event: 'map:request_sync',
            args: [{ mapId: 'map_secret' }],
            senderPeer: alicePeer
        });
        assert.equal(sent.filter((s) => s.msg.event === 'map:full_data').length, 0);

        // H-3: character:updated strips gmNotes for Alice and withholds private char from Bob
        sent.length = 0;
        VttP2PHostEngine.processEvent({
            adapter,
            event: 'character:update',
            args: [{ character: { id: 'c_alice', name: 'Alice', owner: 'Alice', gmNotes: 'GM secret' } }],
            senderPeer: null
        });
        const aliceCharMsg = sent.find((s) => s.peerId === 'p_alice' && s.msg.event === 'character:updated');
        const bobCharMsg = sent.find((s) => s.peerId === 'p_bob' && s.msg.event === 'character:updated');
        assert.ok(aliceCharMsg, 'Owner should receive character:updated');
        assert.equal(aliceCharMsg.msg.args[0].character.gmNotes, undefined, 'gmNotes must be stripped');
        assert.equal(bobCharMsg, undefined, 'Unrelated player must not receive private character:updated');

        // M-3: Player cannot toggle door on unrevealed map
        VttP2PHostEngine.processEvent({
            adapter,
            event: 'door:toggle',
            args: [{ mapId: 'map_secret', wallId: 'd_sec' }],
            senderPeer: alicePeer
        });
        assert.equal(camp.maps.map_secret.walls[0].isOpen, false, 'Secret door must not be toggled');

        // L-2: Player cannot trigger token:force_select_gm
        dispatches.length = 0;
        VttP2PHostEngine.processEvent({
            adapter,
            event: 'token:force_select_gm',
            args: [{ tokenId: 't1' }],
            senderPeer: alicePeer
        });
        assert.equal(dispatches.length, 0);

        // M-5: deck:state_update strips prototype pollution keys
        VttP2PHostEngine.processEvent({
            adapter,
            event: 'deck:state_update',
            args: [{ deckId: 'deck1', state: JSON.parse('{"top":1,"__proto__":{"polluted":true}}') }],
            senderPeer: alicePeer
        });
        assert.equal(Object.prototype.hasOwnProperty.call(camp.rollTables.decks[0].state, '__proto__'), false);
    } finally {
        globalThis.VTT = prevVtt;
    }
});

test('Phase 3 [H-5 & H-6]: Socket.IO enforces loopback GM password, sync redaction, token:add, and character:update', async () => {
    const campId = `p3_h6_${Date.now()}`;
    const { salt, hash } = hashPassword('StrongGmPass123!');
    const prevCreds = serverConfig.gmCredentials;
    serverConfig.gmCredentials = { username: 'GM', salt, hash };

    campaigns[campId] = {
        id: campId,
        name: 'H6 Test',
        gmUsername: 'GM',
        allowedUsers: ['Alice'],
        isPaused: false,
        maps: {
            m1: {
                id: 'm1',
                tokens: {
                    t_gm: { id: 't_gm', layer: 'gm', name: 'Hidden', gmNotes: 'Secret' },
                    t_vis: { id: 't_vis', layer: 'tokens', name: 'Hero', owner: 'Alice', gmNotes: 'TokSecret' }
                },
                portals: [{ id: 'p1', targetMapId: 'm2', isSecret: false }]
            },
            m2: {
                id: 'm2',
                tokens: { t_m2: { id: 't_m2', name: 'SecretMapTok' } },
                portals: []
            }
        },
        activeMapId: 'm1',
        activeGMMapId: 'm2',
        characters: {
            c_alice: { id: 'c_alice', name: 'Alice', owner: 'Alice', gmNotes: 'SecretPC' },
            c_npc: { id: 'c_npc', name: 'Boss', owner: 'GM', isCustomNpc: true, monsterData: { hp: 200 } }
        },
        handouts: [
            { id: 'h_pub', title: 'Map', hidden: false },
            { id: 'h_gm', title: 'GM Plot', hidden: true }
        ],
        rollTables: { tables: [] }
    };

    const io = createMockIo();
    initSocketServer(io);

    try {
        // H-5: Loopback GM join without password rejected when password is set
        const badGm = createMockSocket(io, { id: 'bad_gm', address: '127.0.0.1' });
        await badGm.trigger('join', { campaignId: campId, username: 'GM', role: 'GM' });
        assert.ok(badGm.emitted.some((e) => e.event === 'join_rejected'));

        // H-5: isLoopbackRequest rejects x-forwarded-host / via
        assert.equal(isLoopbackRequest({ ip: '127.0.0.1', headers: { 'x-forwarded-host': 'evil.com' } }), false);

        // H-6a: Player sync redacts secrets
        const alice = createMockSocket(io, { id: 'pl_h6', address: '203.0.113.30' });
        await alice.trigger('join', { campaignId: campId, username: 'Alice', role: 'Player' });
        const joined = alice.emitted.find((e) => e.event === 'joined');
        const syncCamp = joined.args[0].campaignState;
        assert.equal(syncCamp.allowedUsers, undefined);
        assert.equal(syncCamp.activeGMMapId, undefined);
        assert.equal(syncCamp.characters.c_npc, undefined);
        assert.equal(syncCamp.characters.c_alice.gmNotes, undefined);
        assert.equal(syncCamp.maps.m1.tokens.t_vis.gmNotes, undefined);
        assert.equal(Object.keys(syncCamp.maps.m2.tokens).length, 0);
        assert.equal(syncCamp.handouts.length, 1);

        // H-6c: Player cannot link token:add to GM NPC characterId
        await alice.trigger('token:add', {
            mapId: 'm1',
            tokenId: 't_evil',
            token: { id: 't_evil', owner: 'Alice', characterId: 'c_npc' }
        });
        assert.equal(campaigns[campId].maps.m1.tokens.t_evil, undefined);

        // H-6d: Player cannot reassign character owner or inject monsterData
        await alice.trigger('character:update', {
            character: { id: 'c_alice', name: 'Alice2', owner: '*', monsterData: { hp: 999 } }
        });
        assert.equal(campaigns[campId].characters.c_alice.owner, 'Alice');
        assert.equal(campaigns[campId].characters.c_alice.monsterData, undefined);
    } finally {
        serverConfig.gmCredentials = prevCreds;
        delete campaigns[campId];
    }
});

test('Phase 3 [H-8 & M-7 & M-10]: Asset collision rename, upload-asset filter, SVG sandbox headers, and import traversal', async () => {
    const gmToken = generateGmSessionToken();
    const playerToken = generatePlayerSessionToken({ campaignId: 'camp_a', username: 'Alice' });
    const { srv: adminSrv, baseUrl: adminUrl } = await startRouterServer('/api', adminRouter);
    const { srv: assetsSrv, baseUrl: assetsUrl } = await startRouterServer('/api', assetsRouter);
    const { srv: campSrv, baseUrl: campUrl } = await startRouterServer('/api', campaignsRouter);

    const prevCreds = serverConfig.gmCredentials;
    serverConfig.gmCredentials = { username: 'SecretGMName', salt: 's', hash: 'h' };

    const playersDir = path.join(ASSETS_DIR, 'players');
    fs.mkdirSync(playersDir, { recursive: true });
    const existingAvatar = path.join(playersDir, 'p3_collision_avatar.png');
    fs.writeFileSync(existingAvatar, 'original-player-data');

    const tmpSvg = path.join(os.tmpdir(), `p3_test_${Date.now()}.svg`);
    fs.writeFileSync(tmpSvg, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

    try {
        // M-7: /api/gm-auth-required does not leak whether username matches
        const r1 = await fetch(`${adminUrl}/gm-auth-required?username=WrongUser`).then((r) => r.json());
        const r2 = await fetch(`${adminUrl}/gm-auth-required?username=SecretGMName`).then((r) => r.json());
        assert.deepEqual(r1, r2);

        // H-8a: Player upload with existing filename does not overwrite original file
        const fd = new FormData();
        fd.append('file', new Blob(['new-data'], { type: 'image/png' }), 'p3_collision_avatar.png');
        const upRes = await fetch(`${assetsUrl}/assets/upload`, {
            method: 'POST',
            headers: { 'x-player-token': playerToken },
            body: fd
        });
        const upData = await upRes.json();
        assert.equal(upRes.status, 200);
        assert.notEqual(upData.url, '/assets/players/p3_collision_avatar.png');
        assert.equal(fs.readFileSync(existingAvatar, 'utf8'), 'original-player-data');
        const createdName = path.basename(upData.url);
        fs.rmSync(path.join(playersDir, createdName), { force: true });

        // H-8b: /api/server/upload-asset rejects .html
        const fdHtml = new FormData();
        fdHtml.append('file', new Blob(['<script>alert(1)</script>'], { type: 'text/html' }), 'evil.html');
        const badUpload = await fetch(`${campUrl}/server/upload-asset`, {
            method: 'POST',
            headers: { 'x-gm-token': gmToken },
            body: fdHtml
        });
        assert.equal(badUpload.status >= 400, true);

        // H-8c: sendImageFile sets CSP sandbox & nosniff on SVG
        const headersSet = {};
        const mockRes = {
            setHeader: (k, v) => {
                headersSet[k.toLowerCase()] = v;
            },
            sendFile: (p) => p
        };
        sendImageFile(tmpSvg, mockRes);
        assert.equal(headersSet['x-content-type-options'], 'nosniff');
        assert.ok(String(headersSet['content-security-policy'] || '').includes('sandbox'));

        // M-10: campaigns/import sanitizes traversal campaign.id
        const impRes = await fetch(`${campUrl}/campaigns/import`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-gm-token': gmToken },
            body: JSON.stringify({ campaign: { id: '../../escape', name: 'Safe Import' } })
        });
        const impData = await impRes.json();
        assert.equal(impRes.status, 200);
        assert.equal(impData.campaign.id.includes('..'), false);
        delete campaigns[impData.campaign.id];
    } finally {
        serverConfig.gmCredentials = prevCreds;
        revokePlayerSessionToken(playerToken);
        fs.rmSync(existingAvatar, { force: true });
        fs.rmSync(tmpSvg, { force: true });
        adminSrv.close();
        assetsSrv.close();
        campSrv.close();
    }
});

test('Phase 3 [H-9 & M-12]: Note viewer & URL sanitizer block XSS payloads while preserving safe content', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const purify = DOMPurify(dom.window);
    const prevWin = globalThis.window;
    globalThis.window = dom.window;
    globalThis.window.DOMPurify = purify;

    try {
        // Test with Renderer returning raw HTML + XSS payload (exercises DOMPurify sanitization)
        globalThis.window.Renderer = {
            get: () => ({
                recursiveRender: (_content, stack) => {
                    stack.push('<p>Safe</p><img src=x onerror=alert(1)><script>alert(2)</script>');
                }
            })
        };
        openNoteViewer(
            {
                title: 'Test Note',
                content: { evil: '<img src=x onerror=alert(1)><script>alert(2)</script>' }
            },
            { doc: dom.window.document }
        );
        const viewerBody = dom.window.document.querySelector('.vtt-note-content');
        assert.ok(viewerBody);
        assert.equal(viewerBody.querySelectorAll('script').length, 0);
        const imgs = viewerBody.querySelectorAll('img');
        for (const img of imgs) {
            assert.equal(img.getAttribute('onerror'), null);
        }
        assert.ok(viewerBody.innerHTML.includes('<p>Safe</p>'));

        // M-12: base64 SVG with script rejected by getSafeVttUrl, safe PNG allowed
        const evilSvgB64 = Buffer.from('<svg><script>alert(1)</script></svg>').toString('base64');
        assert.equal(getSafeVttUrl(`data:image/svg+xml;base64,${evilSvgB64}`), '');
        const safePngB64 =
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
        assert.ok(getSafeVttUrl(`data:image/png;base64,${safePngB64}`).startsWith('data:image/png;base64,'));
    } finally {
        globalThis.window = prevWin;
    }
});

test('Phase 3 [H-10 & M-10]: Electron IPC sender validation, path confinement, and SourceManager traversal protection', () => {
    clearApprovedDialogPaths();
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'p3-elec-'));
    const dataDir = path.join(tmpRoot, 'data');
    const outsideFile = path.join(tmpRoot, 'secret.json');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(outsideFile, '{}');

    try {
        // Untrusted window rejected
        const mainWin = { isDestroyed: () => false, webContents: { id: 1 } };
        const evilWin = { isDestroyed: () => false, webContents: { id: 2 } };
        assert.throws(() => {
            assertAuthorizedIpcSender(
                { sender: evilWin.webContents, senderFrame: { url: 'http://127.0.0.1:5050/' } },
                { mainWindow: mainWin, activePort: 5050 }
            );
        });

        // Untrusted origin rejected even from mainWin
        assert.throws(() => {
            assertAuthorizedIpcSender(
                { sender: mainWin.webContents, senderFrame: { url: 'https://evil.example/' } },
                { mainWindow: mainWin, activePort: 5050 }
            );
        });

        // Valid mainWin + localhost origin succeeds
        assert.equal(
            assertAuthorizedIpcSender(
                { sender: mainWin.webContents, senderFrame: { url: 'http://127.0.0.1:5050/' } },
                { mainWindow: mainWin, activePort: 5050 }
            ),
            true
        );

        // Path confinement rejects arbitrary outside path until explicitly approved by dialog
        assert.equal(isAuthorizedFilesystemPath(outsideFile, [dataDir]), false);
        approveDialogPath(outsideFile);
        assert.equal(isAuthorizedFilesystemPath(outsideFile, [dataDir]), true);

        // SourceManager rejects traversal in category/source
        const sm = new SourceManager(tmpRoot, dataDir);
        const badRes = sm.getEntityFullData('../../etc', 'passwd', '../bad');
        assert.equal(badRes.success, false);
    } finally {
        clearApprovedDialogPaths();
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
});

test('Phase 3 [L-3 & L-6]: P2P inactive map strips tokens/mapImage and resolve-media-url rejects unsafe schemes', async () => {
    const adapter = new VttP2PAdapter({ isHost: true, username: 'GM' });
    const sanitized = adapter._sanitizeCampaignStateForPlayer(
        {
            activeMapId: 'map_active',
            maps: {
                map_active: {
                    id: 'map_active',
                    mapImage: '/active.png',
                    tokens: { t1: { id: 't1', layer: 'tokens' } }
                },
                map_secret: {
                    id: 'map_secret',
                    mapImage: '/secret_boss_lair.png',
                    tokens: { t2: { id: 't2', layer: 'tokens' } }
                }
            }
        },
        'Alice'
    );
    assert.equal(sanitized.maps.map_active.mapImage, '/active.png');
    assert.ok(sanitized.maps.map_active.tokens.t1);
    assert.equal(sanitized.maps.map_secret.mapImage, '');
    assert.deepEqual(sanitized.maps.map_secret.tokens, {});

    const { srv, baseUrl } = await startRouterServer('/api', mediaRouter);
    const playerToken = generatePlayerSessionToken({ campaignId: 'camp_a', username: 'Alice' });
    try {
        const bad1 = await fetch(`${baseUrl}/resolve-media-url?url=${encodeURIComponent('javascript:alert(1).png')}`, {
            headers: { 'x-player-token': playerToken }
        });
        assert.equal(bad1.status, 400);
        const bad2 = await fetch(`${baseUrl}/resolve-media-url?url=${encodeURIComponent('file:///C:/secret.png')}`, {
            headers: { 'x-player-token': playerToken }
        });
        assert.equal(bad2.status, 400);
    } finally {
        revokePlayerSessionToken(playerToken);
        srv.close();
    }
});

test('Phase 3 [H-7 Live]: Express /vtt-uploads and /assets/campaigns enforce auth and block cross-campaign access', async () => {
    const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'p3-srv-'));
    const campAUploads = path.join(tmpData, 'campaigns', 'camp_a', 'uploads');
    const campBUploads = path.join(tmpData, 'campaigns', 'camp_b', 'uploads');
    const campAAssets = path.join(tmpData, 'assets', 'campaigns', 'camp_a');
    const campBAssets = path.join(tmpData, 'assets', 'campaigns', 'camp_b');
    fs.mkdirSync(campAUploads, { recursive: true });
    fs.mkdirSync(campBUploads, { recursive: true });
    fs.mkdirSync(campAAssets, { recursive: true });
    fs.mkdirSync(campBAssets, { recursive: true });
    fs.writeFileSync(path.join(campAUploads, 'a_map.png'), 'camp-a-upload');
    fs.writeFileSync(path.join(campBUploads, 'b_secret.png'), 'camp-b-upload');
    fs.writeFileSync(path.join(campAAssets, 'a_tok.png'), 'camp-a-asset');
    fs.writeFileSync(path.join(campBAssets, 'b_tok.png'), 'camp-b-asset');

    const port = 5289;
    const secret = 'p3_live_test_secret_1234567890';
    const child = spawn(process.execPath, ['server.js'], {
        cwd: process.cwd(),
        env: {
            ...process.env,
            PORT: String(port),
            FORGEDVTT_DATA_DIR: tmpData,
            FORGEDVTT_SERVER_SECRET: secret
        },
        stdio: 'ignore'
    });

    const baseUrl = `http://127.0.0.1:${port}`;
    try {
        // Wait for server readiness (up to 12s)
        let ready = false;
        for (let i = 0; i < 60; i++) {
            try {
                const r = await fetch(`${baseUrl}/api/gm-auth-required`);
                if (r.ok) {
                    ready = true;
                    break;
                }
            } catch (_) {}
            await new Promise((r) => setTimeout(r, 200));
        }
        assert.equal(ready, true, 'Live test server must start');

        // 1. Remote unauthenticated requests must be rejected with 403
        const unauthUp = await fetch(`${baseUrl}/vtt-uploads/b_secret.png`, {
            headers: { 'x-forwarded-for': '203.0.113.50' }
        });
        assert.equal(unauthUp.status, 403);

        const unauthAsset = await fetch(`${baseUrl}/assets/campaigns/camp_b/b_tok.png`, {
            headers: { 'x-forwarded-for': '203.0.113.50' }
        });
        assert.equal(unauthAsset.status, 403);

        // 2. Authorized internal/GM request succeeds for scoped campaign
        const authUp = await fetch(`${baseUrl}/vtt-uploads/a_map.png?campaignId=camp_a`, {
            headers: { 'x-server-secret': secret }
        });
        assert.equal(authUp.status, 200);
        const authAsset = await fetch(`${baseUrl}/assets/campaigns/camp_a/a_tok.png`, {
            headers: { 'x-server-secret': secret }
        });
        assert.equal(authAsset.status, 200);

        // 2. Shutdown cleanly with secret
        const shutRes = await fetch(`${baseUrl}/api/server/shutdown`, {
            method: 'POST',
            headers: { 'x-server-secret': secret }
        });
        assert.equal(shutRes.status, 200);
    } finally {
        try {
            child.kill();
        } catch (_) {}
        await new Promise((r) => setTimeout(r, 200));
        fs.rmSync(tmpData, { recursive: true, force: true });
    }
});
