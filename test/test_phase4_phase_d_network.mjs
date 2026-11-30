import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { initSocketServer } from '../server/socket.js';
import { campaigns } from '../server/state.js';
import { MockSocket } from './helpers/mock-socket.mjs';
import { setupSocketSync } from '../vtt/js/canvas/vtt-canvas-socket-sync.js';

function createSocketIoHarness(campId) {
    let connectionHandler = null;
    const rooms = new Map();
    const sockets = new Map();
    const io = {
        sockets: {
            adapter: { rooms },
            sockets
        },
        on(ev, fn) {
            if (ev === 'connection') connectionHandler = fn;
        },
        to(room) {
            return {
                emit(event, data) {
                    const members = rooms.get(room);
                    if (!members) return;
                    for (const sid of members) {
                        const s = sockets.get(sid);
                        if (s) s._emitted.push({ event, data });
                    }
                }
            };
        }
    };

    initSocketServer(io);

    function connectClient(id, role, username) {
        const sock = new MockSocket({ id });
        sock._emitted = [];
        sock.role = role;
        sock.username = username;
        sock.campaignId = campId;
        sock.handshake = { headers: {} };
        sock.emit = (event, data) => {
            sock._emitted.push({ event, data });
            return true;
        };
        sock.join = (room) => {
            sock.rooms.add(room);
            if (!rooms.has(room)) rooms.set(room, new Set());
            rooms.get(room).add(id);
        };
        sock.trigger = (event, data) => {
            for (const fn of sock.listeners(event)) {
                fn(data);
            }
        };
        sockets.set(id, sock);
        sock.join(campId);
        connectionHandler(sock);
        return sock;
    }

    return { io, connectClient };
}

function createRichTestCampaign(campId) {
    // Include multiple maps with walls/lights/tokens so campaign:state-sync payload size is measurable
    const fillerWalls = Array.from({ length: 40 }, (_, i) => ({ x1: i * 10, y1: 0, x2: i * 10 + 5, y2: 100 }));
    return {
        id: campId,
        name: 'Phase D Test Campaign',
        activeMapId: 'map_src',
        activeGMMapId: 'map_src',
        playerMapOverrides: {},
        characters: {},
        maps: {
            map_src: {
                id: 'map_src',
                name: 'Tavern',
                walls: fillerWalls,
                lights: [{ id: 'l1', x: 50, y: 50 }],
                portals: [
                    {
                        id: 'p_out',
                        geom: { x: 100, y: 100 },
                        targetMapId: 'map_dst',
                        targetPortalId: 'p_in',
                        walkThrough: true,
                        isSecret: false,
                        isLocked: false
                    }
                ],
                tokens: {
                    tok_alice: {
                        id: 'tok_alice',
                        name: 'AliceHero',
                        x: 100,
                        y: 100,
                        layer: 'token',
                        isPlayer: true,
                        owner: 'Alice',
                        gmNotes: 'SECRET_ALICE_NOTE'
                    },
                    tok_bob: {
                        id: 'tok_bob',
                        name: 'BobHero',
                        x: 120,
                        y: 100,
                        layer: 'token',
                        isPlayer: true,
                        owner: 'Bob'
                    },
                    tok_secret: {
                        id: 'tok_secret',
                        name: 'HiddenAssassin',
                        x: 100,
                        y: 100,
                        layer: 'gm',
                        hidden: true,
                        isVisible: false,
                        gmNotes: 'GM_ONLY_TRAP_AMBUSH'
                    }
                }
            },
            map_dst: {
                id: 'map_dst',
                name: 'Crypt',
                walls: fillerWalls,
                lights: [{ id: 'l2', x: 200, y: 200 }],
                traps: [
                    { id: 'trap_vis', name: 'Spike', hidden: false },
                    { id: 'trap_hid', name: 'SecretPit', hidden: true, isSecret: true }
                ],
                notes: [
                    { id: 'n_pub', text: 'Public', isPublic: true },
                    { id: 'n_gm', text: 'GM Secret', isPublic: false, author: 'GM' }
                ],
                portals: [
                    { id: 'p_in', geom: { x: 300, y: 300 }, isSecret: false },
                    { id: 'p_sec', geom: { x: 400, y: 400 }, isSecret: true }
                ],
                tokens: {
                    tok_gm_boss: {
                        id: 'tok_gm_boss',
                        name: 'Lich',
                        x: 500,
                        y: 500,
                        layer: 'gm',
                        hidden: true,
                        gmNotes: 'BOSS_PHASES'
                    }
                }
            }
        }
    };
}

function loadP2PHostEngine() {
    const sandbox = {
        console,
        structuredClone,
        setTimeout,
        clearTimeout,
        VTT: {}
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    const code = fs.readFileSync(path.resolve('vtt/js/network/vtt-p2p-host-engine.js'), 'utf8');
    vm.runInNewContext(code, sandbox, { filename: 'vtt-p2p-host-engine.js' });
    return { VttP2PHostEngine: sandbox.VttP2PHostEngine, sandbox };
}

test('PERF-04A: Socket.IO Portal Teleportation Targeted Incremental Sync', async (t) => {
    await t.test(
        'Single-token teleport updates state, sanitizes map:full_data, and emits 0 campaign:state-sync snapshots',
        () => {
            const campId = `p4d_single_${Date.now()}`;
            campaigns[campId] = createRichTestCampaign(campId);

            const { connectClient } = createSocketIoHarness(campId);
            const gmSocket = connectClient('sock_gm', 'GM', 'GM');
            const aliceSocket = connectClient('sock_alice', 'Player', 'Alice');
            const bobSocket = connectClient('sock_bob', 'Player', 'Bob');

            // Capture full campaign:state-sync baseline payload size from join for comparison
            aliceSocket.trigger('map:request_sync', { mapId: 'map_src' });
            const baselineSync =
                aliceSocket._emitted.find((e) => e.event === 'map:full_data')?.data || campaigns[campId];
            const baselineSyncBytes = JSON.stringify(campaigns[campId]).length;

            gmSocket._emitted.length = 0;
            aliceSocket._emitted.length = 0;
            bobSocket._emitted.length = 0;

            gmSocket.trigger('portal:teleport_inter_map', {
                sourceMapId: 'map_src',
                targetMapId: 'map_dst',
                targetPortalId: 'p_in',
                tokenId: 'tok_alice',
                targetX: 300,
                targetY: 300,
                username: 'Alice'
            });

            // Verify campaign state mutations
            assert.equal(campaigns[campId].maps.map_src.tokens.tok_alice, undefined, 'Source token must be removed');
            assert.equal(campaigns[campId].maps.map_dst.tokens.tok_alice.x, 300, 'Destination token must be created');
            assert.equal(campaigns[campId].playerMapOverrides.Alice, 'map_dst', 'Player map override must update');

            // Verify 0 campaign:state-sync broadcasts to any client
            assert.equal(gmSocket._emitted.filter((e) => e.event === 'campaign:state-sync').length, 0);
            assert.equal(aliceSocket._emitted.filter((e) => e.event === 'campaign:state-sync').length, 0);
            assert.equal(bobSocket._emitted.filter((e) => e.event === 'campaign:state-sync').length, 0);

            // GM receives lightweight campaign:patch for playerMapOverrides (and NOT map:activated)
            const gmPatch = gmSocket._emitted.find((e) => e.event === 'campaign:patch')?.data;
            assert.equal(gmPatch?.scope, 'player_map_overrides');
            assert.equal(gmPatch?.playerMapOverrides?.Alice, 'map_dst');
            assert.equal(gmSocket._emitted.filter((e) => e.event === 'map:activated').length, 0);

            // Affected player (Alice) receives sanitized map:full_data + map:activated
            const aliceMapData = aliceSocket._emitted.find((e) => e.event === 'map:full_data')?.data;
            assert.equal(aliceMapData?.mapId, 'map_dst');
            assert.equal(
                aliceMapData?.map?.tokens?.tok_gm_boss,
                undefined,
                'GM token must be stripped from map:full_data'
            );
            assert.equal(aliceMapData?.map?.tokens?.tok_alice?.gmNotes, undefined, 'gmNotes must be stripped');
            assert.equal(aliceMapData?.map?.traps?.length, 1, 'Hidden traps must be stripped');
            assert.equal(aliceMapData?.map?.portals?.length, 1, 'Secret portals must be stripped');
            assert.equal(aliceMapData?.map?.notes?.length, 1, 'Private GM notes must be stripped');

            const aliceActivated = aliceSocket._emitted.find((e) => e.event === 'map:activated')?.data;
            assert.equal(aliceActivated?.mapId, 'map_dst');

            // Unaffected player (Bob) receives only token:deleted, token:added (sanitized), and portal:teleported
            assert.equal(bobSocket._emitted.filter((e) => e.event === 'map:full_data').length, 0);
            assert.equal(bobSocket._emitted.filter((e) => e.event === 'map:activated').length, 0);
            const bobAdded = bobSocket._emitted.find((e) => e.event === 'token:added')?.data;
            assert.equal(bobAdded?.token?.gmNotes, undefined);

            const bobBytes = JSON.stringify(bobSocket._emitted).length;
            assert.ok(
                bobBytes < baselineSyncBytes,
                `Unaffected player payload (${bobBytes}B) must be smaller than full campaign sync (${baselineSyncBytes}B)`
            );

            delete campaigns[campId];
        }
    );

    await t.test('Batch teleportation & GM-only hidden token isolation emit 0 campaign:state-sync snapshots', () => {
        const campId = `p4d_batch_${Date.now()}`;
        campaigns[campId] = createRichTestCampaign(campId);

        const { connectClient } = createSocketIoHarness(campId);
        const gmSocket = connectClient('sock_gm2', 'GM', 'GM');
        const aliceSocket = connectClient('sock_alice2', 'Player', 'Alice');

        gmSocket._emitted.length = 0;
        aliceSocket._emitted.length = 0;

        gmSocket.trigger('portal:teleport_inter_map_batch', {
            sourceMapId: 'map_src',
            targetMapId: 'map_dst',
            targetPortalId: 'p_in',
            transitions: [
                { tokenId: 'tok_alice', targetX: 300, targetY: 300, username: 'Alice' },
                { tokenId: 'tok_secret', targetX: 320, targetY: 320, username: 'GM' }
            ]
        });

        assert.equal(gmSocket._emitted.filter((e) => e.event === 'campaign:state-sync').length, 0);
        assert.equal(aliceSocket._emitted.filter((e) => e.event === 'campaign:state-sync').length, 0);

        const aliceBatch = aliceSocket._emitted.find((e) => e.event === 'portal:teleported_batch')?.data;
        assert.equal(aliceBatch?.tokens?.length, 1, 'Hidden GM token must not appear in player batch event');
        assert.equal(aliceBatch?.tokens?.[0]?.tokenId, 'tok_alice');

        const gmBatch = gmSocket._emitted.find((e) => e.event === 'portal:teleported_batch')?.data;
        assert.equal(gmBatch?.tokens?.length, 2, 'GM must see both visible and hidden tokens in batch event');

        delete campaigns[campId];
    });
});

test('PERF-04A & PERF-04B: P2P Host Engine Targeted Portal Sync & structuredClone Equivalence', async (t) => {
    const { VttP2PHostEngine, sandbox } = loadP2PHostEngine();

    await t.test('P2P portal teleportation uses targeted sync without emitCampaignSyncToAll', () => {
        const camp = createRichTestCampaign('p2p_camp');
        sandbox.VTT.campaignState = camp;
        const hostDispatched = [];
        const peerPackets = { peer_alice: [], peer_bob: [] };

        const adapter = {
            id: 'host_peer',
            username: 'GM',
            role: 'GM',
            peerId: 'host_peer',
            campaignState: camp,
            peers: new Map([
                ['peer_alice', { joined: true, role: 'Player', username: 'Alice' }],
                ['peer_bob', { joined: true, role: 'Player', username: 'Bob' }]
            ]),
            _dispatch(event, data) {
                hostDispatched.push({ event, data });
            },
            _sendToPeer(peer, payload) {
                peerPackets[peer.username === 'Alice' ? 'peer_alice' : 'peer_bob'].push(JSON.parse(payload));
            },
            _sanitizeCampaignStateForPlayer(c) {
                return c;
            }
        };

        VttP2PHostEngine.processEvent({
            adapter,
            event: 'portal:teleport_inter_map',
            args: [
                {
                    sourceMapId: 'map_src',
                    targetMapId: 'map_dst',
                    targetPortalId: 'p_in',
                    tokenId: 'tok_alice',
                    targetX: 310,
                    targetY: 310,
                    username: 'Alice'
                }
            ],
            senderPeer: null
        });

        assert.equal(hostDispatched.filter((e) => e.event === 'campaign:state-sync').length, 0);
        assert.equal(peerPackets.peer_alice.filter((p) => p.event === 'campaign:state-sync').length, 0);
        assert.equal(peerPackets.peer_bob.filter((p) => p.event === 'campaign:state-sync').length, 0);

        const aliceFull = peerPackets.peer_alice.find((p) => p.event === 'map:full_data')?.args?.[0];
        assert.equal(aliceFull?.mapId, 'map_dst');
        assert.equal(aliceFull?.map?.tokens?.tok_gm_boss, undefined);
        assert.equal(aliceFull?.map?.portals?.length, 1);
        assert.ok(peerPackets.peer_alice.some((p) => p.event === 'map:activated'));
        assert.equal(peerPackets.peer_bob.filter((p) => p.event === 'map:full_data').length, 0);
    });

    await t.test('P2P token:add and character:update cloning produces isolated equivalent objects', () => {
        const camp = createRichTestCampaign('p2p_clone');
        sandbox.VTT.campaignState = camp;
        camp.characters.c1 = { id: 'c1', name: 'Hero', owner: 'Alice', stats: { hp: 30 }, gmNotes: 'SECRET' };
        const sent = [];
        const adapter = {
            id: 'host',
            username: 'GM',
            role: 'GM',
            peerId: 'host',
            campaignState: camp,
            peers: new Map([['p1', { joined: true, role: 'Player', username: 'Alice' }]]),
            _dispatch() {},
            _sendToPeer(_peer, payload) {
                sent.push(payload);
            },
            _sanitizeCampaignStateForPlayer: (c) => c
        };

        const srcTok = {
            id: 't_new',
            name: 'Wolf',
            x: 50,
            y: 50,
            layer: 'token',
            auras: [{ r: 10 }],
            _animReq: { x: 1 }
        };
        VttP2PHostEngine.processEvent({
            adapter,
            event: 'token:add',
            args: [{ mapId: 'map_src', tokenId: 't_new', token: srcTok }],
            senderPeer: null
        });
        // Mutating original input must not mutate stored token
        srcTok.auras[0].r = 999;
        assert.equal(camp.maps.map_src.tokens.t_new.auras[0].r, 10);
        assert.equal(camp.maps.map_src.tokens.t_new._animReq, undefined);
    });
});

test('Client consumer: campaign:patch player_map_overrides updates vtt.campaignState', () => {
    const handlers = {};
    const vtt = {
        role: 'GM',
        username: 'GM',
        socket: {
            id: 's1',
            on(ev, fn) {
                handlers[ev] = fn;
            }
        },
        campaignState: {
            activeMapId: 'map_src',
            playerMapOverrides: { Bob: 'map_src' },
            maps: {}
        }
    };
    setupSocketSync({ vtt, currentMapId: 'map_src' });
    handlers['campaign:patch']({ scope: 'player_map_overrides', playerMapOverrides: { Alice: 'map_dst' } });
    assert.equal(vtt.campaignState.playerMapOverrides.Alice, 'map_dst');
    assert.equal(vtt.campaignState.playerMapOverrides.Bob, 'map_src');
});
