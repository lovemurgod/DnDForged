/**
 * vtt-static-shim.js
 * Lightweight fetch & IndexedDB bridge for Static Web Hosting (forgedvtt.com/play).
 * Only activates when window.__FORGEDVTT_STATIC_WEB__ is true (no Express backend).
 * Translates /api/compendium/*, /api/campaigns*, /api/assets*, /api/sources/disabled,
 * /api/tables/*, /api/decks/*, /api/handouts/*, and /api/gm-auth-required
 * to static JSON files under data/ and browser IndexedDB/localStorage.
 */
(function (global) {
    'use strict';

    if (typeof window === 'undefined' || typeof window.fetch !== 'function') {
        return;
    }

    const originalFetch = window.fetch.bind(window);
    const STATIC_DB_NAME = 'forgedvtt_static_db';
    const STATIC_DB_VERSION = 2;
    const STATIC_STORE = 'kv';
    const ASSET_STORE = 'assets';
    const ASSET_URL_PREFIX = 'forgedvtt-asset://';
    const TRANSPARENT_PLACEHOLDER_SVG =
        'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>';

    const SRD_ALIAS_MAP = {
        'SRD 5.1': ['SRD 5.1', 'PHB', 'MM', 'DMG'],
        'SRD 5.2': ['SRD 5.2', 'XPHB', 'XMM', 'XDMG']
    };

    const DEFAULT_BLOB_CACHE_MAX_ENTRIES = 150;
    const blobEntries = new Map(); // canonicalId -> { objUrl, keys: Set<string> }
    const keyToCanonical = new Map(); // lookupKey -> canonicalId
    const blobUrlRefCount = new Map(); // objUrl -> number
    let blobCacheHits = 0;
    let blobCacheMisses = 0;
    let blobCacheEvictions = 0;
    let blobCacheRevocations = 0;

    function getBlobCacheMaxEntries() {
        const override = Number(global.__FORGEDVTT_STATIC_BLOB_CACHE_MAX__);
        return Number.isFinite(override) && override > 0 ? Math.floor(override) : DEFAULT_BLOB_CACHE_MAX_ENTRIES;
    }

    function safeRevokeBlobUrl(objUrl) {
        if (typeof objUrl === 'string' && objUrl.startsWith('blob:') && typeof URL?.revokeObjectURL === 'function') {
            try {
                URL.revokeObjectURL(objUrl);
                blobCacheRevocations++;
            } catch (_) {}
        }
    }

    function releaseBlobUrlRef(objUrl) {
        if (!objUrl) return;
        const count = blobUrlRefCount.get(objUrl) || 0;
        if (count <= 1) {
            blobUrlRefCount.delete(objUrl);
            safeRevokeBlobUrl(objUrl);
        } else {
            blobUrlRefCount.set(objUrl, count - 1);
        }
    }

    function isBlobUrlActiveInDom(objUrl) {
        if (!objUrl || typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return false;
        try {
            const nodes = document.querySelectorAll('img[src^="blob:"], video[src^="blob:"]');
            for (const el of nodes) {
                if (el && (el.getAttribute('src') === objUrl || el.src === objUrl)) {
                    return true;
                }
            }
        } catch (_) {}
        return false;
    }

    function deleteBlobCacheCanonical(canonicalId, { forceRevoke = false } = {}) {
        if (!canonicalId || !blobEntries.has(canonicalId)) return false;
        const entry = blobEntries.get(canonicalId);
        blobEntries.delete(canonicalId);
        for (const k of entry.keys) {
            if (keyToCanonical.get(k) === canonicalId) {
                keyToCanonical.delete(k);
            }
        }
        if (forceRevoke || !isBlobUrlActiveInDom(entry.objUrl)) {
            releaseBlobUrlRef(entry.objUrl);
        } else {
            // Decrement refcount without revoking while still displayed by an active DOM element
            const count = blobUrlRefCount.get(entry.objUrl) || 0;
            if (count <= 1) blobUrlRefCount.delete(entry.objUrl);
            else blobUrlRefCount.set(entry.objUrl, count - 1);
        }
        return true;
    }

    function evictLruBlobEntryIfNeeded(incomingCanonicalId) {
        const maxEntries = getBlobCacheMaxEntries();
        if (blobEntries.has(incomingCanonicalId)) return;
        while (blobEntries.size >= maxEntries) {
            let candidateKey = null;
            // Prefer evicting an entry whose blob URL is not currently rendered in the DOM
            for (const [cid, entry] of blobEntries.entries()) {
                if (!isBlobUrlActiveInDom(entry.objUrl)) {
                    candidateKey = cid;
                    break;
                }
            }
            if (candidateKey === null) {
                candidateKey = blobEntries.keys().next().value;
            }
            if (candidateKey === undefined || candidateKey === null) break;
            deleteBlobCacheCanonical(candidateKey);
            blobCacheEvictions++;
        }
    }

    function blobCacheGet(key) {
        if (!key) {
            blobCacheMisses++;
            return null;
        }
        const canonicalId = keyToCanonical.get(key) || (blobEntries.has(key) ? key : null);
        if (!canonicalId || !blobEntries.has(canonicalId)) {
            blobCacheMisses++;
            return null;
        }
        const entry = blobEntries.get(canonicalId);
        // Refresh LRU order
        blobEntries.delete(canonicalId);
        blobEntries.set(canonicalId, entry);
        blobCacheHits++;
        return entry.objUrl;
    }

    function blobCacheHas(key) {
        if (!key) return false;
        const canonicalId = keyToCanonical.get(key) || (blobEntries.has(key) ? key : null);
        return Boolean(canonicalId && blobEntries.has(canonicalId));
    }

    function blobCacheSet(canonicalId, keys, objUrl) {
        if (!canonicalId || !objUrl) return;
        const existing = blobEntries.get(canonicalId);
        if (existing) {
            if (existing.objUrl === objUrl) {
                for (const k of keys) {
                    if (k) {
                        existing.keys.add(k);
                        keyToCanonical.set(k, canonicalId);
                    }
                }
                blobEntries.delete(canonicalId);
                blobEntries.set(canonicalId, existing);
                return;
            }
            // Replaced asset URL: release old entry before inserting new one
            deleteBlobCacheCanonical(canonicalId, { forceRevoke: true });
        }

        evictLruBlobEntryIfNeeded(canonicalId);
        const keySet = new Set([canonicalId]);
        for (const k of keys) {
            if (k) keySet.add(k);
        }
        for (const k of keySet) {
            keyToCanonical.set(k, canonicalId);
        }
        blobEntries.set(canonicalId, { objUrl, keys: keySet });
        blobUrlRefCount.set(objUrl, (blobUrlRefCount.get(objUrl) || 0) + 1);
    }

    function clearBlobUrlCache() {
        for (const cid of Array.from(blobEntries.keys())) {
            deleteBlobCacheCanonical(cid, { forceRevoke: true });
        }
        blobEntries.clear();
        keyToCanonical.clear();
        blobUrlRefCount.clear();
    }

    global.__getStaticBlobCacheStats = () => ({
        size: blobEntries.size,
        maxEntries: getBlobCacheMaxEntries(),
        hits: blobCacheHits,
        misses: blobCacheMisses,
        evictions: blobCacheEvictions,
        revocations: blobCacheRevocations
    });
    global.__clearStaticBlobCache = clearBlobUrlCache;

    const pendingAssetLoads = new Set();
    let staticSyncChannel = null;
    try {
        if (typeof BroadcastChannel !== 'undefined') {
            staticSyncChannel = new BroadcastChannel('forgedvtt_static_sync');
            staticSyncChannel.onmessage = async (event) => {
                const msg = event?.data;
                if (!msg || msg.senderId === 'play') return;
                if (msg.type === 'campaigns-updated' && isStaticWebActive()) {
                    const campId = global.VTT?.campaignId;
                    if (!campId) return;
                    try {
                        const stored = await idbGet('campaigns');
                        if (stored?.[campId] && global.VTT?.campaignState) {
                            const localTs = Number(global.VTT.campaignState.updatedAt || 0);
                            const incomingTs = Number(stored[campId].updatedAt || 0);
                            if (incomingTs > localTs) {
                                global.VTT.campaignState = stored[campId];
                                global.VTT.canvasEngine?.syncCampaignState?.(stored[campId]);
                            }
                        }
                    } catch (err) {
                        console.warn('[Static Persistence] Failed to sync campaign update from BroadcastChannel:', err);
                    }
                } else if (msg.type === 'chat-updated' && isStaticWebActive()) {
                    const campId = global.VTT?.campaignId;
                    if (!campId || (msg.campaignId && msg.campaignId !== campId)) return;
                    try {
                        const stored = await idbGet('chatLogs');
                        if (stored && Array.isArray(stored[campId])) {
                            const nextLog = stored[campId].slice(-500);
                            if (global.VTT) global.VTT.chatHistory = nextLog;
                            global.VTT?.chatEngine?.syncChatHistory?.(nextLog);
                        }
                    } catch (err) {
                        console.warn('[Static Persistence] Failed to sync chat update from BroadcastChannel:', err);
                    }
                } else if (msg.type === 'sources-updated' && isStaticWebActive()) {
                    const campId = global.VTT?.campaignId;
                    if (typeof global.loadBestiaryData === 'function') global.loadBestiaryData(campId);
                    if (global.VTTSpellManager?.invalidateSpellCache) {
                        global.VTTSpellManager.invalidateSpellCache();
                        global.VTTSpellManager.loadSpells?.(campId);
                    }
                }
            };
        }
    } catch (_) {
        /* ignore BroadcastChannel unsupported */
    }

    function isStaticWebActive() {
        return Boolean(global.__FORGEDVTT_STATIC_WEB__);
    }

    let _staticIdbPromise = null;
    function openStaticIdb() {
        if (typeof indexedDB === 'undefined') {
            return Promise.reject(new Error('IndexedDB is unavailable in this environment'));
        }
        if (_staticIdbPromise) return _staticIdbPromise;
        _staticIdbPromise = new Promise((resolve, reject) => {
            try {
                const req = indexedDB.open(STATIC_DB_NAME, STATIC_DB_VERSION);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(STATIC_STORE)) {
                        db.createObjectStore(STATIC_STORE);
                    }
                    if (!db.objectStoreNames.contains(ASSET_STORE)) {
                        db.createObjectStore(ASSET_STORE, { keyPath: 'id' });
                    }
                };
                req.onsuccess = () => {
                    const db = req.result;
                    db.onclose = () => {
                        _staticIdbPromise = null;
                    };
                    db.onversionchange = () => {
                        db.close();
                        _staticIdbPromise = null;
                    };
                    resolve(db);
                };
                req.onerror = () => {
                    _staticIdbPromise = null;
                    const err = req.error;
                    reject(err instanceof Error ? err : new Error(String(err || 'Failed to open IndexedDB')));
                };
                req.onblocked = () => {
                    _staticIdbPromise = null;
                    reject(new Error('IndexedDB open blocked by another connection'));
                };
            } catch (err) {
                _staticIdbPromise = null;
                reject(err instanceof Error ? err : new Error(String(err || 'Failed to open IndexedDB')));
            }
        });
        return _staticIdbPromise;
    }

    async function idbGet(key, storeName = STATIC_STORE) {
        const db = await openStaticIdb();
        if (!db || !db.objectStoreNames.contains(storeName)) {
            throw new Error(`IndexedDB store "${storeName}" is unavailable`);
        }
        return await new Promise((resolve, reject) => {
            try {
                const tx = db.transaction(storeName, 'readonly');
                const req = tx.objectStore(storeName).get(key);
                let settled = false;
                const fail = (err) => {
                    if (settled) return;
                    settled = true;
                    reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB read failed')));
                };
                req.onsuccess = () => {
                    if (settled) return;
                    settled = true;
                    resolve(req.result ?? null);
                };
                req.onerror = () => fail(req.error || tx.error || new Error('IndexedDB read request failed'));
                tx.onerror = () => fail(tx.error || req.error || new Error('IndexedDB read transaction failed'));
                tx.onabort = () => fail(tx.error || new Error('IndexedDB read transaction aborted'));
            } catch (err) {
                if (err?.name === 'InvalidStateError') {
                    _staticIdbPromise = null;
                }
                reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB read failed')));
            }
        });
    }

    async function idbSet(key, val, storeName = STATIC_STORE) {
        const db = await openStaticIdb();
        if (!db || !db.objectStoreNames.contains(storeName)) {
            throw new Error(`IndexedDB store "${storeName}" is unavailable`);
        }
        return await new Promise((resolve, reject) => {
            try {
                const tx = db.transaction(storeName, 'readwrite');
                const store = tx.objectStore(storeName);
                const req = storeName === ASSET_STORE ? store.put(val) : store.put(val, key);
                let settled = false;
                const fail = (err) => {
                    if (settled) return;
                    settled = true;
                    reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB write failed')));
                };
                req.onerror = () => fail(req.error || tx.error || new Error('IndexedDB put request failed'));
                tx.oncomplete = () => {
                    if (settled) return;
                    settled = true;
                    resolve();
                };
                tx.onerror = () => fail(tx.error || req.error || new Error('IndexedDB transaction failed'));
                tx.onabort = () => fail(tx.error || new Error('IndexedDB transaction aborted'));
            } catch (err) {
                if (err?.name === 'InvalidStateError') {
                    _staticIdbPromise = null;
                }
                reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB write failed')));
            }
        });
    }

    async function idbDelete(key, storeName = ASSET_STORE) {
        try {
            const db = await openStaticIdb();
            if (!db || !db.objectStoreNames.contains(storeName)) return;
            await new Promise((resolve) => {
                const tx = db.transaction(storeName, 'readwrite');
                tx.objectStore(storeName).delete(key);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            });
        } catch (_) {
            /* ignore IDB delete errors */
        }
    }

    let cachedDirHandle = null;
    let dirHandleChecked = false;
    let assetsReadyTimer = null;

    function notifyAssetsReady(url = '') {
        if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
        if (assetsReadyTimer) clearTimeout(assetsReadyTimer);
        assetsReadyTimer = setTimeout(() => {
            assetsReadyTimer = null;
            try {
                window.dispatchEvent(new CustomEvent('forgedvtt:assets-ready', { detail: { url } }));
            } catch (_) {}
        }, 60);
    }

    async function getReadableDirHandle() {
        if (dirHandleChecked && cachedDirHandle) return cachedDirHandle;
        dirHandleChecked = true;
        try {
            const handle = await idbGet('fs_dir_handle', STATIC_STORE);
            if (!handle || typeof handle.getDirectoryHandle !== 'function') return null;
            if (typeof handle.queryPermission === 'function') {
                const perm = await handle.queryPermission({ mode: 'read' });
                if (perm !== 'granted') return null;
            }
            cachedDirHandle = handle;
            return cachedDirHandle;
        } catch (_) {
            return null;
        }
    }

    function getDirHandleCandidatePaths(url) {
        if (typeof url !== 'string') return [];
        let clean = url.split('?')[0].trim();
        try {
            clean = decodeURIComponent(clean);
        } catch (_) {}
        if (!clean) return [];

        const candidates = [];
        const add = (parts) => {
            const filtered = parts.filter(Boolean);
            if (filtered.length) candidates.push(filtered);
        };

        if (clean.startsWith(ASSET_URL_PREFIX)) {
            const id = clean.slice(ASSET_URL_PREFIX.length).trim();
            if (id) add(['assets', id]);
            return candidates;
        }

        const noLead = clean.replace(/^\/+/, '');
        if (noLead.startsWith('play/img/bestiary/tokens/') || noLead.startsWith('play/img/adventure/')) {
            add(['assets', ...noLead.slice('play/'.length).split('/')]);
            return candidates;
        }
        if (noLead.startsWith('img/bestiary/tokens/') || noLead.startsWith('img/adventure/')) {
            add(['assets', ...noLead.split('/')]);
            return candidates;
        }

        const campUploadMatch = noLead.match(/^assets\/campaigns\/([^/]+)\/uploads\/(.+)$/);
        if (campUploadMatch) {
            const [, campId, rel] = campUploadMatch;
            add(['campaigns', campId, 'uploads', ...rel.split('/')]);
            add(['assets', 'campaigns', campId, 'uploads', ...rel.split('/')]);
            return candidates;
        }

        if (noLead.startsWith('vtt-uploads/')) {
            const rel = noLead.slice('vtt-uploads/'.length);
            const parts = rel.split('/').filter(Boolean);
            add(['uploads', ...parts]);
            if (parts.length >= 2) {
                add(['campaigns', parts[0], 'uploads', ...parts.slice(1)]);
            }
            return candidates;
        }

        if (noLead.startsWith('assets/')) {
            add(noLead.split('/'));
            return candidates;
        }

        return candidates;
    }

    async function readFileFromDirHandle(url) {
        const root = await getReadableDirHandle();
        if (!root) return null;
        const candidates = getDirHandleCandidatePaths(url);
        for (const parts of candidates) {
            try {
                let dir = root;
                for (let i = 0; i < parts.length - 1; i++) {
                    dir = await dir.getDirectoryHandle(parts[i], { create: false });
                }
                const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: false });
                const file = await fileHandle.getFile();
                if (file) {
                    return {
                        blob: file,
                        mimeType: file.type || 'application/octet-stream',
                        urlPath: url.split('?')[0].trim()
                    };
                }
            } catch (_) {
                /* try next candidate */
            }
        }
        return null;
    }

    global.__getDirHandleCandidatePaths = getDirHandleCandidatePaths;

    async function prewarmAssetUrls() {
        if (!isStaticWebActive()) return;
        try {
            // Prepare local directory handle if available; defer blob materialization until requested on demand.
            await getReadableDirHandle();
            notifyAssetsReady('');
        } catch (_) {
            /* ignore prewarm error */
        }
    }
    if (isStaticWebActive()) {
        prewarmAssetUrls();
    }

    function getAssetIdFromUrl(url) {
        if (typeof url !== 'string') return null;
        let clean = url.split('?')[0].trim();
        try {
            clean = decodeURIComponent(clean);
        } catch (_) {
            /* keep raw string if malformed URI */
        }
        if (clean.startsWith(ASSET_URL_PREFIX)) {
            return clean.slice(ASSET_URL_PREFIX.length).trim();
        }
        if (clean.startsWith('/assets/') || clean.startsWith('/vtt-uploads/')) {
            return `local:${clean}`;
        }
        if (clean.startsWith('assets/') || clean.startsWith('vtt-uploads/')) {
            return `local:/${clean}`;
        }
        return null;
    }

    function isLocalImgAssetPath(cleanUrl) {
        return (
            cleanUrl.startsWith('img/bestiary/tokens/') ||
            cleanUrl.startsWith('/img/bestiary/tokens/') ||
            cleanUrl.startsWith('/play/img/bestiary/tokens/') ||
            cleanUrl.startsWith('img/adventure/') ||
            cleanUrl.startsWith('/img/adventure/') ||
            cleanUrl.startsWith('/play/img/adventure/')
        );
    }

    function cacheResolvedBlob(cacheKeys, rec) {
        if (!rec?.blob || typeof URL?.createObjectURL !== 'function') return null;
        const canonicalId = rec.id || cacheKeys.find(Boolean) || rec.urlPath;
        if (!canonicalId) return null;
        const existingUrl = blobCacheGet(canonicalId);
        const objUrl = existingUrl || URL.createObjectURL(rec.blob);
        const allKeys = [...cacheKeys];
        if (rec.urlPath) {
            allKeys.push(rec.urlPath);
            if (rec.urlPath.startsWith('/')) allKeys.push(rec.urlPath.slice(1));
        }
        blobCacheSet(canonicalId, allKeys, objUrl);
        return objUrl;
    }

    global.__resolveStaticAssetUrl = function (url) {
        if (!global.__FORGEDVTT_STATIC_WEB__ || typeof url !== 'string') return null;
        const cleanUrl = url.split('?')[0].trim();
        const cachedClean = blobCacheGet(cleanUrl);
        if (cachedClean) {
            return cachedClean;
        }

        const assetId = getAssetIdFromUrl(url);
        const isImgOverride = !assetId && isLocalImgAssetPath(cleanUrl);
        const idbKey = assetId || (isImgOverride ? cleanUrl.replace(/^\/+/, '').replace(/^play\//, '') : null);
        if (idbKey) {
            const cachedAsset = blobCacheGet(idbKey);
            if (cachedAsset) {
                return cachedAsset;
            }
        }

        if (!idbKey) return null;

        const loadKey = assetId || `img:${cleanUrl}`;
        if (!pendingAssetLoads.has(loadKey)) {
            pendingAssetLoads.add(loadKey);
            (async () => {
                try {
                    let rec = await readFileFromDirHandle(url);
                    if (!rec && idbKey) {
                        rec = await idbGet(idbKey, ASSET_STORE);
                    }
                    if (rec?.blob) {
                        cacheResolvedBlob(
                            [idbKey, cleanUrl, cleanUrl.startsWith('/') ? cleanUrl.slice(1) : `/${cleanUrl}`],
                            rec
                        );
                        global.VTT?.canvasEngine?.refreshAssetUrl?.(url);
                        notifyAssetsReady(url);
                    }
                } catch (_) {
                    // Ignore background IndexedDB/storage unavailability during opportunistic resolution
                } finally {
                    pendingAssetLoads.delete(loadKey);
                }
            })();
        }
        return isImgOverride ? null : TRANSPARENT_PLACEHOLDER_SVG;
    };

    function createDefaultAssetTree() {
        return { name: 'Root', path: '', type: 'folder', children: [] };
    }

    async function loadAssetTree() {
        const tree = await idbGet('assetTree');
        return tree && typeof tree === 'object' && Array.isArray(tree.children) ? tree : createDefaultAssetTree();
    }

    function findOrCreateFolderNode(root, folderPath, create = false) {
        if (!folderPath) return root;
        const parts = String(folderPath)
            .split('/')
            .map((p) => p.trim())
            .filter(Boolean);
        let cur = root;
        let built = '';
        for (const part of parts) {
            built = built ? `${built}/${part}` : part;
            if (!Array.isArray(cur.children)) cur.children = [];
            let next = cur.children.find((c) => c && c.type === 'folder' && c.name === part);
            if (!next) {
                if (!create) return null;
                next = { name: part, path: built, type: 'folder', children: [] };
                cur.children.push(next);
            }
            cur = next;
        }
        return cur;
    }

    function sanitizeFilename(rawName) {
        return String(rawName || 'upload.png').replace(/[\/\\?%*:|"<>]/g, '_');
    }

    global.__staticAssetStore = {
        async saveFile(file, folderPath = '', relativePath = '') {
            const safeName = sanitizeFilename(
                relativePath ? relativePath.split('/').pop() : file?.name || 'upload.png'
            );
            const relDir =
                relativePath && relativePath.includes('/') ? relativePath.split('/').slice(0, -1).join('/') : '';
            const effectiveFolder = [folderPath, relDir].filter(Boolean).join('/');
            const assetId = `asset_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const assetUrl = `${ASSET_URL_PREFIX}${assetId}`;
            const itemPath = effectiveFolder ? `${effectiveFolder}/${safeName}` : safeName;
            const mimeType = file?.type || 'application/octet-stream';

            await idbSet(
                assetId,
                {
                    id: assetId,
                    name: safeName,
                    path: itemPath,
                    folderPath: effectiveFolder,
                    mimeType,
                    blob: file,
                    createdAt: Date.now()
                },
                ASSET_STORE
            );
            if (typeof URL?.createObjectURL === 'function') {
                blobCacheSet(assetId, [assetUrl, `/assets/${itemPath}`], URL.createObjectURL(file));
            }

            const tree = await loadAssetTree();
            const targetFolder = findOrCreateFolderNode(tree, effectiveFolder, true);
            const entry = {
                id: assetId,
                name: safeName,
                path: itemPath,
                type: 'file',
                url: assetUrl
            };
            targetFolder.children = targetFolder.children.filter((c) => c && c.path !== itemPath);
            targetFolder.children.push(entry);
            await idbSet('assetTree', tree);
            _lastAssetError = null;
            _lastPersistError = computeLastPersistError();
            return entry;
        },

        async getBlob(urlOrId) {
            const fromDir = await readFileFromDirHandle(urlOrId);
            if (fromDir?.blob) return fromDir;
            const clean = String(urlOrId || '')
                .split('?')[0]
                .trim();
            const noLead = clean.replace(/^\/+/, '').replace(/^play\//, '');
            const assetId = getAssetIdFromUrl(urlOrId);
            if (assetId) {
                const byId = await idbGet(assetId, ASSET_STORE);
                if (byId) return byId;
            }
            if (noLead) {
                const byPath = await idbGet(noLead, ASSET_STORE);
                if (byPath) return byPath;
            }
            return null;
        },

        async listAllBlobs() {
            try {
                const db = await openStaticIdb();
                if (!db || !db.objectStoreNames.contains(ASSET_STORE)) return [];
                return await new Promise((resolve) => {
                    const tx = db.transaction(ASSET_STORE, 'readonly');
                    const req = tx.objectStore(ASSET_STORE).getAll();
                    req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
                    req.onerror = () => resolve([]);
                });
            } catch (_) {
                return [];
            }
        },

        async putBlobRecord(record) {
            if (!record || !record.id || !record.blob) return false;
            try {
                await idbSet(record.id, record, ASSET_STORE);
                _lastAssetError = null;
                _lastPersistError = computeLastPersistError();
                if (!blobCacheHas(record.id) && typeof URL?.createObjectURL === 'function') {
                    const keys = record.urlPath
                        ? [
                              record.urlPath,
                              record.urlPath.startsWith('/') ? record.urlPath.slice(1) : `/${record.urlPath}`
                          ]
                        : [];
                    blobCacheSet(record.id, keys, URL.createObjectURL(record.blob));
                }
                return true;
            } catch (err) {
                console.error('[Static Persistence] Failed to store asset blob in IndexedDB:', err);
                notifyPersistenceFailure(err, 'asset');
                return false;
            }
        }
    };

    const CAMPAIGNS_BACKUP_KEY = 'campaigns_backup';
    const _pendingCampaigns = new Map();
    const _lastPersistedSeq = new Map();
    const _campaignErrors = new Map();
    const _dirtyCampaigns = new Set();
    let _campaignSeq = 0;
    let _campaignWriteChain = Promise.resolve();
    let _activeWriteCount = 0;
    let _activeCampaignId = null;
    let _lastAssetError = null;
    let _lastPersistError = null;
    let _lastSavedAt = null;
    let _lastPersistToastAt = 0;

    function isValidCampaignRecord(camp) {
        if (!camp || typeof camp !== 'object' || Array.isArray(camp)) return false;
        if (typeof camp.id !== 'string' || !camp.id.trim()) return false;
        if (camp.maps !== undefined && (!camp.maps || typeof camp.maps !== 'object' || Array.isArray(camp.maps))) {
            return false;
        }
        return true;
    }

    function isValidCampaignCollection(coll) {
        if (!coll || typeof coll !== 'object' || Array.isArray(coll)) return false;
        for (const [key, val] of Object.entries(coll)) {
            if (!key || !isValidCampaignRecord(val)) return false;
        }
        return true;
    }

    function cloneCampaignSnapshot(camp) {
        if (typeof global.structuredClone === 'function') {
            try {
                return global.structuredClone(camp);
            } catch (_) {
                /* fall back to JSON clone for objects with non-cloneable properties */
            }
        }
        return JSON.parse(JSON.stringify(camp));
    }

    function formatPersistenceErrorMessage(err, kind = 'campaign') {
        const name = err?.name || '';
        const raw = err?.message || String(err || 'Unknown storage error');
        if (name === 'QuotaExceededError' || /quota/i.test(raw)) {
            return `Browser storage quota exceeded; ${kind} changes could not be saved.`;
        }
        return `Failed to save ${kind} to browser storage: ${raw}`;
    }

    function emitPersistenceStatus(detail) {
        if (typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function') {
            global.dispatchEvent(new global.CustomEvent('forgedvtt:persistence-status', { detail }));
        }
    }

    function computeLastPersistError() {
        if (_activeCampaignId && _campaignErrors.has(_activeCampaignId)) {
            return _campaignErrors.get(_activeCampaignId);
        }
        if (_campaignErrors.size > 0) {
            return _campaignErrors.values().next().value;
        }
        return _lastAssetError || null;
    }

    function notifyPersistenceFailure(err, kind = 'campaign', campaignId = null) {
        const message = formatPersistenceErrorMessage(err, kind);
        if (campaignId) {
            _campaignErrors.set(campaignId, message);
        } else if (kind === 'asset') {
            _lastAssetError = message;
        }
        _lastPersistError = computeLastPersistError() || message;
        const now = Date.now();
        if (now - _lastPersistToastAt >= 5000) {
            _lastPersistToastAt = now;
            if (typeof global.showToast === 'function') {
                global.showToast(message, 'error');
            } else if (global.vttEventBus && typeof global.vttEventBus.emit === 'function') {
                global.vttEventBus.emit('toast:show', { msg: message, type: 'error' });
            } else if (global.JqueryUtil && typeof global.JqueryUtil.doToast === 'function') {
                global.JqueryUtil.doToast({ content: message, type: 'danger' });
            }
        }
        if (typeof global.dispatchEvent === 'function' && typeof global.CustomEvent === 'function') {
            global.dispatchEvent(
                new global.CustomEvent('forgedvtt:persistence-error', {
                    detail: { kind, campaignId, message, error: err }
                })
            );
        }
        emitPersistenceStatus({
            state: 'error',
            kind,
            campaignId,
            message,
            lastSavedAt: _lastSavedAt,
            hasUnsavedChanges: _dirtyCampaigns.size > 0 || _pendingCampaigns.size > 0
        });
    }

    async function readVerifiedCampaignsCollection({ allowBackupRecovery = true } = {}) {
        const stored = await idbGet('campaigns');
        if (stored === null) {
            return { campaigns: {}, recoveredFromBackup: false };
        }
        if (isValidCampaignCollection(stored)) {
            return { campaigns: stored, recoveredFromBackup: false };
        }
        if (allowBackupRecovery) {
            const backup = await idbGet(CAMPAIGNS_BACKUP_KEY);
            if (isValidCampaignCollection(backup)) {
                return { campaigns: cloneCampaignSnapshot(backup), recoveredFromBackup: true };
            }
        }
        throw new Error('Stored campaign data is corrupted and could not be validated.');
    }

    function enqueueCampaignWrite(fn) {
        const next = _campaignWriteChain.then(fn, fn);
        _campaignWriteChain = next.catch(() => {});
        return next;
    }

    async function writeCampaignRecord(campaignObj, seq = null) {
        if (!isValidCampaignRecord(campaignObj)) {
            throw new Error('Cannot save invalid campaign data.');
        }
        return await enqueueCampaignWrite(async () => {
            _activeWriteCount++;
            try {
                if (seq !== null) {
                    const lastSeq = _lastPersistedSeq.get(campaignObj.id) || 0;
                    if (seq < lastSeq) {
                        return { ok: true, skipped: true, stale: true, campaignId: campaignObj.id };
                    }
                }
                const { campaigns: existing } = await readVerifiedCampaignsCollection({ allowBackupRecovery: true });
                const nextCollection = { ...existing, [campaignObj.id]: campaignObj };
                if (!isValidCampaignCollection(nextCollection)) {
                    throw new Error('Refusing to write invalid campaign collection.');
                }
                await idbSet('campaigns', nextCollection);
                try {
                    await idbSet(CAMPAIGNS_BACKUP_KEY, nextCollection);
                } catch (backupErr) {
                    console.warn('[Static Persistence] Rolling backup update failed:', backupErr);
                }
                if (seq !== null) {
                    _lastPersistedSeq.set(campaignObj.id, seq);
                }
                _campaignErrors.delete(campaignObj.id);
                if (!_pendingCampaigns.has(campaignObj.id)) {
                    _dirtyCampaigns.delete(campaignObj.id);
                }
                _lastPersistError = computeLastPersistError();
                _lastSavedAt = campaignObj.updatedAt || Date.now();
                staticSyncChannel?.postMessage({
                    type: 'campaigns-updated',
                    senderId: 'play',
                    campaignId: campaignObj.id,
                    updatedAt: campaignObj.updatedAt
                });
                const res = { ok: true, campaignId: campaignObj.id, updatedAt: campaignObj.updatedAt };
                if (_campaignErrors.size === 0 && _pendingCampaigns.size === 0 && _dirtyCampaigns.size === 0) {
                    emitPersistenceStatus({
                        state: 'saved',
                        campaignId: campaignObj.id,
                        lastSavedAt: _lastSavedAt,
                        hasUnsavedChanges: false
                    });
                } else if (_campaignErrors.size > 0) {
                    emitPersistenceStatus({
                        state: 'error',
                        campaignId: _activeCampaignId || campaignObj.id,
                        message: _lastPersistError,
                        lastSavedAt: _lastSavedAt,
                        hasUnsavedChanges: true
                    });
                }
                return res;
            } finally {
                _activeWriteCount--;
            }
        });
    }

    async function flushPendingEntry(campaignId) {
        const entry = _pendingCampaigns.get(campaignId);
        if (!entry) return null;
        if (entry.timer) {
            clearTimeout(entry.timer);
            entry.timer = null;
        }
        _pendingCampaigns.delete(campaignId);
        try {
            const res = await writeCampaignRecord(entry.snapshot, entry.seq);
            for (const w of entry.waiters) w.resolve(res);
            return res;
        } catch (err) {
            console.error('[Static Persistence] Failed to save campaign to IndexedDB:', err);
            notifyPersistenceFailure(err, 'campaign', campaignId);
            for (const w of entry.waiters) w.reject(err);
            throw err;
        }
    }

    global.__persistStaticCampaign = function (campaignObj) {
        if (!campaignObj || typeof campaignObj !== 'object' || Array.isArray(campaignObj) || !campaignObj.id) {
            return Promise.resolve({ ok: true, skipped: true });
        }
        campaignObj.updatedAt = Date.now();
        const campaignId = String(campaignObj.id);
        const snapshot = cloneCampaignSnapshot(campaignObj);
        const seq = ++_campaignSeq;
        _activeCampaignId = campaignId;
        _dirtyCampaigns.add(campaignId);

        let entry = _pendingCampaigns.get(campaignId);
        if (!entry) {
            entry = { snapshot, seq, timer: null, waiters: [] };
            _pendingCampaigns.set(campaignId, entry);
        } else {
            if (entry.timer) clearTimeout(entry.timer);
            entry.snapshot = snapshot;
            entry.seq = seq;
        }

        emitPersistenceStatus({
            state: 'saving',
            campaignId,
            lastSavedAt: _lastSavedAt,
            hasUnsavedChanges: true
        });

        return new Promise((resolve, reject) => {
            entry.waiters.push({ resolve, reject });
            entry.timer = setTimeout(() => {
                entry.timer = null;
                flushPendingEntry(campaignId).catch(() => {});
            }, 200);
        });
    };

    /**
     * Explicitly flushes any debounced campaign writes and awaits in-flight IndexedDB
     * transaction completion. Note: browsers do not guarantee async IndexedDB completion
     * inside synchronous pagehide/beforeunload handlers, so callers should invoke and
     * await this before explicit navigation or export actions.
     */
    global.__flushStaticCampaign = async function (campaignId = null) {
        let didFlush = false;
        let lastResult = null;
        let firstError = null;

        while (true) {
            const ids = campaignId
                ? _pendingCampaigns.has(campaignId)
                    ? [campaignId]
                    : []
                : Array.from(_pendingCampaigns.keys());

            if (ids.length === 0) {
                if (_activeWriteCount > 0) {
                    await _campaignWriteChain;
                    didFlush = true;
                    continue;
                }
                break;
            }

            didFlush = true;
            const results = await Promise.allSettled(ids.map((id) => flushPendingEntry(id)));
            for (const r of results) {
                if (r.status === 'fulfilled' && r.value) {
                    lastResult = r.value;
                } else if (r.status === 'rejected' && !firstError) {
                    firstError = r.reason;
                }
            }
            await _campaignWriteChain;
        }

        if (firstError) throw firstError;
        return lastResult || { ok: true, flushed: didFlush };
    };

    global.__getStaticPersistenceStatus = function () {
        const pending = _pendingCampaigns.size > 0 || _activeWriteCount > 0;
        const lastError = computeLastPersistError() || _lastPersistError;
        return {
            pending,
            lastError,
            lastSavedAt: _lastSavedAt,
            hasUnsavedChanges: pending || _dirtyCampaigns.size > 0 || _campaignErrors.size > 0
        };
    };

    global.__recoverStaticCampaignsBackup = async function () {
        return await enqueueCampaignWrite(async () => {
            const backup = await idbGet(CAMPAIGNS_BACKUP_KEY);
            if (!isValidCampaignCollection(backup) || Object.keys(backup).length === 0) {
                throw new Error('No valid campaign backup is available to restore.');
            }
            await idbSet('campaigns', cloneCampaignSnapshot(backup));
            _campaignErrors.clear();
            _dirtyCampaigns.clear();
            _lastPersistError = computeLastPersistError();
            return { ok: true, count: Object.keys(backup).length };
        });
    };

    if (typeof global.addEventListener === 'function') {
        global.addEventListener('beforeunload', (event) => {
            if (!isStaticWebActive()) return;
            const status = global.__getStaticPersistenceStatus();
            if (status.hasUnsavedChanges) {
                global.__flushStaticCampaign?.().catch(() => {});
                event.preventDefault();
                event.returnValue = '';
            }
        });
        global.addEventListener('pagehide', () => {
            if (!isStaticWebActive()) return;
            if (global.__getStaticPersistenceStatus().hasUnsavedChanges) {
                global.__flushStaticCampaign?.().catch(() => {});
            }
        });
    }

    function jsonResponse(obj, status = 200) {
        return new Response(JSON.stringify(obj), {
            status,
            headers: { 'Content-Type': 'application/json' }
        });
    }

    function readStaticGmCreds() {
        try {
            if (typeof localStorage === 'undefined') return null;
            const raw = localStorage.getItem('forgedvtt_static_gm_creds');
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    async function sha256Hex(text) {
        if (!global.crypto || !global.crypto.subtle) {
            throw new Error('Web Crypto API is unavailable for GM password verification.');
        }
        const bytes = new TextEncoder().encode(String(text || ''));
        const digest = await global.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
    }

    async function pbkdf2Hex(password, salt, iterations = 100000) {
        if (!global.crypto || !global.crypto.subtle) {
            throw new Error('Web Crypto API is unavailable for GM password verification.');
        }
        const keyMaterial = await global.crypto.subtle.importKey(
            'raw',
            new TextEncoder().encode(String(password || '')),
            'PBKDF2',
            false,
            ['deriveBits']
        );
        const bits = await global.crypto.subtle.deriveBits(
            {
                name: 'PBKDF2',
                salt: new TextEncoder().encode(String(salt || '')),
                iterations,
                hash: 'SHA-256'
            },
            keyMaterial,
            256
        );
        return Array.from(new Uint8Array(bits))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
    }

    global.__verifyStaticGmPassword = async function (username, password) {
        const creds = readStaticGmCreds();
        if (!creds || !creds.hasPassword || (!creds.pbkdf2Hash && !creds.sha256Hash)) {
            return { ok: true };
        }
        if (
            creds.username &&
            username &&
            String(username).trim().toLowerCase() !== String(creds.username).trim().toLowerCase()
        ) {
            return { ok: false, error: 'Invalid GM username or password.' };
        }
        if (!password) {
            return { ok: false, error: 'GM password is required.' };
        }
        if (creds.pbkdf2Hash) {
            const iters = Number.isInteger(creds.iterations)
                ? creds.iterations
                : creds.hashAlgo === 'pbkdf2-sha256-600k'
                  ? 600000
                  : 100000;
            const computedPbkdf2 = await pbkdf2Hex(password, creds.salt || '', iters);
            if (computedPbkdf2 !== creds.pbkdf2Hash) {
                return { ok: false, error: 'Invalid GM password.' };
            }
            return { ok: true };
        }
        const computed = await sha256Hex(`${creds.salt || ''}:${password}`);
        if (computed !== creds.sha256Hash) {
            return { ok: false, error: 'Invalid GM password.' };
        }
        return { ok: true };
    };

    const CATALOG_FILE_MAP = {
        races: 'data/races-catalog.json',
        backgrounds: 'data/backgrounds-catalog.json',
        classes: 'data/classes-catalog.json',
        feats: 'data/feats-catalog.json',
        optionalfeatures: 'data/optionalfeatures-catalog.json',
        spells: 'data/spells-catalog.json',
        items: 'data/items-catalog.json',
        bestiary: 'data/bestiary-catalog.json',
        handouts: 'data/handouts-catalog.json'
    };

    const SINGULAR_TYPE_MAP = {
        creature: 'bestiary',
        spell: 'spells',
        item: 'items',
        race: 'races',
        class: 'classes',
        feat: 'feats',
        optionalfeature: 'optionalfeatures',
        background: 'backgrounds',
        handout: 'handouts'
    };

    const CUSTOM_DATA_KEY_MAP = {
        bestiary: ['monster', 'entries', 'items'],
        spells: ['spell', 'entries', 'items'],
        items: ['item', 'baseitem', 'entries', 'items'],
        classes: ['class', 'entries', 'items'],
        races: ['race', 'entries', 'items'],
        feats: ['feat', 'entries', 'items'],
        backgrounds: ['background', 'entries', 'items'],
        optionalfeatures: ['optionalfeature', 'entries', 'items'],
        handouts: ['handout', 'entries', 'items'],
        adventures: ['adventure', 'adventureData', 'data', 'entries']
    };

    let _normalizerPromise = null;
    function getSharedNormalizer() {
        if (!_normalizerPromise) {
            _normalizerPromise = import('../shared/fiveetools-normalizer.js').catch(() => null);
        }
        return _normalizerPromise;
    }

    let _adventureExtractorPromise = null;
    function getAdventureExtractor() {
        if (!_adventureExtractorPromise) {
            _adventureExtractorPromise = import('../shared/adventure-extractor.js').catch(() => null);
        }
        return _adventureExtractorPromise;
    }

    const _normalizedPartitionCache = new Map();
    async function lookupBaseMonster(name, source) {
        const targetName = String(name || '').toLowerCase();
        const targetSrc = String(source || 'MM').toLowerCase();
        if (!targetName) return null;
        let part = _normalizedPartitionCache.get(targetSrc);
        if (part === undefined) {
            part = null;
            try {
                const res = await originalFetch(`data/bestiary-normalized/bestiary-${targetSrc}.json`);
                if (res && res.ok) {
                    const parsed = await res.json();
                    part = Array.isArray(parsed) ? parsed : parsed?.entries || parsed?.items || [];
                }
            } catch (_) {}
            _normalizedPartitionCache.set(targetSrc, part);
        }
        if (Array.isArray(part)) {
            const found = part.find((m) => String(m?.name || '').toLowerCase() === targetName);
            if (found) return found;
        }
        const catalog = _staticCatalogCache.get('data/bestiary-catalog.json');
        if (Array.isArray(catalog)) {
            return (
                catalog.find(
                    (m) =>
                        String(m?.name || '').toLowerCase() === targetName &&
                        String(m?.source || '').toLowerCase() === targetSrc
                ) || null
            );
        }
        return null;
    }

    function resolveAdventureImageUrl(relPath, imageBaseUrl, stripImgPrefix = false) {
        if (!relPath || !imageBaseUrl) return relPath;
        if (/^(https?:|data:|blob:)/i.test(relPath)) return relPath;
        const base = String(imageBaseUrl).trim().replace(/\/+$/, '');
        const cleanRel = String(relPath).replace(/^\/+/, '');
        const encodedRel = cleanRel
            .split('/')
            .map((seg) => encodeURIComponent(seg))
            .join('/');
        if (stripImgPrefix && encodedRel.toLowerCase().startsWith('img/')) {
            return `${base}/${encodedRel.slice(4)}`;
        }
        if (base.toLowerCase().endsWith('/img') && encodedRel.toLowerCase().startsWith('img/')) {
            return `${base}/${encodedRel.slice(4)}`;
        }
        return `${base}/${encodedRel}`;
    }

    function expandDisabledSourceCodes(rawList) {
        const out = new Set();
        for (const item of rawList || []) {
            const upper = String(item || '')
                .trim()
                .toUpperCase();
            if (!upper) continue;
            out.add(upper);
            if (SRD_ALIAS_MAP[upper]) {
                for (const alias of SRD_ALIAS_MAP[upper]) out.add(alias);
            }
        }
        return Array.from(out);
    }

    function getDisabledSourcesForCampaign(campaignId) {
        try {
            if (campaignId && typeof localStorage !== 'undefined') {
                const campMapRaw = localStorage.getItem('forgedvtt_static_campaign_sources');
                const campMap = campMapRaw ? JSON.parse(campMapRaw) : {};
                if (Array.isArray(campMap?.[campaignId])) {
                    return expandDisabledSourceCodes(campMap[campaignId]);
                }
            }
            if (typeof localStorage !== 'undefined') {
                const raw = localStorage.getItem('forgedvtt_static_disabled_sources');
                const parsed = raw ? JSON.parse(raw) : [];
                return expandDisabledSourceCodes(Array.isArray(parsed) ? parsed : []);
            }
        } catch (_) {
            /* ignore localStorage parse error */
        }
        return [];
    }

    async function getEnabledCustomEntries(category, disabledSet) {
        let sourcesConfig = null;
        try {
            sourcesConfig = await idbGet('sourcesConfig');
        } catch (_) {
            return [];
        }
        const customSources = Array.isArray(sourcesConfig?.customSources) ? sourcesConfig.customSources : [];
        const entries = [];
        for (const src of customSources) {
            if (!src || src.category !== category) continue;
            const codeUpper = String(src.code || '').toUpperCase();
            if (codeUpper && disabledSet.has(codeUpper)) continue;
            let rawData = src.data;
            if (!rawData && typeof src.rawJson === 'string') {
                try {
                    rawData = JSON.parse(src.rawJson);
                } catch (_) {
                    rawData = null;
                }
            }
            if (!rawData) continue;
            let list = [];
            if (Array.isArray(rawData)) {
                list = rawData;
            } else {
                for (const k of CUSTOM_DATA_KEY_MAP[category] || ['entries', 'items']) {
                    if (Array.isArray(rawData[k])) {
                        list = list.concat(rawData[k]);
                    }
                }
            }
            if (category === 'bestiary' && list.length > 0) {
                const normalizer = await getSharedNormalizer();
                if (normalizer?.normalizeMonsterList) {
                    const normalized = await normalizer.normalizeMonsterList(
                        list,
                        src.code || 'CUSTOM',
                        lookupBaseMonster
                    );
                    if (src.imageBaseUrl) {
                        for (const m of normalized) {
                            if (m.tokenImg && !/^(https?:|data:|blob:)/i.test(m.tokenImg)) {
                                const localBlob = await global.__staticAssetStore
                                    ?.getBlob?.(m.tokenImg)
                                    .catch(() => null);
                                if (!localBlob?.blob) {
                                    const remoteTok = resolveAdventureImageUrl(
                                        m.tokenImg,
                                        src.imageBaseUrl,
                                        Boolean(src.stripImgPrefix)
                                    );
                                    m.tokenImg = remoteTok;
                                    m.tokenUrl = remoteTok;
                                }
                            }
                        }
                    }
                    entries.push(...normalized);
                    continue;
                }
            }
            for (const entry of list) {
                if (!entry || typeof entry !== 'object') continue;
                const entrySrc = entry.source || src.code || 'CUSTOM';
                const cleanName = String(entry.name || 'Unnamed');
                const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
                entries.push({
                    ...entry,
                    source: entrySrc,
                    id: entry.id || `${category}_${slug}_${String(entrySrc).toLowerCase()}`
                });
            }
        }
        return entries;
    }

    function matchesCompendiumEntry(entry, targetSrc, targetId, rawLower) {
        if (!entry || typeof entry !== 'object') return false;
        const eSrc = String(entry.source || targetSrc).toLowerCase();
        if (targetSrc && eSrc !== targetSrc) return false;

        const cleanId = String(entry.id || '').toLowerCase();
        const cleanName = String(entry.name || '').toLowerCase();
        const spacedTarget = targetId.replace(/_/g, ' ');
        const slugTarget = targetId.replace(/[^a-z0-9]+/g, '_');
        const syntheticId = `${rawLower}_${slugTarget}_${targetSrc}`;
        return (
            (cleanId && (cleanId === targetId || cleanId === syntheticId)) ||
            (cleanName && (cleanName === targetId || cleanName === spacedTarget))
        );
    }

    const _staticCatalogCache = new Map();
    async function serveFilteredCatalog(cType, campaignId, init) {
        const staticPath = CATALOG_FILE_MAP[cType];
        if (!staticPath) return jsonResponse([]);
        const disabled = new Set(getDisabledSourcesForCampaign(campaignId));

        let baseEntries = _staticCatalogCache.get(staticPath);
        if (!baseEntries) {
            baseEntries = [];
            try {
                const res = await originalFetch(staticPath, init);
                if (res.ok) {
                    const parsed = await res.json();
                    baseEntries = Array.isArray(parsed) ? parsed : parsed?.entries || parsed?.items || [];
                    if (baseEntries.length > 0) {
                        _staticCatalogCache.set(staticPath, baseEntries);
                    }
                }
            } catch (_) {
                baseEntries = [];
            }
        }

        const customEntries = await getEnabledCustomEntries(cType, disabled);
        if (cType === 'handouts') {
            const extractor = await getAdventureExtractor();
            const sourcesConfig = await idbGet('sourcesConfig').catch(() => null);
            const advSources = (sourcesConfig?.customSources || []).filter(
                (s) => s && s.category === 'adventures' && !disabled.has(String(s.code || '').toUpperCase())
            );
            if (extractor?.extractHandoutsFromAdventure && advSources.length > 0) {
                for (const advSrc of advSources) {
                    const { catalogEntry } = extractor.extractHandoutsFromAdventure(advSrc.data, advSrc.code, {
                        name: advSrc.name,
                        author: advSrc.author
                    });
                    if (catalogEntry && catalogEntry.handoutCount > 0) {
                        customEntries.push(catalogEntry);
                    }
                }
            }
        }
        const filteredBase = disabled.size
            ? baseEntries.filter((e) => !disabled.has(String(e?.source || '').toUpperCase()))
            : baseEntries;

        if ((cType === 'bestiary' || cType === 'handouts') && customEntries.length > 0) {
            const merged = new Map();
            const keyOf = (e) =>
                cType === 'handouts'
                    ? String(e?.id || e?.source || '').toLowerCase()
                    : `${String(e?.name || '').toLowerCase()}|${String(e?.source || '').toLowerCase()}`;
            for (const b of filteredBase) merged.set(keyOf(b), b);
            for (const c of customEntries) merged.set(keyOf(c), c);
            return jsonResponse(Array.from(merged.values()));
        }

        return jsonResponse([...filteredBase, ...customEntries]);
    }

    function parseJsonBody(init) {
        try {
            if (!init?.body) return {};
            return typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
        } catch (_) {
            return {};
        }
    }

    function removePathsFromTree(node, targetPathsSet, removedIds) {
        if (!node || !Array.isArray(node.children)) return;
        node.children = node.children.filter((child) => {
            if (!child) return false;
            if (targetPathsSet.has(child.path)) {
                collectAssetIds(child, removedIds);
                return false;
            }
            if (child.type === 'folder') {
                removePathsFromTree(child, targetPathsSet, removedIds);
            }
            return true;
        });
    }

    function collectAssetIds(node, acc) {
        if (!node) return;
        if (node.id) acc.push(node.id);
        if (Array.isArray(node.children)) {
            for (const c of node.children) collectAssetIds(c, acc);
        }
    }

    window.fetch = async function (input, init) {
        if (!isStaticWebActive()) {
            return originalFetch(input, init);
        }

        const urlStr = typeof input === 'string' ? input : input?.url || '';
        let parsedUrl;
        try {
            parsedUrl = new URL(urlStr, window.location.origin);
        } catch (_) {
            return originalFetch(input, init);
        }

        const pathname = parsedUrl.pathname;
        const method = String(init?.method || 'GET').toUpperCase();

        if (pathname === '/api/gm-auth-required') {
            const creds = readStaticGmCreds();
            const hasPassword = Boolean(creds && creds.hasPassword && (creds.pbkdf2Hash || creds.sha256Hash));
            return jsonResponse({ required: hasPassword, hasPassword });
        }

        if (pathname === '/api/sources/disabled') {
            const campId = parsedUrl.searchParams.get('campaignId');
            return jsonResponse({ disabledSources: getDisabledSourcesForCampaign(campId) });
        }

        // Static /api/assets* manager backed by IndexedDB
        if (pathname === '/api/assets') {
            try {
                return jsonResponse(await loadAssetTree());
            } catch (err) {
                return jsonResponse({ error: formatPersistenceErrorMessage(err, 'asset tree') }, 500);
            }
        }
        if (pathname === '/api/assets/folder' && method === 'POST') {
            try {
                const body = parseJsonBody(init);
                const folderPath = String(body.folderPath || '').trim();
                if (!folderPath) return jsonResponse({ error: 'folderPath required' }, 400);
                const tree = await loadAssetTree();
                findOrCreateFolderNode(tree, folderPath, true);
                await idbSet('assetTree', tree);
                return jsonResponse({ success: true, path: folderPath });
            } catch (err) {
                return jsonResponse({ error: formatPersistenceErrorMessage(err, 'asset tree') }, 500);
            }
        }
        if (pathname === '/api/assets/url' && method === 'POST') {
            try {
                const body = parseJsonBody(init);
                const url = String(body.url || '').trim();
                if (!url) return jsonResponse({ error: 'URL required' }, 400);
                const folderPath = String(body.folderPath || '').trim();
                const name = String(body.name || 'External Asset').trim();
                const tree = await loadAssetTree();
                const folder = findOrCreateFolderNode(tree, folderPath, true);
                const entry = {
                    name,
                    path: folderPath ? `${folderPath}/${name}` : name,
                    type: 'url',
                    url
                };
                folder.children.push(entry);
                await idbSet('assetTree', tree);
                return jsonResponse({ success: true, asset: entry });
            } catch (err) {
                return jsonResponse({ error: formatPersistenceErrorMessage(err, 'asset tree') }, 500);
            }
        }
        if ((pathname === '/api/assets/upload' || pathname === '/api/upload') && method === 'POST') {
            try {
                const fd = init?.body;
                const folderPath =
                    parsedUrl.searchParams.get('folderPath') ||
                    (fd && typeof fd.get === 'function' ? fd.get('folderPath') : '') ||
                    '';
                const relativePath =
                    parsedUrl.searchParams.get('relativePath') ||
                    (fd && typeof fd.get === 'function' ? fd.get('relativePath') : '') ||
                    '';
                const uploadedFiles = [];
                if (fd && typeof fd.getAll === 'function') {
                    for (const key of ['files', 'file', 'image']) {
                        for (const item of fd.getAll(key)) {
                            if (item && typeof item.size === 'number') uploadedFiles.push(item);
                        }
                    }
                }
                if (uploadedFiles.length > 0) {
                    const savedEntries = [];
                    for (const file of uploadedFiles) {
                        savedEntries.push(
                            await global.__staticAssetStore.saveFile(file, String(folderPath), String(relativePath))
                        );
                    }
                    const first = savedEntries[0];
                    return jsonResponse({
                        success: true,
                        url: first.url,
                        name: first.name,
                        files: savedEntries
                    });
                }
            } catch (err) {
                return jsonResponse({ success: false, error: err?.message || 'Static upload failed' }, 400);
            }
            return jsonResponse({ success: false, error: 'No upload file provided' }, 400);
        }
        if (pathname === '/api/assets/move' && method === 'POST') {
            try {
                const body = parseJsonBody(init);
                const items = Array.isArray(body.items) ? body.items : [];
                const targetFolder = String(body.targetFolder || '').trim();
                const tree = await loadAssetTree();
                const destNode = findOrCreateFolderNode(tree, targetFolder, true);
                const movedItems = [];
                const moveSet = new Set(items.map((it) => it?.path).filter(Boolean));
                const extractMoved = (node) => {
                    if (!node || !Array.isArray(node.children)) return;
                    node.children = node.children.filter((c) => {
                        if (c && moveSet.has(c.path)) {
                            movedItems.push(c);
                            return false;
                        }
                        if (c?.type === 'folder') extractMoved(c);
                        return true;
                    });
                };
                extractMoved(tree);
                for (const item of movedItems) {
                    item.path = targetFolder ? `${targetFolder}/${item.name}` : item.name;
                    destNode.children.push(item);
                }
                await idbSet('assetTree', tree);
                return jsonResponse({ success: true, moved: movedItems.length });
            } catch (err) {
                return jsonResponse({ error: formatPersistenceErrorMessage(err, 'asset tree') }, 500);
            }
        }
        if (pathname === '/api/assets/edit' && method === 'POST') {
            try {
                const body = parseJsonBody(init);
                const tree = await loadAssetTree();
                const renameNode = (node) => {
                    if (!node || !Array.isArray(node.children)) return false;
                    for (const c of node.children) {
                        if (c && (c.path === body.path || (c.type === 'url' && c.name === body.oldName))) {
                            if (body.newName) c.name = String(body.newName).trim();
                            if (body.newUrl && c.type === 'url') c.url = String(body.newUrl).trim();
                            return true;
                        }
                        if (c?.type === 'folder' && renameNode(c)) return true;
                    }
                    return false;
                };
                renameNode(tree);
                await idbSet('assetTree', tree);
                return jsonResponse({ success: true });
            } catch (err) {
                return jsonResponse({ error: formatPersistenceErrorMessage(err, 'asset tree') }, 500);
            }
        }
        if (pathname === '/api/assets/delete' && (method === 'POST' || method === 'DELETE')) {
            try {
                const body = parseJsonBody(init);
                const items = Array.isArray(body.items) ? body.items : body.path ? [body] : [];
                const tree = await loadAssetTree();
                const paths = new Set(items.map((it) => it?.path).filter(Boolean));
                const removedIds = [];
                removePathsFromTree(tree, paths, removedIds);
                await idbSet('assetTree', tree);
                for (const assetId of removedIds) {
                    deleteBlobCacheCanonical(assetId, { forceRevoke: true });
                    await idbDelete(assetId, ASSET_STORE);
                }
                return jsonResponse({ success: true, deleted: paths.size });
            } catch (err) {
                return jsonResponse({ error: formatPersistenceErrorMessage(err, 'asset tree') }, 500);
            }
        }

        if (pathname === '/api/player-token/url') {
            const parsedBody = parseJsonBody(init);
            return jsonResponse({ url: parsedBody.url || '' });
        }
        if (pathname === '/api/resolve-media-url') {
            const rawTarget = parsedUrl.searchParams.get('url') || '';
            return jsonResponse({
                resolvedUrl: rawTarget,
                isVideo: /\.(mp4|webm|ogg)(\?.*)?$/i.test(rawTarget) || /youtube\.com|youtu\.be/i.test(rawTarget),
                originalUrl: rawTarget
            });
        }
        if (pathname === '/api/tables/catalog') {
            const rt = global.VTT?.campaignState?.rollTables || {};
            const customTables = (Array.isArray(rt.tables) && rt.tables.length ? rt.tables : rt.customTables) || [];
            const q = (parsedUrl.searchParams.get('q') || '').trim().toLowerCase();
            const catalog = customTables
                .filter((t) => !q || (t.name && t.name.toLowerCase().includes(q)))
                .map((t) => ({
                    id: t.id,
                    name: t.name,
                    source: t.source || 'CUSTOM',
                    dice: t.dice || '1d20',
                    rowCount: Array.isArray(t.rows) ? t.rows.length : 0
                }));
            return jsonResponse(catalog);
        }
        if (pathname.startsWith('/api/tables/')) {
            const targetId = decodeURIComponent(pathname.slice('/api/tables/'.length));
            const rt = global.VTT?.campaignState?.rollTables || {};
            const customTables = (Array.isArray(rt.tables) && rt.tables.length ? rt.tables : rt.customTables) || [];
            const found = customTables.find((t) => t && t.id === targetId);
            if (!found) return jsonResponse({ error: 'Table not found' }, 404);
            return jsonResponse(found);
        }
        if (pathname === '/api/decks/catalog') {
            const rt = global.VTT?.campaignState?.rollTables || {};
            const customDecks = (Array.isArray(rt.decks) && rt.decks.length ? rt.decks : rt.cardDecks) || [];
            return jsonResponse(
                customDecks.map((d) => ({
                    id: d.id,
                    name: d.name,
                    source: d.source || 'CUSTOM',
                    cardCount: Array.isArray(d.cards) ? d.cards.length : d.cardCount || 0,
                    description: d.description || '',
                    theme: d.theme || 'standard'
                }))
            );
        }
        if (pathname.startsWith('/api/decks/')) {
            const targetId = decodeURIComponent(pathname.slice('/api/decks/'.length));
            const rt = global.VTT?.campaignState?.rollTables || {};
            const customDecks = (Array.isArray(rt.decks) && rt.decks.length ? rt.decks : rt.cardDecks) || [];
            const found = customDecks.find((d) => d && d.id === targetId);
            if (!found) return jsonResponse({ error: 'Deck not found' }, 404);
            return jsonResponse(found);
        }

        if (pathname === '/api/chat') {
            try {
                const campId = String(parsedUrl.searchParams.get('campaignId') || 'default');
                if (campId === '__proto__' || campId === 'constructor' || campId === 'prototype') {
                    return jsonResponse({ error: 'Invalid campaignId' }, 400);
                }
                if (method === 'PUT' || method === 'POST') {
                    const body = parseJsonBody(init);
                    const targetCampId = String(parsedUrl.searchParams.get('campaignId') || body?.campaignId || campId);
                    if (
                        targetCampId === '__proto__' ||
                        targetCampId === 'constructor' ||
                        targetCampId === 'prototype'
                    ) {
                        return jsonResponse({ error: 'Invalid campaignId' }, 400);
                    }
                    const rawLog = Array.isArray(body) ? body : body?.chatLog;
                    if (!Array.isArray(rawLog)) {
                        return jsonResponse({ error: 'chatLog must be an array' }, 400);
                    }
                    const nextEntries = rawLog
                        .slice(-500)
                        .filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry));
                    const count = await enqueueCampaignWrite(async () => {
                        const stored = (await idbGet('chatLogs')) || {};
                        const safeStored = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
                        const nextLogs = { ...safeStored, [targetCampId]: nextEntries };
                        await idbSet('chatLogs', nextLogs);
                        return nextEntries.length;
                    });
                    staticSyncChannel?.postMessage({
                        type: 'chat-updated',
                        senderId: 'play',
                        campaignId: targetCampId,
                        updatedAt: Date.now()
                    });
                    return jsonResponse({ success: true, count });
                }
                const stored = (await idbGet('chatLogs')) || {};
                const log = stored && typeof stored === 'object' && Array.isArray(stored[campId]) ? stored[campId] : [];
                return jsonResponse(log.slice(-500));
            } catch (err) {
                console.error('[Static Persistence] Failed to handle /api/chat in IndexedDB:', err);
                return jsonResponse({ error: formatPersistenceErrorMessage(err, 'chatLogs') }, 500);
            }
        }

        if (pathname === '/api/campaigns') {
            try {
                const { campaigns: stored } = await readVerifiedCampaignsCollection({ allowBackupRecovery: true });
                const list = Object.values(stored).map((c) => ({ id: c.id, name: c.name || c.id }));
                return jsonResponse({
                    activeSubdomain: null,
                    campaigns: list.length ? list : [{ id: 'default', name: 'Default Campaign' }]
                });
            } catch (err) {
                console.error('[Static Persistence] Failed to list campaigns from IndexedDB:', err);
                return jsonResponse({ error: formatPersistenceErrorMessage(err, 'campaigns') }, 500);
            }
        }

        if (pathname.startsWith('/api/campaigns/')) {
            const campId = decodeURIComponent(pathname.slice('/api/campaigns/'.length));
            if (method === 'PUT' || method === 'POST') {
                try {
                    const body = parseJsonBody(init);
                    const updated = await enqueueCampaignWrite(async () => {
                        const { campaigns: stored } = await readVerifiedCampaignsCollection({
                            allowBackupRecovery: true
                        });
                        const nextCamp = { ...(stored[campId] || {}), ...body, id: campId, updatedAt: Date.now() };
                        if (!isValidCampaignRecord(nextCamp)) {
                            throw new Error('Invalid campaign payload');
                        }
                        const nextCollection = { ...stored, [campId]: nextCamp };
                        await idbSet('campaigns', nextCollection);
                        try {
                            await idbSet(CAMPAIGNS_BACKUP_KEY, nextCollection);
                        } catch (_) {
                            /* best-effort rolling backup */
                        }
                        return nextCamp;
                    });
                    return jsonResponse({ success: true, campaign: updated });
                } catch (err) {
                    console.error('[Static Persistence] Failed to persist campaign API write:', err);
                    notifyPersistenceFailure(err, 'campaign', campId);
                    return jsonResponse({ error: formatPersistenceErrorMessage(err, 'campaign') }, 500);
                }
            }
            try {
                const { campaigns: stored } = await readVerifiedCampaignsCollection({ allowBackupRecovery: true });
                if (stored && stored[campId]) {
                    return jsonResponse(stored[campId]);
                }
            } catch (err) {
                console.error('[Static Persistence] Failed to read campaign from IndexedDB:', err);
                return jsonResponse({ error: formatPersistenceErrorMessage(err, 'campaign') }, 500);
            }
            const defaultMapId = `map_${campId}_default`;
            return jsonResponse({
                id: campId,
                name: 'Static P2P Campaign',
                activeMapId: defaultMapId,
                activeGMMapId: defaultMapId,
                maps: {
                    [defaultMapId]: {
                        id: defaultMapId,
                        name: 'Initial Map',
                        mapImage: '',
                        grid: { size: 50, offsetX: 0, offsetY: 0, scale: 1, feetPerSquare: 5 },
                        tokens: {},
                        walls: [],
                        lights: [],
                        shapes: {},
                        drawings: {},
                        traps: [],
                        portals: []
                    }
                },
                characters: {},
                rollTables: { tables: [], assetTables: [], decks: [] },
                initiative: { combatants: [], currentRound: 1, activeTurnIndex: -1, isVisible: false }
            });
        }

        const directCatMatch = pathname.match(/^\/api\/([a-z]+)\/catalog$/i);
        if (directCatMatch && !pathname.startsWith('/api/compendium/')) {
            const rawCat = directCatMatch[1].toLowerCase();
            const normCat = SINGULAR_TYPE_MAP[rawCat] || rawCat;
            if (CATALOG_FILE_MAP[normCat]) {
                return serveFilteredCatalog(normCat, parsedUrl.searchParams.get('campaignId'), init);
            }
        }

        const catMatch = pathname.match(/^\/api\/compendium\/([a-z]+)\/catalog$/i);
        if (catMatch) {
            const cType = catMatch[1].toLowerCase();
            if (CATALOG_FILE_MAP[cType]) {
                return serveFilteredCatalog(cType, parsedUrl.searchParams.get('campaignId'), init);
            }
        }

        async function findCompendiumEntry(staticUrl, targetSrc, targetId, rawLower) {
            try {
                const res = await originalFetch(staticUrl, init);
                if (!res || !res.ok) return null;
                const data = await res.json();
                const entries = Array.isArray(data) ? data : data?.entries || data?.items || [];
                return entries.find((e) => matchesCompendiumEntry(e, targetSrc, targetId, rawLower)) || null;
            } catch (_) {
                return null;
            }
        }

        if (pathname === '/data/generated/gendata-maps.json' || pathname === 'data/generated/gendata-maps.json') {
            let baseMaps = {};
            try {
                const res = await originalFetch('data/generated/gendata-maps.json', init);
                if (res && res.ok) baseMaps = await res.json();
            } catch (_) {}
            const extractor = await getAdventureExtractor();
            const sourcesConfig = await idbGet('sourcesConfig').catch(() => null);
            const advSources = (sourcesConfig?.customSources || []).filter((s) => s && s.category === 'adventures');
            if (extractor?.extractMapCatalogFromAdventure && advSources.length > 0) {
                for (const advSrc of advSources) {
                    const entry = extractor.extractMapCatalogFromAdventure(advSrc.data, advSrc.code, {
                        name: advSrc.name,
                        author: advSrc.author,
                        imageBaseUrl: advSrc.imageBaseUrl,
                        stripImgPrefix: Boolean(advSrc.stripImgPrefix)
                    });
                    if (entry && entry.id) {
                        const targetLower = entry.id.toLowerCase();
                        const existingKey = Object.keys(baseMaps).find((k) => k.toLowerCase() === targetLower);
                        baseMaps[existingKey || entry.id] = existingKey ? { ...entry, id: existingKey } : entry;
                    }
                }
            }
            if (Object.keys(baseMaps).length > 0) {
                return jsonResponse(baseMaps);
            }
            return jsonResponse({ error: 'No maps catalog available' }, 404);
        }

        const advDataMatch = pathname.match(/^\/?data\/adventure\/adventure-([^/]+)\.json$/i);
        if (advDataMatch) {
            const srcLower = decodeURIComponent(advDataMatch[1]).toLowerCase();
            try {
                const res = await originalFetch(`data/adventure/adventure-${srcLower}.json`, init);
                if (res && res.ok) return res;
            } catch (_) {}
            const extractor = await getAdventureExtractor();
            const sourcesConfig = await idbGet('sourcesConfig').catch(() => null);
            const advSrc = (sourcesConfig?.customSources || []).find(
                (s) => s && s.category === 'adventures' && String(s.code || '').toLowerCase() === srcLower
            );
            if (advSrc && extractor?.normalizeAdventureDataPayload) {
                return jsonResponse(extractor.normalizeAdventureDataPayload(advSrc.data));
            }
            return jsonResponse({ error: `Adventure ${srcLower} not found` }, 404);
        }

        const handoutsSrcMatch = pathname.match(/^\/api\/handouts\/([^/]+)$/i);
        if (handoutsSrcMatch) {
            const srcLower = decodeURIComponent(handoutsSrcMatch[1]).toLowerCase();
            try {
                const res = await originalFetch(`data/handouts-normalized/handouts-${srcLower}.json`, init);
                if (res && res.ok) return res;
            } catch (_) {
                /* fall through to custom adventure sources */
            }
            const extractor = await getAdventureExtractor();
            const sourcesConfig = await idbGet('sourcesConfig').catch(() => null);
            const advSrc = (sourcesConfig?.customSources || []).find(
                (s) => s && s.category === 'adventures' && String(s.code || '').toLowerCase() === srcLower
            );
            if (advSrc && extractor?.extractHandoutsFromAdventure) {
                const { handouts } = extractor.extractHandoutsFromAdventure(advSrc.data, advSrc.code, {
                    name: advSrc.name,
                    author: advSrc.author
                });
                if (advSrc.imageBaseUrl) {
                    for (const h of handouts) {
                        if (h.url && !/^(https?:|data:|blob:)/i.test(h.url)) {
                            const localBlob = await global.__staticAssetStore?.getBlob?.(h.url).catch(() => null);
                            if (!localBlob?.blob) {
                                h.url = resolveAdventureImageUrl(
                                    h.url,
                                    advSrc.imageBaseUrl,
                                    Boolean(advSrc.stripImgPrefix)
                                );
                            }
                        }
                    }
                }
                return jsonResponse(handouts);
            }
            return jsonResponse({ error: `Handouts for ${srcLower} not found` }, 404);
        }

        const singularOrCompendiumItemMatch =
            pathname.match(/^\/api\/compendium\/([a-z]+)\/([^/]+)\/([^/]+)$/i) ||
            pathname.match(/^\/api\/(creature|spell|item|optionalfeature)\/([^/]+)\/([^/]+)$/i);
        if (singularOrCompendiumItemMatch) {
            const [, rawType, rawSource, rawId] = singularOrCompendiumItemMatch;
            const rawLower = rawType.toLowerCase();
            const cType = SINGULAR_TYPE_MAP[rawLower] || rawLower;
            const targetSrc = decodeURIComponent(rawSource).toLowerCase();
            const targetId = decodeURIComponent(rawId).toLowerCase();

            // Check custom homebrew sources first
            const customEntries = await getEnabledCustomEntries(cType, new Set());
            const fromCustom = customEntries.find((e) => matchesCompendiumEntry(e, targetSrc, targetId, rawLower));
            if (fromCustom) return jsonResponse(fromCustom);

            const normalizedPath = `data/${cType}-normalized/${cType}-${targetSrc}.json`;
            const fromNormalized = await findCompendiumEntry(normalizedPath, targetSrc, targetId, rawLower);
            if (fromNormalized) return jsonResponse(fromNormalized);

            const staticPath = CATALOG_FILE_MAP[cType];
            if (staticPath) {
                const fromCatalog = await findCompendiumEntry(staticPath, targetSrc, targetId, rawLower);
                if (fromCatalog) return jsonResponse(fromCatalog);
            }
            return jsonResponse({ error: 'Entry not found' }, 404);
        }

        // Serve desktop-folder /assets/*, /vtt-uploads/*, and local img/bestiary|adventure/* from dirHandle or IndexedDB
        if (
            (pathname.startsWith('/assets/') ||
                pathname.startsWith('/vtt-uploads/') ||
                isLocalImgAssetPath(pathname)) &&
            method === 'GET'
        ) {
            try {
                const rec = await global.__staticAssetStore?.getBlob?.(pathname);
                if (rec?.blob) {
                    return new Response(rec.blob, {
                        status: 200,
                        headers: { 'Content-Type': rec.mimeType || rec.blob.type || 'application/octet-stream' }
                    });
                }
            } catch (_) {
                /* fall through to originalFetch */
            }
        }

        // Rewrite root-relative /data/*, /vtt/data/*, /img/*, and /vtt/img/* so relative paths resolve them
        if (pathname.startsWith('/vtt/data/') || pathname.startsWith('/vtt/img/')) {
            return originalFetch(pathname.slice('/vtt/'.length) + (parsedUrl.search || ''), init);
        }
        if (pathname.startsWith('/data/') || pathname.startsWith('/img/')) {
            return originalFetch(pathname.slice(1) + (parsedUrl.search || ''), init);
        }

        return originalFetch(input, init);
    };
})(typeof window !== 'undefined' ? window : globalThis);
