import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import '../vtt/js/network/vtt-p2p-host-engine.js';
import '../vtt/js/network/vtt-p2p-adapter.js';
import { setupSocketSync } from '../vtt/js/canvas/vtt-canvas-socket-sync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

const { VttP2PAdapter, VttP2PHostEngine } = globalThis;

function createMockEmitter() {
    const handlers = new Map();
    return {
        on(ev, fn) {
            if (!handlers.has(ev)) handlers.set(ev, new Set());
            handlers.get(ev).add(fn);
        },
        emit(ev, ...args) {
            for (const fn of handlers.get(ev) || []) fn(...args);
        }
    };
}

test('[Phase 2] vtt-session.js forwards hostKey/expectedHostKey and enforces join handshake timeout', () => {
    const sessionJs = fs.readFileSync(path.join(rootDir, 'vtt', 'js', 'bootstrap', 'vtt-session.js'), 'utf8');
    assert.ok(sessionJs.includes('hostKey: ctx.hostKey || null'), 'Must forward hostKey to VttP2PAdapter');
    assert.ok(
        sessionJs.includes('expectedHostKey: ctx.expectedHostKey || null'),
        'Must forward expectedHostKey to VttP2PAdapter'
    );
    assert.ok(sessionJs.includes('joinHandshakeTimeout'), 'Must enforce join handshake timeout after WebRTC connect');
    assert.ok(sessionJs.includes('reconnect_failed'), 'Must handle reconnect_failed UI feedback');
});

test('[Phase 2] Signaling failure & WebRTC DataConnection error reject promptly and destroy peer (mocked PeerJS)', async () => {
    const prevPeer = globalThis.Peer;
    let destroyedCount = 0;

    try {
        // 1. Signaling failure
        globalThis.Peer = class MockPeerSignalingFail {
            constructor() {
                this._em = createMockEmitter();
                this.destroyed = false;
                queueMicrotask(() => this._em.emit('error', new Error('peer-unavailable')));
            }
            on(ev, fn) {
                this._em.on(ev, fn);
            }
            destroy() {
                this.destroyed = true;
                destroyedCount++;
            }
        };

        const clientSigFail = new VttP2PAdapter({ isHost: false, username: 'Alice' });
        await assert.rejects(() => clientSigFail.connectWithRoomCode('ABCD-EFGH'), /peer-unavailable/);
        assert.ok(destroyedCount >= 1);

        // 2. WebRTC DataConnection error before open rejects immediately
        globalThis.Peer = class MockPeerConnFail {
            constructor() {
                this._em = createMockEmitter();
                this.destroyed = false;
                queueMicrotask(() => this._em.emit('open', 'client_1'));
            }
            on(ev, fn) {
                this._em.on(ev, fn);
            }
            connect() {
                const connEm = createMockEmitter();
                const conn = {
                    open: false,
                    on: (ev, fn) => connEm.on(ev, fn),
                    close: () => {}
                };
                queueMicrotask(() => connEm.emit('error', new Error('ICE negotiation failed')));
                return conn;
            }
            destroy() {
                this.destroyed = true;
                destroyedCount++;
            }
        };

        const clientConnFail = new VttP2PAdapter({ isHost: false, username: 'Alice' });
        await assert.rejects(() => clientConnFail.connectWithRoomCode('ABCD-EFGH'), /ICE negotiation failed/);
    } finally {
        globalThis.Peer = prevPeer;
    }
});

test('[Phase 2] Stale peer replacement does not delete active replacement peer and prunes rate windows (mocked)', () => {
    const host = new VttP2PAdapter({ isHost: true, username: 'GM' });
    const em1 = createMockEmitter();
    const em2 = createMockEmitter();

    let closedOld = false;
    const conn1 = {
        peer: 'peer_dup',
        open: true,
        on: (ev, fn) => em1.on(ev, fn),
        close: () => {
            closedOld = true;
        },
        send: () => {}
    };
    const conn2 = {
        peer: 'peer_dup',
        open: true,
        on: (ev, fn) => em2.on(ev, fn),
        close: () => {},
        send: () => {}
    };

    const disconnectedEvents = [];
    host.on('peer:disconnected', (d) => disconnectedEvents.push(d));

    host._wirePeerJsConnection(conn1);
    const firstRecord = host.peers.get('peer_dup');
    em1.emit('open');

    // Replacement connection with same peerId arrives before conn1 closes
    host._wirePeerJsConnection(conn2);
    const secondRecord = host.peers.get('peer_dup');
    assert.strictEqual(closedOld, true, 'Superseded connection must be closed');
    assert.notStrictEqual(firstRecord, secondRecord);

    // Late close on conn1 must NOT remove conn2 or emit peer:disconnected
    em1.emit('close');
    assert.strictEqual(host.peers.get('peer_dup'), secondRecord, 'Replacement peer must remain registered');
    assert.strictEqual(disconnectedEvents.length, 0);

    // Intentional host shutdown cleans up peers
    host.disconnect();
    assert.strictEqual(host.peers.size, 0);
});

test('[Phase 2] Bounded client DataConnection reconnects on unexpected close and stops on intentional disconnect (mocked)', async () => {
    const prevPeer = globalThis.Peer;
    let connectCalls = 0;
    let lastConnEm = null;

    globalThis.Peer = class MockPeerReconnect {
        constructor() {
            this._em = createMockEmitter();
            this.destroyed = false;
            this.disconnected = false;
            queueMicrotask(() => this._em.emit('open', 'client_rc'));
        }
        on(ev, fn) {
            this._em.on(ev, fn);
        }
        reconnect() {
            this.disconnected = false;
        }
        connect() {
            connectCalls++;
            const connEm = createMockEmitter();
            lastConnEm = connEm;
            const conn = {
                open: true,
                on: (ev, fn) => connEm.on(ev, fn),
                close: () => connEm.emit('close'),
                send: () => {}
            };
            queueMicrotask(() => connEm.emit('open'));
            return conn;
        }
        destroy() {
            this.destroyed = true;
        }
    };

    try {
        const client = new VttP2PAdapter({ isHost: false, username: 'Bob' });
        const reconnectAttempts = [];
        let reconnectedCount = 0;
        client.io.on('reconnect_attempt', (n) => reconnectAttempts.push(n));
        client.io.on('reconnect', () => reconnectedCount++);

        await client.connectWithRoomCode('WXYZ-1234');
        assert.strictEqual(client.connected, true);
        assert.strictEqual(connectCalls, 1);

        // Unexpected DataConnection drop triggers bounded reconnect (1000ms initial backoff)
        lastConnEm.emit('close');
        assert.strictEqual(client.connected, false);
        assert.deepEqual(reconnectAttempts, [1]);

        await new Promise((r) => setTimeout(r, 1150));
        assert.strictEqual(connectCalls, 2);
        assert.strictEqual(client.connected, true);
        assert.strictEqual(reconnectedCount, 1);

        // Intentional disconnect must NOT schedule another reconnect
        client.disconnect();
        await new Promise((r) => setTimeout(r, 50));
        assert.strictEqual(connectCalls, 2);
        assert.strictEqual(client._reconnectTimer, null);
    } finally {
        globalThis.Peer = prevPeer;
    }
});

test('[Phase 2] Per-peer send serialization and _syncSeq prevent stale snapshots from overwriting newer deltas', async () => {
    // 1. Per-peer send serialization: large chunked snapshot followed by small delta arrive strictly in order
    const host = new VttP2PAdapter({ isHost: true, username: 'GM' });
    const sentPackets = [];
    const peer = {
        id: 'peer_order',
        joined: true,
        conn: {
            open: true,
            dataChannel: {
                readyState: 'open',
                bufferedAmount: 512 * 1024, // trigger backpressure on first chunk
                addEventListener: () => {},
                removeEventListener: () => {}
            },
            send: (txt) => sentPackets.push(JSON.parse(txt))
        }
    };

    const bigSnapshot = JSON.stringify({
        type: 'event',
        event: 'campaign:state-sync',
        args: [{ id: 'c1', maps: { m1: { padding: 'x'.repeat(20000) } }, _syncSeq: 2 }]
    });
    const smallDelta = JSON.stringify({
        type: 'event',
        event: 'token:updated_delta',
        args: [{ mapId: 'm1', tokenId: 't1', changes: { x: 250 } }]
    });

    const pSnap = host._sendToPeer(peer, bigSnapshot);
    const pDelta = host._sendToPeer(peer, smallDelta);

    // Release backpressure after a tick
    setTimeout(() => {
        peer.conn.dataChannel.bufferedAmount = 0;
    }, 30);

    await Promise.all([pSnap, pDelta]);
    const lastPacket = sentPackets[sentPackets.length - 1];
    assert.strictEqual(lastPacket.type, 'event');
    assert.strictEqual(lastPacket.event, 'token:updated_delta', 'Small delta must not overtake chunked snapshot');

    // 2. Client setupSocketSync rejects stale _syncSeq snapshots
    const prevDoc = globalThis.document;
    globalThis.document = { getElementById: () => null };
    try {
        const mockSocket = createMockEmitter();
        const vtt = {
            socket: mockSocket,
            role: 'Player',
            username: 'Alice',
            _lastCampaignSyncSeq: 5,
            campaignState: { id: 'c1', maps: { m1: { id: 'm1', tokens: { t1: { id: 't1', x: 500 } } } } }
        };
        const ctx = {
            vtt,
            currentMapId: 'm1',
            tokens: vtt.campaignState.maps.m1.tokens,
            selectedTokenIds: new Set(),
            loadMap: () => {},
            renderAll: () => {},
            updatePreviewBanner: () => {}
        };
        setupSocketSync(ctx);

        // Stale snapshot (_syncSeq: 3 < 5) must be ignored
        mockSocket.emit('campaign:state-sync', {
            id: 'c1',
            _syncSeq: 3,
            activeMapId: 'm1',
            maps: { m1: { id: 'm1', tokens: { t1: { id: 't1', x: 100 } } } }
        });
        assert.strictEqual(vtt.campaignState.maps.m1.tokens.t1.x, 500, 'Stale snapshot must not overwrite newer state');

        // Newer snapshot (_syncSeq: 6 > 5) must apply
        mockSocket.emit('campaign:state-sync', {
            id: 'c1',
            _syncSeq: 6,
            activeMapId: 'm1',
            maps: { m1: { id: 'm1', tokens: { t1: { id: 't1', x: 600 } } } }
        });
        assert.strictEqual(vtt.campaignState.maps.m1.tokens.t1.x, 600);
        assert.strictEqual(vtt._lastCampaignSyncSeq, 6);
    } finally {
        globalThis.document = prevDoc;
    }
});

test('[Phase 2] Interrupted RPC transfer cleanup via rpc-abort and presence updates on join/disconnect', () => {
    const adapter = new VttP2PAdapter({ isHost: true, username: 'GM' });
    const transferErrors = [];
    adapter.on('p2p:transfer-error', (e) => transferErrors.push(e));

    adapter._handleIncomingData({ type: 'rpc-start', id: 'rpc_abort_1', totalChunks: 4, totalBytes: 1000 });
    assert.strictEqual(adapter._rpcTransfers.has('rpc_abort_1'), true);
    adapter._handleIncomingData({ type: 'rpc-abort', id: 'rpc_abort_1' });
    assert.strictEqual(adapter._rpcTransfers.has('rpc_abort_1'), false);
    assert.strictEqual(transferErrors[0]?.reason, 'aborted');

    // Host presence update on join and disconnect
    const presenceUpdates = [];
    adapter.on('players:presence', (p) => presenceUpdates.push(p.onlinePlayers));
    globalThis.VTT = { campaignState: { id: 'c1', maps: {}, characters: {} }, chatHistory: [] };

    const peerRec = { id: 'p_alice', joined: false, conn: { open: true, send: () => {}, close: () => {} } };
    adapter.peers.set('p_alice', peerRec);
    adapter._handleIncomingData(
        { type: 'event', event: 'join', args: [{ username: 'Alice', role: 'Player' }] },
        peerRec
    );
    assert.deepEqual(presenceUpdates[presenceUpdates.length - 1], ['Alice']);

    adapter._cleanupHostPeer('p_alice', peerRec);
    assert.deepEqual(presenceUpdates[presenceUpdates.length - 1], []);
    delete globalThis.VTT;
});
