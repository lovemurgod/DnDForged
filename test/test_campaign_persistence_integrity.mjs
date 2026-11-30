import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

function createRealisticMockIndexedDB({
    initialKv = {},
    missingStores = [],
    failReadMode = null,
    failWriteMode = null,
    readDelayMs = 0,
    writeDelayMs = 0,
    onPutHook = null
} = {}) {
    const storeData = new Map();
    for (const [k, v] of Object.entries(initialKv)) {
        storeData.set(`kv:${k}`, structuredClone(v));
    }

    const availableStores = new Set(['kv', 'assets'].filter((s) => !missingStores.includes(s)));
    const objectStoreNames = {
        contains: (name) => availableStores.has(name)
    };

    const schedule = (ms, fn) => {
        if (ms > 0) setTimeout(fn, ms);
        else queueMicrotask(fn);
    };

    const state = {
        failReadMode,
        failWriteMode,
        readDelayMs,
        writeDelayMs,
        onPutHook,
        putCount: 0,
        getCount: 0,
        txCompletedCount: 0
    };

    const db = {
        objectStoreNames,
        close: () => {},
        onclose: null,
        onversionchange: null,
        transaction: (storeName) => {
            if (!availableStores.has(storeName)) {
                const err = new Error(`Object store "${storeName}" not found`);
                err.name = 'NotFoundError';
                throw err;
            }
            const tx = {
                error: null,
                oncomplete: null,
                onerror: null,
                onabort: null,
                objectStore: () => ({
                    get: (key) => {
                        state.getCount++;
                        const req = {
                            result: undefined,
                            error: null,
                            onsuccess: null,
                            onerror: null
                        };
                        schedule(state.readDelayMs, () => {
                            if (state.failReadMode === 'error') {
                                const err = new Error('Simulated IndexedDB read failure');
                                req.error = err;
                                tx.error = err;
                                req.onerror?.();
                                return;
                            }
                            if (state.failReadMode === 'abort') {
                                tx.error = new Error('Simulated read transaction abort');
                                tx.onabort?.();
                                return;
                            }
                            const val = storeData.get(`${storeName}:${key}`);
                            req.result = val === undefined ? undefined : structuredClone(val);
                            req.onsuccess?.();
                            tx.oncomplete?.();
                        });
                        return req;
                    },
                    put: (val, key) => {
                        state.putCount++;
                        const req = { error: null, onsuccess: null, onerror: null };
                        const delay =
                            typeof state.writeDelayMs === 'function'
                                ? state.writeDelayMs(val, key)
                                : state.writeDelayMs;
                        schedule(delay, () => {
                            const mode =
                                typeof state.failWriteMode === 'function'
                                    ? state.failWriteMode(val, key)
                                    : state.failWriteMode;
                            if (mode === 'req-error') {
                                const err = new Error('Simulated IndexedDB put request error');
                                req.error = err;
                                tx.error = err;
                                req.onerror?.();
                                return;
                            }
                            if (mode === 'quota') {
                                const err = new Error('Storage quota exceeded');
                                err.name = 'QuotaExceededError';
                                req.error = err;
                                tx.error = err;
                                tx.onerror?.();
                                return;
                            }
                            if (mode === 'abort') {
                                tx.error = new Error('Transaction aborted');
                                tx.onabort?.();
                                return;
                            }
                            if (mode === 'req-success-then-tx-abort') {
                                // Request succeeds, but transaction aborts before committing!
                                req.onsuccess?.();
                                tx.error = new Error('Transaction aborted after put');
                                tx.onabort?.();
                                return;
                            }
                            if (state.onPutHook) state.onPutHook(val, key);
                            const k = key ?? val?.id;
                            storeData.set(`${storeName}:${k}`, structuredClone(val));
                            req.onsuccess?.();
                            state.txCompletedCount++;
                            tx.oncomplete?.();
                        });
                        return req;
                    },
                    delete: (key) => {
                        const req = { error: null, onsuccess: null, onerror: null };
                        schedule(0, () => {
                            storeData.delete(`${storeName}:${key}`);
                            req.onsuccess?.();
                            tx.oncomplete?.();
                        });
                        return req;
                    },
                    getAll: () => {
                        const req = { result: [], error: null, onsuccess: null, onerror: null };
                        schedule(0, () => {
                            req.onsuccess?.();
                            tx.oncomplete?.();
                        });
                        return req;
                    }
                })
            };
            return tx;
        }
    };

    return {
        storeData,
        state,
        indexedDB: {
            open: () => {
                const req = {
                    result: db,
                    error: null,
                    onupgradeneeded: null,
                    onsuccess: null,
                    onerror: null,
                    onblocked: null
                };
                queueMicrotask(() => req.onsuccess?.());
                return req;
            }
        }
    };
}

function loadStaticShimContext(mockEnv) {
    const shimCode = fs.readFileSync(path.join(rootDir, 'vtt', 'js', 'network', 'vtt-static-shim.js'), 'utf8');
    const toasts = [];
    const events = [];
    const mockWindow = {
        __FORGEDVTT_STATIC_WEB__: true,
        location: { origin: 'https://forgedvtt.com' },
        fetch: async () => new Response('ok', { status: 200 }),
        showToast: (msg, type) => toasts.push({ msg, type }),
        dispatchEvent: (ev) => events.push(ev),
        CustomEvent: class CustomEvent {
            constructor(type, init) {
                this.type = type;
                this.detail = init?.detail;
            }
        }
    };
    vm.runInNewContext(shimCode, {
        window: mockWindow,
        indexedDB: mockEnv.indexedDB,
        localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
        URL,
        Response,
        TextEncoder,
        Uint8Array,
        setTimeout,
        clearTimeout,
        structuredClone,
        console
    });
    return { mockWindow, toasts, events };
}

test('CRITICAL REGRESSION: Failed IndexedDB read never overwrites existing multi-campaign collection', async () => {
    const originalCampaigns = {
        camp_1: { id: 'camp_1', name: 'Curse of Strahd', maps: { m1: { id: 'm1', name: 'Barovia' } }, updatedAt: 1000 },
        camp_2: { id: 'camp_2', name: 'Lost Mine', maps: { m2: { id: 'm2', name: 'Phandalin' } }, updatedAt: 2000 }
    };
    const mockEnv = createRealisticMockIndexedDB({
        initialKv: { campaigns: originalCampaigns },
        failReadMode: 'error'
    });
    const { mockWindow, events } = loadStaticShimContext(mockEnv);

    // Attempt to save camp_1 while IndexedDB read is failing
    await assert.rejects(async () => {
        const p = mockWindow.__persistStaticCampaign({
            id: 'camp_1',
            name: 'Curse of Strahd (Edited)',
            maps: { m1: { id: 'm1', name: 'Barovia' } }
        });
        p.catch(() => {});
        await mockWindow.__flushStaticCampaign();
        await p;
    }, /read/i);

    // Original collection in IndexedDB must remain completely untouched
    const stored = mockEnv.storeData.get('kv:campaigns');
    assert.deepEqual(stored, originalCampaigns);
    assert.strictEqual(mockEnv.state.putCount, 0, 'Must not issue put() when read fails');
    assert.ok(events.some((e) => e.type === 'forgedvtt:persistence-error'));
    assert.ok(mockWindow.__getStaticPersistenceStatus().hasUnsavedChanges);
});

test('IndexedDB: empty store, existing store, missing object store, put error, tx abort, tx completion, quota error', async () => {
    // 1. Empty store works normally
    const emptyEnv = createRealisticMockIndexedDB();
    const { mockWindow: wEmpty } = loadStaticShimContext(emptyEnv);
    await wEmpty.__persistStaticCampaign({ id: 'camp_new', name: 'Fresh' });
    assert.ok(emptyEnv.storeData.get('kv:campaigns')?.camp_new);
    assert.ok(emptyEnv.storeData.get('kv:campaigns_backup')?.camp_new);

    // 2. Existing store preserves other campaigns
    const existEnv = createRealisticMockIndexedDB({
        initialKv: { campaigns: { camp_old: { id: 'camp_old', name: 'Old' } } }
    });
    const { mockWindow: wExist } = loadStaticShimContext(existEnv);
    await wExist.__persistStaticCampaign({ id: 'camp_added', name: 'Added' });
    assert.ok(existEnv.storeData.get('kv:campaigns')?.camp_old);
    assert.ok(existEnv.storeData.get('kv:campaigns')?.camp_added);

    // 3. Missing object store rejects
    const missingEnv = createRealisticMockIndexedDB({ missingStores: ['kv'] });
    const { mockWindow: wMissing } = loadStaticShimContext(missingEnv);
    await assert.rejects(async () => {
        const p = wMissing.__persistStaticCampaign({ id: 'camp_x', name: 'X' });
        p.catch(() => {});
        await wMissing.__flushStaticCampaign();
    }, /unavailable/i);

    // 4. Failed write request (req.onerror) rejects
    const reqErrEnv = createRealisticMockIndexedDB({ failWriteMode: 'req-error' });
    const { mockWindow: wReqErr } = loadStaticShimContext(reqErrEnv);
    await assert.rejects(async () => {
        const p = wReqErr.__persistStaticCampaign({ id: 'camp_x', name: 'X' });
        p.catch(() => {});
        await wReqErr.__flushStaticCampaign();
    }, /put request error/i);

    // 5. Transaction abort after put req.onsuccess still rejects!
    const txAbortEnv = createRealisticMockIndexedDB({ failWriteMode: 'req-success-then-tx-abort' });
    const { mockWindow: wTxAbort } = loadStaticShimContext(txAbortEnv);
    await assert.rejects(async () => {
        const p = wTxAbort.__persistStaticCampaign({ id: 'camp_x', name: 'X' });
        p.catch(() => {});
        await wTxAbort.__flushStaticCampaign();
    }, /aborted/i);
    assert.strictEqual(wTxAbort.__getStaticPersistenceStatus().hasUnsavedChanges, true);

    // 6. QuotaExceededError produces user-friendly quota message
    const quotaEnv = createRealisticMockIndexedDB({ failWriteMode: 'quota' });
    const { mockWindow: wQuota } = loadStaticShimContext(quotaEnv);
    await assert.rejects(async () => {
        const p = wQuota.__persistStaticCampaign({ id: 'camp_q', name: 'Q' });
        p.catch(() => {});
        await wQuota.__flushStaticCampaign();
    }, /quota/i);
    assert.ok(/quota exceeded/i.test(wQuota.__getStaticPersistenceStatus().lastError || ''));
});

test('Debounce: rapid updates, separate campaigns, serialized ordering, and failed write', async () => {
    // 1. Rapid updates persist only final state
    const env = createRealisticMockIndexedDB({
        writeDelayMs: (val) => (val?.camp_a?.version === 1 ? 35 : 5)
    });
    const { mockWindow } = loadStaticShimContext(env);

    const p1 = mockWindow.__persistStaticCampaign({ id: 'camp_a', name: 'A', version: 1 });
    const p2 = mockWindow.__persistStaticCampaign({ id: 'camp_a', name: 'A', version: 2 });
    const p3 = mockWindow.__persistStaticCampaign({ id: 'camp_a', name: 'A', version: 3 });

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(r2.ok, true);
    assert.strictEqual(r3.ok, true);
    assert.strictEqual(env.storeData.get('kv:campaigns')?.camp_a?.version, 3);

    // 2. Updates to separate campaigns do not drop either campaign
    const pA = mockWindow.__persistStaticCampaign({ id: 'camp_a', name: 'A4', version: 4 });
    const pB = mockWindow.__persistStaticCampaign({ id: 'camp_b', name: 'B1', version: 1 });
    await Promise.all([pA, pB]);
    assert.strictEqual(env.storeData.get('kv:campaigns')?.camp_a?.version, 4);
    assert.strictEqual(env.storeData.get('kv:campaigns')?.camp_b?.version, 1);

    // 3. Unrelated campaign save success does not clear another campaign's active error
    env.state.failWriteMode = (val) => (val?.camp_err ? 'abort' : null);
    const errP = mockWindow.__persistStaticCampaign({ id: 'camp_err', name: 'Err' });
    errP.catch(() => {});
    await assert.rejects(() => mockWindow.__flushStaticCampaign('camp_err'), /aborted/i);
    assert.ok(mockWindow.__getStaticPersistenceStatus().lastError);

    await mockWindow.__persistStaticCampaign({ id: 'camp_b', name: 'B2', version: 2 });
    await mockWindow.__flushStaticCampaign('camp_b');
    assert.ok(mockWindow.__getStaticPersistenceStatus().lastError, 'Error on camp_err must remain visible');
    assert.strictEqual(mockWindow.__getStaticPersistenceStatus().hasUnsavedChanges, true);
});

test('Flush: no pending writes, pending timer, active transaction, failed transaction, simultaneous flushes', async () => {
    const env = createRealisticMockIndexedDB({ writeDelayMs: 25 });
    const { mockWindow } = loadStaticShimContext(env);

    // 1. Flush with no pending writes
    const idleRes = await mockWindow.__flushStaticCampaign();
    assert.strictEqual(idleRes.ok, true);
    assert.strictEqual(idleRes.flushed, false);

    // 2. Flush with pending debounce timer + multiple simultaneous flush calls
    const p1 = mockWindow.__persistStaticCampaign({ id: 'camp_f', name: 'FlushTest', step: 1 });
    const [f1, f2, f3] = await Promise.all([
        mockWindow.__flushStaticCampaign(),
        mockWindow.__flushStaticCampaign(),
        mockWindow.__flushStaticCampaign()
    ]);
    assert.strictEqual(f1.ok, true);
    assert.strictEqual(f2.ok, true);
    assert.strictEqual(f3.ok, true);
    await p1;
    assert.strictEqual(env.storeData.get('kv:campaigns')?.camp_f?.step, 1);

    // 3. Flush while an active transaction is in flight and another update is queued
    const p2 = mockWindow.__persistStaticCampaign({ id: 'camp_f', name: 'FlushTest', step: 2 });
    const flushInFlight = mockWindow.__flushStaticCampaign();
    const p3 = mockWindow.__persistStaticCampaign({ id: 'camp_f', name: 'FlushTest', step: 3 });
    await Promise.all([p2, p3, flushInFlight]);
    await mockWindow.__flushStaticCampaign();
    assert.strictEqual(env.storeData.get('kv:campaigns')?.camp_f?.step, 3);

    // 4. Flush with a failed transaction rejects cleanly
    env.state.failWriteMode = 'abort';
    const pFail = mockWindow.__persistStaticCampaign({ id: 'camp_f', name: 'FlushFail', step: 4 });
    pFail.catch(() => {});
    await assert.rejects(() => mockWindow.__flushStaticCampaign(), /aborted/i);
});

test('Backup and recovery: valid backup, invalid backup, failed write preserves backup, export/import compatibility', async () => {
    const healthy = {
        camp_ok: { id: 'camp_ok', name: 'Healthy', maps: { m1: { id: 'm1' } }, customExtraField: 'preserve-me' }
    };
    const env = createRealisticMockIndexedDB({
        initialKv: {
            campaigns: healthy,
            campaigns_backup: healthy
        }
    });
    const { mockWindow } = loadStaticShimContext(env);

    // 1. Failed write (abort on campaigns) must NOT replace valid backup
    env.state.failWriteMode = 'abort';
    const failP = mockWindow.__persistStaticCampaign({ id: 'camp_ok', name: 'CorruptedAttempt' });
    failP.catch(() => {});
    await assert.rejects(() => mockWindow.__flushStaticCampaign(), /aborted/i);
    assert.deepEqual(env.storeData.get('kv:campaigns_backup'), healthy);

    // 2. Corrupted primary store recovers from healthy backup
    env.state.failWriteMode = null;
    env.storeData.set('kv:campaigns', 'CORRUPTED_STRING');
    const recRes = await mockWindow.__recoverStaticCampaignsBackup();
    assert.strictEqual(recRes.ok, true);
    assert.deepEqual(env.storeData.get('kv:campaigns'), healthy);

    // 3. Invalid backup rejects recovery and leaves primary intact
    env.storeData.set('kv:campaigns_backup', ['invalid', 'array']);
    await assert.rejects(() => mockWindow.__recoverStaticCampaignsBackup(), /No valid campaign backup/i);
    assert.deepEqual(env.storeData.get('kv:campaigns'), healthy);
});

test('Static web-api-bridge: gmImportCampaign validates structure and preserves unknown fields', async () => {
    const bridgeCode = fs.readFileSync(path.join(rootDir, 'electron', 'ui', 'web-api-bridge.js'), 'utf8');
    const saved = [];
    const mockDriver = {
        campaigns: {
            camp_1: { id: 'camp_1', name: 'Existing', maps: {} }
        },
        _saveCampaigns: async () => {
            saved.push(structuredClone(mockDriver.campaigns));
        },
        getDataPathLabel: () => 'Browser Storage (IndexedDB)'
    };
    const mockWindow = {
        __FORGEDVTT_STATIC_WEB__: true,
        __staticStorageDriver: mockDriver
    };
    vm.runInNewContext(bridgeCode, {
        window: mockWindow,
        document: {},
        sessionStorage: { getItem: () => '', setItem: () => {}, removeItem: () => {} },
        Blob,
        URL,
        FormData: class {},
        fetch: async () => ({ ok: true, json: async () => ({}) })
    });

    // Reject malformed array or non-campaign JSON
    const badRes = await mockWindow.electronAPI.gmImportCampaign({ content: JSON.stringify([1, 2, 3]) });
    assert.strictEqual(badRes.success, false);
    assert.strictEqual(saved.length, 0);

    // Valid import preserves unknown/unsupported fields
    const validExport = {
        format: 'forgedvtt-campaign-v1',
        campaign: {
            id: 'camp_ext',
            name: 'Exported Campaign',
            maps: { m1: { id: 'm1', name: 'Map 1' } },
            futurePluginData: { foo: 'bar', nested: [1, 2] }
        }
    };
    const okRes = await mockWindow.electronAPI.gmImportCampaign({ content: JSON.stringify(validExport) });
    assert.strictEqual(okRes.success, true);
    assert.deepEqual(JSON.parse(JSON.stringify(okRes.campaign.futurePluginData)), { foo: 'bar', nested: [1, 2] });
});
