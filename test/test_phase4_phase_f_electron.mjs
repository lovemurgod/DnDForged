import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadMainPollingSlice() {
    const src = fs.readFileSync(path.resolve('electron/main.js'), 'utf8');
    const startIdx = src.indexOf('let cachedP2pStatus =');
    const endIdx = src.indexOf('function appendLog(msg)');
    assert.ok(
        startIdx !== -1 && endIdx !== -1 && endIdx > startIdx,
        'Could not locate P2P polling slice in electron/main.js'
    );

    const slice = src.slice(startIdx, endIdx);
    const intervals = [];
    let notifyCount = 0;
    let stringifyCalls = 0;
    const origStringify = JSON.stringify;

    const sandbox = {
        isServerRunning: true,
        mainWindow: { isDestroyed: () => false, isVisible: () => true },
        getServerPort: () => 5050,
        internalHeaders: (extra = {}) => ({ 'x-server-secret': 'test', ...extra }),
        notifyStatusChange: () => {
            notifyCount++;
        },
        fetch: async () => ({
            ok: true,
            json: async () => ({
                status: {
                    active: true,
                    roomCode: 'ABCD-1234',
                    createdAt: 100,
                    peerCount: 1,
                    peers: [{ id: 'p1', username: 'Alice', role: 'Player' }]
                }
            })
        }),
        setInterval: (fn, ms) => {
            const handle = { fn, ms, cleared: false };
            intervals.push(handle);
            return handle;
        },
        clearInterval: (handle) => {
            if (handle) handle.cleared = true;
        },
        JSON: {
            parse: JSON.parse,
            stringify: (...args) => {
                stringifyCalls++;
                return origStringify(...args);
            }
        }
    };

    vm.runInNewContext(
        `${slice}
        globalThis.__exports = {
            hasP2pStatusChanged,
            startP2pStatusPolling,
            stopP2pStatusPolling,
            getCached: () => cachedP2pStatus,
            setCached: (v) => { cachedP2pStatus = v; },
            getTimer: () => p2pPollTimer,
            getInFlight: () => isP2pPollInFlight
        };`,
        sandbox,
        { filename: 'electron/main.js#p2p-polling' }
    );

    return {
        ...sandbox.__exports,
        sandbox,
        intervals,
        getNotifyCount: () => notifyCount,
        getStringifyCalls: () => stringifyCalls,
        resetStringifyCalls: () => {
            stringifyCalls = 0;
        }
    };
}

test('PERF-08: Electron P2P Status Polling & Lifecycle', async (t) => {
    await t.test('hasP2pStatusChanged detects genuine changes and ignores identical cloned payloads', () => {
        const { hasP2pStatusChanged } = loadMainPollingSlice();
        const base = {
            active: true,
            roomCode: 'K7M4-P9Q2',
            createdAt: 12345,
            peerCount: 2,
            peers: [
                { id: 'p1', username: 'Alice', role: 'Player', connectedAt: 10, lastSeen: 20 },
                { id: 'p2', username: 'Bob', role: 'Player', connectedAt: 11, lastSeen: 21 }
            ]
        };
        const identicalClone = structuredClone(base);
        assert.equal(hasP2pStatusChanged(base, identicalClone), false);

        const changedCount = structuredClone(base);
        changedCount.peerCount = 3;
        assert.equal(hasP2pStatusChanged(base, changedCount), true);

        const changedPeer = structuredClone(base);
        changedPeer.peers[1].username = 'Robert';
        assert.equal(hasP2pStatusChanged(base, changedPeer), true);
    });

    await t.test('Polling avoids JSON.stringify, prevents duplicate timers, and cleans up on stop', async () => {
        const harness = loadMainPollingSlice();
        harness.startP2pStatusPolling();
        harness.startP2pStatusPolling(); // idempotent: must not create a second timer
        assert.equal(harness.intervals.length, 1);
        assert.equal(harness.intervals[0].ms, 3000);

        harness.resetStringifyCalls();
        // First tick: status changes from inactive to active -> notifyStatusChange called once
        await harness.intervals[0].fn();
        assert.equal(harness.getNotifyCount(), 1);
        assert.equal(harness.getStringifyCalls(), 0, 'GET status polling must not call JSON.stringify');

        // Second tick: identical status returned -> notifyStatusChange NOT called again
        await harness.intervals[0].fn();
        assert.equal(harness.getNotifyCount(), 1);
        assert.equal(harness.getStringifyCalls(), 0);

        // Hidden window skips polling
        harness.sandbox.mainWindow = { isDestroyed: () => false, isVisible: () => false };
        let fetchCalledWhenHidden = false;
        harness.sandbox.fetch = async () => {
            fetchCalledWhenHidden = true;
            return { ok: true, json: async () => ({}) };
        };
        await harness.intervals[0].fn();
        assert.equal(fetchCalledWhenHidden, false);

        // Stop cleans up timer idempotently
        harness.stopP2pStatusPolling();
        harness.stopP2pStatusPolling();
        assert.equal(harness.intervals[0].cleared, true);
        assert.equal(harness.getTimer(), null);
        assert.equal(harness.getInFlight(), false);
    });
});
