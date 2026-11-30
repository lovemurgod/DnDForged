import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

function createMockIdb(initialAssets = [], initialTreeChildren = []) {
    const stores = {
        kv: new Map([['assetTree', { name: 'Root', path: '', type: 'folder', children: initialTreeChildren }]]),
        assets: new Map(initialAssets.map((rec) => [rec.id, rec]))
    };
    let getAllCalls = 0;

    function makeReq(executor) {
        const req = { result: undefined, error: null, onsuccess: null, onerror: null };
        queueMicrotask(() => {
            try {
                req.result = executor();
                req.onsuccess?.({ target: req });
            } catch (err) {
                req.error = err;
                req.onerror?.({ target: req });
            }
        });
        return req;
    }

    const db = {
        objectStoreNames: { contains: (name) => name === 'kv' || name === 'assets' },
        transaction(storeName) {
            const storeMap = stores[storeName] || stores.kv;
            const tx = {
                error: null,
                oncomplete: null,
                onerror: null,
                onabort: null,
                objectStore() {
                    return {
                        get: (k) => makeReq(() => storeMap.get(k)),
                        put: (v, k) =>
                            makeReq(() => {
                                const key = storeName === 'assets' ? v.id : k;
                                storeMap.set(key, v);
                                return key;
                            }),
                        delete: (k) =>
                            makeReq(() => {
                                storeMap.delete(k);
                            }),
                        getAll: () => {
                            if (storeName === 'assets') getAllCalls++;
                            return makeReq(() => Array.from(storeMap.values()));
                        }
                    };
                }
            };
            queueMicrotask(() => tx.oncomplete?.());
            return tx;
        }
    };

    return {
        getAllCalls: () => getAllCalls,
        stores,
        indexedDB: {
            open() {
                const req = { result: db, error: null, onupgradeneeded: null, onsuccess: null, onerror: null };
                queueMicrotask(() => req.onsuccess?.({ target: req }));
                return req;
            }
        }
    };
}

function loadStaticShim({ initialAssets = [], initialTreeChildren = [], maxCacheEntries = 2 } = {}) {
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', {
        url: 'https://forgedvtt.com/play/'
    });
    const mockIdb = createMockIdb(initialAssets, initialTreeChildren);
    let urlSeq = 0;
    const createdUrls = [];
    const revokedUrls = [];

    class MockURL extends URL {
        static createObjectURL(blob) {
            const u = `blob:https://forgedvtt.com/${++urlSeq}`;
            createdUrls.push({ url: u, blob });
            return u;
        }
        static revokeObjectURL(url) {
            revokedUrls.push(url);
        }
    }
    const mockUrl = MockURL;

    const sandbox = {
        document: dom.window.document,
        location: dom.window.location,
        localStorage: dom.window.localStorage,
        indexedDB: mockIdb.indexedDB,
        URL: mockUrl,
        Blob: dom.window.Blob,
        CustomEvent: dom.window.CustomEvent,
        Event: dom.window.Event,
        addEventListener: dom.window.addEventListener.bind(dom.window),
        removeEventListener: dom.window.removeEventListener.bind(dom.window),
        dispatchEvent: dom.window.dispatchEvent.bind(dom.window),
        Headers: globalThis.Headers,
        Response: globalThis.Response,
        Request: globalThis.Request,
        FormData: globalThis.FormData,
        fetch: async () => new Response('{}', { status: 200 }),
        console,
        setTimeout,
        clearTimeout,
        __FORGEDVTT_STATIC_WEB__: true,
        __FORGEDVTT_STATIC_BLOB_CACHE_MAX__: maxCacheEntries
    };
    sandbox.window = sandbox;
    sandbox.globalThis = sandbox;
    sandbox.self = sandbox;

    const code = fs.readFileSync(path.resolve('vtt/js/network/vtt-static-shim.js'), 'utf8');
    vm.runInNewContext(code, sandbox, { filename: 'vtt-static-shim.js' });
    return { sandbox, dom, mockIdb, createdUrls, revokedUrls };
}

test('PERF-02: Static Asset Blob URL Lifecycle & Lazy Prewarm', async (t) => {
    await t.test('prewarmAssetUrls does not eagerly call getAll() or createObjectURL()', async () => {
        const assets = [
            { id: 'asset_1', urlPath: '/assets/a.png', blob: { size: 10 } },
            { id: 'asset_2', urlPath: '/assets/b.png', blob: { size: 10 } },
            { id: 'asset_3', urlPath: '/assets/c.png', blob: { size: 10 } }
        ];
        const { dom, sandbox, mockIdb, createdUrls } = loadStaticShim({
            initialAssets: assets,
            maxCacheEntries: 10
        });
        await new Promise((r) => setTimeout(r, 30));

        assert.equal(mockIdb.getAllCalls(), 0, 'prewarmAssetUrls must not call assets.getAll() eagerly');
        assert.equal(createdUrls.length, 0, 'No blob URLs should be created eagerly on startup');

        // Resolve only asset_1 lazily on demand
        sandbox.__resolveStaticAssetUrl('forgedvtt-asset://asset_1');
        await new Promise((r) => setTimeout(r, 30));
        const resolved = sandbox.__resolveStaticAssetUrl('forgedvtt-asset://asset_1');
        assert.ok(resolved.startsWith('blob:'), 'Requested asset should resolve lazily to a blob URL');
        assert.equal(createdUrls.length, 1, 'Only the requested asset should have a blob URL created');

        sandbox.__clearStaticBlobCache();
        assert.ok(dom);
    });

    await t.test('Bounded blobUrlCache evicts LRU entries, protects active DOM assets, and revokes URLs', async () => {
        const assets = [
            { id: 'a1', urlPath: '/assets/a1.png', blob: { size: 10 } },
            { id: 'a2', urlPath: '/assets/a2.png', blob: { size: 10 } },
            { id: 'a3', urlPath: '/assets/a3.png', blob: { size: 10 } }
        ];
        const { dom, sandbox, createdUrls, revokedUrls } = loadStaticShim({
            initialAssets: assets,
            maxCacheEntries: 2
        });
        await new Promise((r) => setTimeout(r, 20));

        sandbox.__resolveStaticAssetUrl('forgedvtt-asset://a1');
        sandbox.__resolveStaticAssetUrl('forgedvtt-asset://a2');
        await new Promise((r) => setTimeout(r, 30));

        const url1 = sandbox.__resolveStaticAssetUrl('forgedvtt-asset://a1');
        const url2 = sandbox.__resolveStaticAssetUrl('forgedvtt-asset://a2');
        assert.equal(createdUrls.length, 2);

        // Pin url1 in an active DOM <img> element so LRU eviction skips it and evicts a2 instead
        const img = dom.window.document.createElement('img');
        img.setAttribute('src', url1);
        dom.window.document.body.appendChild(img);

        sandbox.__resolveStaticAssetUrl('forgedvtt-asset://a3');
        await new Promise((r) => setTimeout(r, 30));

        const stats = sandbox.__getStaticBlobCacheStats();
        assert.equal(stats.size, 2, 'Cache size must remain bounded at maxEntries=2');
        assert.equal(stats.evictions, 1, 'One entry should have been evicted');
        assert.ok(revokedUrls.includes(url2), 'Inactive url2 must be revoked on eviction');
        assert.equal(revokedUrls.includes(url1), false, 'Active DOM url1 must not be prematurely revoked');
        assert.equal(sandbox.__resolveStaticAssetUrl('forgedvtt-asset://a1'), url1);

        // Idempotent clear
        sandbox.__clearStaticBlobCache();
        sandbox.__clearStaticBlobCache();
        assert.equal(sandbox.__getStaticBlobCacheStats().size, 0);
        assert.ok(revokedUrls.includes(url1), 'Clear must revoke remaining URLs');
        assert.equal(revokedUrls.filter((u) => u === url1).length, 1, 'Clear must be idempotent');
    });

    await t.test('Deleting an asset revokes its blob URL and clears alias keys', async () => {
        const assets = [{ id: 'del_1', urlPath: '/assets/del.png', blob: { size: 10 } }];
        const treeChildren = [
            { id: 'del_1', name: 'del.png', path: 'del.png', type: 'file', url: 'forgedvtt-asset://del_1' }
        ];
        const { sandbox, revokedUrls } = loadStaticShim({
            initialAssets: assets,
            initialTreeChildren: treeChildren,
            maxCacheEntries: 10
        });
        await new Promise((r) => setTimeout(r, 20));

        sandbox.__resolveStaticAssetUrl('forgedvtt-asset://del_1');
        await new Promise((r) => setTimeout(r, 30));
        const objUrl = sandbox.__resolveStaticAssetUrl('/assets/del.png');
        assert.ok(objUrl.startsWith('blob:'));

        // Delete via static fetch shim
        await sandbox.fetch('/api/assets/delete', {
            method: 'POST',
            body: JSON.stringify({ items: [{ id: 'del_1', path: 'del.png' }] })
        });
        assert.ok(revokedUrls.includes(objUrl), 'Deleted asset blob URL must be revoked');
    });
});

test('PERF-05: Timer Lifecycle Management (SheetWindowManager & MobileAdapter)', async (t) => {
    await t.test(
        'SheetWindowManager runs sweep timer only when sheets are active and cleans up idempotently',
        async () => {
            const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/' });
            globalThis.window = dom.window;
            globalThis.document = dom.window.document;
            Object.defineProperty(dom.window.document, 'hidden', { value: false, configurable: true, writable: true });

            const { SheetWindowManager } = await import('../vtt/js/vtt-sheet-popout.js');
            const mgr = new SheetWindowManager.constructor();

            assert.equal(mgr.staleSheetTimer, null, 'Idle SheetWindowManager must not start staleSheetTimer');

            // Simulate remote sheet opening
            mgr.handleBroadcastMessage({ action: 'SHEET_OPENED', sheetKey: 'forgedvtt_pc_hero' });
            assert.ok(mgr.staleSheetTimer, 'Sweep timer must start when a sheet becomes active');

            // Repeated initChannel must not leak or duplicate timers
            const firstTimer = mgr.staleSheetTimer;
            mgr.initChannel();
            assert.equal(mgr.staleSheetTimer, firstTimer);

            // Closing the only active sheet stops the sweep timer
            mgr.handleBroadcastMessage({ action: 'SHEET_CLOSED', sheetKey: 'forgedvtt_pc_hero' });
            assert.equal(mgr.staleSheetTimer, null, 'Sweep timer must stop when no sheets remain active');

            // Idempotent destroy
            mgr.handleBroadcastMessage({ action: 'SHEET_OPENED', sheetKey: 'forgedvtt_pc_hero2' });
            assert.ok(mgr.staleSheetTimer);
            mgr.destroy();
            mgr.destroy();
            assert.equal(mgr.staleSheetTimer, null);
        }
    );

    await t.test('initVttMobileAdapter cleans up timers/observers idempotently and on re-init', async () => {
        const dom = new JSDOM(
            `<!DOCTYPE html><html><body>
            <div id="init-list"></div>
            <span id="init-round-num">1</span>
            <span id="mobile-init-badge"></span>
            <div id="vtt-mobile-combat-pill"></div>
        </body></html>`,
            { url: 'http://localhost/' }
        );
        globalThis.window = dom.window;
        globalThis.document = dom.window.document;
        globalThis.localStorage = dom.window.localStorage;
        globalThis.MutationObserver = dom.window.MutationObserver;
        Object.defineProperty(dom.window.document, 'hidden', { value: false, configurable: true, writable: true });

        const { initVttMobileAdapter } = await import('../vtt/js/vtt-mobile-adapter.js');
        const adapter1 = initVttMobileAdapter({ role: 'GM' });
        assert.equal(typeof adapter1.destroy, 'function');

        // Re-init should safely destroy adapter1 and not throw
        const adapter2 = initVttMobileAdapter({ role: 'GM' });
        assert.doesNotThrow(() => {
            adapter1.destroy();
            adapter2.destroy();
            adapter2.destroy();
        });
    });
});

test('PERF-07: Bounded Chat DOM History', async () => {
    const dom = new JSDOM(
        `<!DOCTYPE html><html><body>
        <div id="chat-messages"></div>
        <input id="chat-input" />
        <button id="btn-chat-send"></button>
        <div id="vtt-initiative-carousel-container">
            <div id="init-list"></div>
            <span id="init-round-num">1</span>
        </div>
    </body></html>`,
        { url: 'http://localhost/' }
    );
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.localStorage = dom.window.localStorage;

    const { initVttChat } = await import('../vtt/js/vtt-chat.js');

    const history = Array.from({ length: 550 }, (_, i) => ({
        id: `m_${i}`,
        username: 'Player',
        text: `Message ${i}`,
        timestamp: Date.now() + i
    }));

    const mockSocket = { on() {}, emit() {} };
    const chatApi = initVttChat({ role: 'GM', username: 'GM', socket: mockSocket, campaignState: {} }, history);
    const chatMessages = dom.window.document.getElementById('chat-messages');

    assert.equal(chatMessages.children.length, 500, 'Initial chat history DOM must be capped at 500 nodes');
    assert.ok(chatMessages.firstElementChild.textContent.includes('Message 50'), 'Oldest 50 messages should be pruned');
    assert.ok(chatMessages.lastElementChild.textContent.includes('Message 549'), 'Newest message must be retained');

    // Appending additional messages must prune oldest and keep cap at 500
    chatApi.appendSystemMessage('New live message 550');
    assert.equal(chatMessages.children.length, 500);
    assert.ok(chatMessages.lastElementChild.textContent.includes('New live message 550'));
    assert.ok(!chatMessages.firstElementChild.textContent.includes('Message 50'));
});
