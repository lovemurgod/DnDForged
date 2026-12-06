/**
 * static-storage-driver.js
 * Pure browser storage engine for Static Web /prep (forgedvtt.com/prep).
 * Supports Chrome/Edge File System Access API ("Choose Campaign Folder") to read/write
 * the exact same folder layout as ForgeDVTT Desktop (campaigns.json, sources-config.json,
 * sources/, uploads/), with automatic IndexedDB fallback for Safari/Firefox/mobile.
 */
(function (global) {
    'use strict';

    const IDB_NAME = 'forgedvtt_static_db';
    const IDB_STORE = 'kv';
    const STATIC_SYNC_CHANNEL = 'forgedvtt_static_sync';
    const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const INSTANCE_ID = `prep_${Math.random().toString(36).slice(2, 10)}`;

    const SRD_CODE_ALIASES = {
        'SRD 5.1': ['SRD 5.1', 'PHB', 'MM', 'DMG'],
        'SRD 5.2': ['SRD 5.2', 'XPHB', 'XMM', 'XDMG']
    };

    function sanitizeFilenamePart(str) {
        return String(str || '').replace(/[<>:"/\\|?*]/g, '_');
    }

    function generateRoomCode() {
        const bytes = new Uint8Array(8);
        if (global.crypto && typeof global.crypto.getRandomValues === 'function') {
            global.crypto.getRandomValues(bytes);
        } else {
            for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
        }
        let code = '';
        for (let i = 0; i < 8; i++) {
            code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
            if (i === 3) code += '-';
        }
        return code;
    }

    function detectCategoryAndEntries(rawJson) {
        if (!rawJson || typeof rawJson !== 'object') {
            return { category: 'bestiary', entryCount: 0, sourceCode: '' };
        }
        const keyMap = [
            ['monster', 'bestiary'],
            ['spell', 'spells'],
            ['item', 'items'],
            ['baseitem', 'items'],
            ['class', 'classes'],
            ['subclass', 'classes'],
            ['race', 'races'],
            ['feat', 'feats'],
            ['background', 'backgrounds'],
            ['optionalfeature', 'feats'],
            ['adventure', 'adventures'],
            ['adventureData', 'adventures'],
            ['table', 'tables']
        ];
        let detectedCategory = typeof rawJson.category === 'string' && rawJson.category ? rawJson.category : 'bestiary';
        let entryCount = Array.isArray(rawJson) ? rawJson.length : 0;
        if (!Array.isArray(rawJson)) {
            for (const [k, cat] of keyMap) {
                if (Array.isArray(rawJson[k]) && rawJson[k].length > 0) {
                    detectedCategory = cat;
                    entryCount = rawJson[k].length;
                    break;
                }
            }
            if (entryCount === 0 && Array.isArray(rawJson.entries)) {
                entryCount = rawJson.entries.length;
            }
        }
        let metaSrc = rawJson._meta?.sources?.[0]?.json || rawJson._meta?.sources?.[0]?.abbreviation || '';
        if (!metaSrc && rawJson._meta?.otherSources && typeof rawJson._meta.otherSources === 'object') {
            for (const catMap of Object.values(rawJson._meta.otherSources)) {
                if (catMap && typeof catMap === 'object') {
                    const firstVal = Object.values(catMap).find((v) => typeof v === 'string' && v.trim());
                    if (firstVal) {
                        metaSrc = firstVal;
                        break;
                    }
                }
            }
        }
        if (!metaSrc && !Array.isArray(rawJson)) {
            if (typeof rawJson.source === 'string' && rawJson.source.trim()) {
                metaSrc = rawJson.source;
            } else {
                for (const [k] of keyMap) {
                    if (Array.isArray(rawJson[k]) && rawJson[k][0]?.source) {
                        metaSrc = rawJson[k][0].source;
                        break;
                    }
                }
            }
        }
        return {
            category: detectedCategory,
            entryCount,
            sourceCode: String(metaSrc || '')
                .trim()
                .toUpperCase()
        };
    }

    const SOURCE_CATEGORIES = [
        { id: 'bestiary', name: 'Bestiary', icon: '🐉', description: 'Monsters, NPCs & Creatures' },
        { id: 'spells', name: 'Spells', icon: '✨', description: 'Arcane, Divine & Primal Magic' },
        { id: 'items', name: 'Items & Equipment', icon: '⚔️', description: 'Weapons, Armor & Magic Items' },
        { id: 'classes', name: 'Classes & Subclasses', icon: '🛡️', description: 'Core Classes, Subclasses & Kits' },
        { id: 'races', name: 'Races & Lineages', icon: '🧝', description: 'Player Species, Lineages & Heritages' },
        { id: 'feats', name: 'Feats & Traits', icon: '📜', description: 'Feats, Boons & Supernatural Gifts' },
        { id: 'backgrounds', name: 'Backgrounds', icon: '🎭', description: 'Origins, Backgrounds & Characteristics' },
        {
            id: 'adventures',
            name: 'Adventures & Modules',
            icon: '🗺️',
            description: 'Published Adventures, Encounters & Modules'
        },
        {
            id: 'tables',
            name: 'Rollable Tables & Decks',
            icon: '🎲',
            description: 'Random Tables, Generators & Card Decks'
        }
    ];

    let _idbPromise = null;
    function openIdb() {
        if (typeof indexedDB === 'undefined') {
            return Promise.resolve(null);
        }
        if (_idbPromise) return _idbPromise;
        _idbPromise = new Promise((resolve, reject) => {
            try {
                const req = indexedDB.open(IDB_NAME, 2);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(IDB_STORE)) {
                        db.createObjectStore(IDB_STORE);
                    }
                    if (!db.objectStoreNames.contains('assets')) {
                        db.createObjectStore('assets', { keyPath: 'id' });
                    }
                };
                req.onsuccess = () => {
                    const db = req.result;
                    db.onclose = () => {
                        _idbPromise = null;
                    };
                    db.onversionchange = () => {
                        db.close();
                        _idbPromise = null;
                    };
                    resolve(db);
                };
                req.onerror = () => {
                    _idbPromise = null;
                    const err = req.error;
                    reject(err instanceof Error ? err : new Error(String(err || 'Failed to open IndexedDB')));
                };
                req.onblocked = () => {
                    _idbPromise = null;
                    reject(new Error('IndexedDB open blocked by another connection'));
                };
            } catch (err) {
                _idbPromise = null;
                reject(err instanceof Error ? err : new Error(String(err || 'Failed to open IndexedDB')));
            }
        });
        return _idbPromise;
    }

    async function idbGet(key) {
        if (typeof indexedDB === 'undefined') return null;
        const db = await openIdb();
        if (!db || !db.objectStoreNames.contains(IDB_STORE)) {
            throw new Error(`IndexedDB store "${IDB_STORE}" is unavailable`);
        }
        return await new Promise((resolve, reject) => {
            try {
                const tx = db.transaction(IDB_STORE, 'readonly');
                const req = tx.objectStore(IDB_STORE).get(key);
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
                    _idbPromise = null;
                }
                reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB read failed')));
            }
        });
    }

    async function idbSet(key, val) {
        if (typeof indexedDB === 'undefined') return;
        const db = await openIdb();
        if (!db || !db.objectStoreNames.contains(IDB_STORE)) {
            throw new Error(`IndexedDB store "${IDB_STORE}" is unavailable`);
        }
        await new Promise((resolve, reject) => {
            try {
                const tx = db.transaction(IDB_STORE, 'readwrite');
                const req = tx.objectStore(IDB_STORE).put(val, key);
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
                    _idbPromise = null;
                }
                reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB write failed')));
            }
        });
    }

    function createDefaultCampaign(id = 'default', name = 'Default Campaign') {
        const defaultMapId = `map_${id}_default_${Date.now()}`;
        return {
            id,
            name,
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
            initiative: { combatants: [], currentRound: 1, activeTurnIndex: -1, isVisible: false },
            rollTables: { tables: [], assetTables: [], decks: [] },
            characters: {},
            description: '',
            allowedUsers: [],
            knownPlayers: [],
            updatedAt: Date.now()
        };
    }

    function mergeCampaignCollections(diskCamps, idbCamps, preferDisk = false) {
        const merged = { ...(diskCamps && typeof diskCamps === 'object' ? diskCamps : {}) };
        if (idbCamps && typeof idbCamps === 'object') {
            for (const [id, idbCamp] of Object.entries(idbCamps)) {
                if (!idbCamp || typeof idbCamp !== 'object') continue;
                const diskCamp = merged[id];
                if (!diskCamp) {
                    if (!preferDisk && Number(idbCamp.updatedAt || 0) > 0) {
                        merged[id] = idbCamp;
                    }
                    continue;
                }
                const idbTs = Number(idbCamp.updatedAt || 0);
                const diskTs = Number(diskCamp.updatedAt || 0);
                if (!preferDisk && idbTs > diskTs) {
                    merged[id] = idbCamp;
                }
            }
        }
        return Object.keys(merged).length ? merged : { default: createDefaultCampaign() };
    }

    function mergeChatLogs(diskChat, idbChat, preferDisk = false) {
        const safeDisk = diskChat && typeof diskChat === 'object' && !Array.isArray(diskChat) ? diskChat : {};
        const safeIdb = idbChat && typeof idbChat === 'object' && !Array.isArray(idbChat) ? idbChat : {};
        if (preferDisk) {
            const out = {};
            for (const [campId, list] of Object.entries(safeDisk)) {
                if (campId === '__proto__' || campId === 'constructor' || campId === 'prototype') continue;
                if (Array.isArray(list)) out[campId] = list.slice(-500);
            }
            return out;
        }
        const merged = {};
        const allIds = new Set([...Object.keys(safeDisk), ...Object.keys(safeIdb)]);
        for (const campId of allIds) {
            if (campId === '__proto__' || campId === 'constructor' || campId === 'prototype') continue;
            const diskList = Array.isArray(safeDisk[campId]) ? safeDisk[campId] : [];
            const idbList = Array.isArray(safeIdb[campId]) ? safeIdb[campId] : [];
            if (diskList.length === 0 && idbList.length === 0) {
                merged[campId] = [];
                continue;
            }
            const byKey = new Map();
            const addEntry = (entry, idx) => {
                if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
                const key = entry.id ? String(entry.id) : `ts_${entry.timestamp || 0}_${idx}`;
                byKey.set(key, entry);
            };
            diskList.forEach(addEntry);
            idbList.forEach(addEntry);
            const combined = Array.from(byKey.values());
            combined.sort((a, b) => Number(a?.timestamp || 0) - Number(b?.timestamp || 0));
            merged[campId] = combined.slice(-500);
        }
        return merged;
    }

    class StaticStorageDriver {
        constructor() {
            this.dirHandle = null;
            this.rememberedFolderName = '';
            this.needsFolderReconnect = false;
            this.hasFsAccess = typeof global.showDirectoryPicker === 'function';
            this.campaigns = {};
            this.chatLogs = {};
            this.sourcesConfig = {
                disabledSources: { global: [], campaigns: {} },
                customSources: [],
                uiState: { lastPreset: '2024-ruleset', lastScope: '', includePartnered: true, includeUA: true }
            };
            this.gmCredentials = { username: '', hasPassword: false };
            this.p2pRoomCode = this._loadRoomCode();
            this._initialized = false;
            this._syncChannel = null;
            this._setupSyncChannel();
        }

        _setupSyncChannel() {
            if (typeof global.BroadcastChannel !== 'function' || this._syncChannel) return;
            try {
                this._syncChannel = new global.BroadcastChannel(STATIC_SYNC_CHANNEL);
                this._syncChannel.onmessage = async (event) => {
                    const msg = event?.data;
                    if (!msg || msg.senderId === INSTANCE_ID) return;
                    if (msg.type === 'campaigns-updated' || msg.action === 'CAMPAIGN_UPDATED') {
                        const latest = await idbGet('campaigns');
                        if (latest && typeof latest === 'object') {
                            this.campaigns = mergeCampaignCollections(this.campaigns, latest, false);
                            if (this.dirHandle) {
                                await this._writeJsonToDir('campaigns.json', this.campaigns).catch(() => {});
                                await this._mirrorIdbAssetsToDir().catch(() => {});
                            }
                            if (
                                typeof global.dispatchEvent === 'function' &&
                                typeof global.CustomEvent === 'function'
                            ) {
                                global.dispatchEvent(new global.CustomEvent('forgedvtt:campaigns-updated'));
                            }
                        }
                    } else if (msg.type === 'chat-updated') {
                        const latestChat = await idbGet('chatLogs');
                        if (latestChat && typeof latestChat === 'object' && !Array.isArray(latestChat)) {
                            this.chatLogs = latestChat;
                            if (this.dirHandle) {
                                await this._writeJsonToDir('chat-log.json', this.chatLogs).catch(() => {});
                            }
                        }
                    }
                };
            } catch (_) {
                this._syncChannel = null;
            }
        }

        _loadRoomCode() {
            try {
                const saved = localStorage.getItem('forgedvtt_static_p2p_code');
                if (saved) return saved;
                const code = generateRoomCode();
                localStorage.setItem('forgedvtt_static_p2p_code', code);
                return code;
            } catch (_) {
                return generateRoomCode();
            }
        }

        async init() {
            if (this._initialized) return;
            this._initialized = true;

            // Try restoring remembered directory handle
            if (this.hasFsAccess) {
                try {
                    const savedHandle = await idbGet('fs_dir_handle');
                    if (savedHandle) {
                        this._savedDirHandle = savedHandle;
                        this.rememberedFolderName = savedHandle.name || '';
                        const perm = await savedHandle.queryPermission({ mode: 'readwrite' });
                        if (perm === 'granted') {
                            this.dirHandle = savedHandle;
                            this.needsFolderReconnect = false;
                        } else {
                            this.needsFolderReconnect = true;
                        }
                    }
                } catch (_) {}
            }

            await this.reloadAll();
        }

        getDataPathLabel() {
            if (this.dirHandle) {
                if (this.lastMediaSyncError) {
                    return `Local Folder: ${this.dirHandle.name} (Media sync warning: ${this.lastMediaSyncError})`;
                }
                const countText =
                    typeof this.syncedMediaCount === 'number'
                        ? ` (${this.syncedMediaCount} media file${this.syncedMediaCount === 1 ? '' : 's'} synced)`
                        : '';
                return `Local Folder: ${this.dirHandle.name}${countText}`;
            }
            if (this.needsFolderReconnect && this.rememberedFolderName) {
                return `Local Folder (${this.rememberedFolderName}) paused — Click "Reconnect" to restore access`;
            }
            if (this.hasFsAccess) {
                return 'Browser Storage (Click "Choose Folder" to link a PC folder)';
            }
            return 'Browser Storage (IndexedDB)';
        }

        async pickCampaignFolder() {
            if (!this.hasFsAccess) {
                return {
                    success: false,
                    canceled: true,
                    error: 'Your browser does not support folder picking. Use Chrome or Edge on desktop, or use Export/Import.'
                };
            }
            try {
                const handle = await global.showDirectoryPicker({ mode: 'readwrite' });
                this.dirHandle = handle;
                this.rememberedFolderName = handle.name || '';
                this.needsFolderReconnect = false;
                await idbSet('fs_dir_handle', handle);
                await this.reloadAll({ preferDisk: true });
                return { success: true, canceled: false, path: this.getDataPathLabel() };
            } catch (err) {
                if (err?.name === 'AbortError') return { canceled: true };
                return { success: false, canceled: true, error: err?.message || 'Could not open folder' };
            }
        }

        async reconnectRememberedFolder() {
            if (!this.hasFsAccess) return false;
            try {
                const savedHandle = this._savedDirHandle || (await idbGet('fs_dir_handle'));
                if (!savedHandle) return false;
                this._savedDirHandle = savedHandle;
                const perm = await savedHandle.requestPermission({ mode: 'readwrite' });
                if (perm === 'granted') {
                    this.dirHandle = savedHandle;
                    this.rememberedFolderName = savedHandle.name || '';
                    this.needsFolderReconnect = false;
                    await this.reloadAll({ preferDisk: true });
                    return true;
                }
            } catch (err) {
                console.warn('[Static Storage] Reconnect failed:', err);
            }
            return false;
        }

        async ensureFolderConnectionForImport() {
            if (this.dirHandle || !this.hasFsAccess) {
                return {
                    connected: Boolean(this.dirHandle),
                    storageLabel: this.getDataPathLabel(),
                    promptAccepted: false,
                    failedToConnect: false
                };
            }
            let promptAccepted = false;
            if (this.needsFolderReconnect) {
                const msg =
                    `Your linked Campaign Data Folder ("${this.rememberedFolderName || 'Local Folder'}") is paused for this browser session.\n\n` +
                    'Click OK to reconnect it so the imported campaign is saved to disk, or Cancel to save in Browser Storage (IndexedDB) only.';
                if (typeof global.confirm === 'function' && global.confirm(msg)) {
                    promptAccepted = true;
                    await this.reconnectRememberedFolder();
                }
            } else {
                const msg =
                    'No local Campaign Data Folder is currently linked.\n\n' +
                    'Click OK to choose a Campaign Data Folder on your PC, or Cancel to save in Browser Storage (IndexedDB) only.';
                if (typeof global.confirm === 'function' && global.confirm(msg)) {
                    promptAccepted = true;
                    await this.pickCampaignFolder();
                }
            }
            const failedToConnect = promptAccepted && !this.dirHandle;
            if (failedToConnect && typeof global.alert === 'function') {
                global.alert(
                    'Could not connect your local Campaign Data Folder (permission denied, expired browser gesture, or canceled).\n\n' +
                        'Your data will be saved to Browser Storage (IndexedDB) only. You can link your folder anytime via "Change Folder...".'
                );
            }
            return {
                connected: Boolean(this.dirHandle),
                storageLabel: this.getDataPathLabel(),
                promptAccepted,
                failedToConnect
            };
        }

        async _readJsonFromDirSafe(fileName) {
            if (!this.dirHandle) return { exists: false, corrupted: false, data: null };
            try {
                const fileHandle = await this.dirHandle.getFileHandle(fileName);
                const file = await fileHandle.getFile();
                return { exists: true, corrupted: false, data: JSON.parse(await file.text()) };
            } catch (err) {
                if (err?.name === 'NotFoundError') {
                    return { exists: false, corrupted: false, data: null };
                }
                return { exists: true, corrupted: true, error: err, data: null };
            }
        }

        async _readJsonFromDir(fileName) {
            const res = await this._readJsonFromDirSafe(fileName);
            return res.data;
        }

        async _writeJsonToDir(fileName, data) {
            if (!this.dirHandle) return;
            const fileHandle = await this.dirHandle.getFileHandle(fileName, { create: true });
            const writable = await fileHandle.createWritable();
            await writable.write(JSON.stringify(data, null, 2));
            await writable.close();
        }

        _isValidCampaignCollection(coll) {
            if (!coll || typeof coll !== 'object' || Array.isArray(coll)) return false;
            for (const [k, v] of Object.entries(coll)) {
                if (!k || !v || typeof v !== 'object' || Array.isArray(v)) return false;
                if (v.maps !== undefined && (!v.maps || typeof v.maps !== 'object' || Array.isArray(v.maps))) {
                    return false;
                }
            }
            return true;
        }

        async _readIdbCampaignsSafe() {
            const primary = await idbGet('campaigns');
            if (primary !== null) {
                if (this._isValidCampaignCollection(primary)) return primary;
                const backup = await idbGet('campaigns_backup');
                if (this._isValidCampaignCollection(backup)) return backup;
                throw new Error('Stored browser campaign data is corrupted.');
            }
            return null;
        }

        async reloadAll({ preferDisk = false } = {}) {
            this.gmCredentials = { username: '', hasPassword: false };
            this.sourcesConfig = {
                disabledSources: { global: [], campaigns: {} },
                customSources: [],
                uiState: { lastPreset: '2024-ruleset', lastScope: '', includePartnered: true, includeUA: true }
            };

            if (this.dirHandle) {
                const diskRes = await this._readJsonFromDirSafe('campaigns.json');
                let diskCamps = diskRes.data;
                if (diskRes.corrupted || (diskCamps !== null && !this._isValidCampaignCollection(diskCamps))) {
                    console.warn('[Static Storage] campaigns.json appears corrupted; checking campaigns.json.bak...');
                    const bakRes = await this._readJsonFromDirSafe('campaigns.json.bak');
                    if (bakRes.data && this._isValidCampaignCollection(bakRes.data)) {
                        diskCamps = bakRes.data;
                    } else {
                        diskCamps = null;
                    }
                }
                const idbCamps = await this._readIdbCampaignsSafe();
                if (diskCamps && typeof diskCamps === 'object') {
                    this.campaigns = mergeCampaignCollections(diskCamps, idbCamps, preferDisk);
                    if (!preferDisk && JSON.stringify(this.campaigns) !== JSON.stringify(diskCamps)) {
                        await this._writeJsonToDir('campaigns.json', this.campaigns);
                    }
                } else if (idbCamps && typeof idbCamps === 'object' && Object.keys(idbCamps).length) {
                    this.campaigns = idbCamps;
                    if (!diskRes.corrupted) {
                        await this._writeJsonToDir('campaigns.json', this.campaigns);
                    }
                } else if (!diskRes.exists) {
                    this.campaigns = { default: createDefaultCampaign() };
                    await this._writeJsonToDir('campaigns.json', this.campaigns);
                } else {
                    throw new Error('Existing campaigns.json is corrupted and no valid backup was found.');
                }

                const diskChat = await this._readJsonFromDir('chat-log.json');
                const idbChat = await idbGet('chatLogs');
                this.chatLogs = mergeChatLogs(diskChat, idbChat, preferDisk);
                if (!preferDisk && JSON.stringify(this.chatLogs) !== JSON.stringify(diskChat || {})) {
                    await this._writeJsonToDir('chat-log.json', this.chatLogs).catch(() => {});
                }
                const diskSrc = await this._readJsonFromDir('sources-config.json');
                if (diskSrc && typeof diskSrc === 'object') {
                    this.sourcesConfig = { ...this.sourcesConfig, ...diskSrc };
                }
                const diskCreds = await this._readJsonFromDir('gm-credentials.json');
                if (diskCreds && typeof diskCreds === 'object' && diskCreds.username) {
                    this.gmCredentials = diskCreds;
                }
                // Mirror to IndexedDB so /play tab on same origin can read active campaign immediately
                await idbSet('campaigns', this.campaigns);
                await idbSet('campaigns_backup', this.campaigns).catch(() => {});
                await idbSet('chatLogs', this.chatLogs);
                await idbSet('sourcesConfig', this.sourcesConfig);
                await idbSet('gmCredentials', this.gmCredentials);
                this.lastMediaSyncError = null;
                await this._syncAssetsWithDir().catch((err) => {
                    console.warn('[Static Storage] Media sync error:', err);
                    this.lastMediaSyncError = err?.message || 'IndexedDB sync failed';
                });
            } else {
                const idbCamps = await this._readIdbCampaignsSafe();
                this.campaigns =
                    idbCamps && typeof idbCamps === 'object' && Object.keys(idbCamps).length
                        ? idbCamps
                        : { default: createDefaultCampaign() };
                this.chatLogs = (await idbGet('chatLogs')) || {};
                const idbSrc = await idbGet('sourcesConfig');
                if (idbSrc) this.sourcesConfig = { ...this.sourcesConfig, ...idbSrc };
                const idbCreds = await idbGet('gmCredentials');
                if (idbCreds && idbCreds.username) this.gmCredentials = idbCreds;
            }
            this._syncDisabledSourcesCache();
            this._syncGmCredentialsCache();
        }

        _syncGmCredentialsCache() {
            try {
                if (this.gmCredentials && this.gmCredentials.username) {
                    localStorage.setItem('forgedvtt_static_gm_creds', JSON.stringify(this.gmCredentials));
                } else {
                    localStorage.removeItem('forgedvtt_static_gm_creds');
                }
            } catch (_) {}
        }

        _syncDisabledSourcesCache() {
            try {
                localStorage.setItem(
                    'forgedvtt_static_disabled_sources',
                    JSON.stringify(this.sourcesConfig.disabledSources?.global || [])
                );
                localStorage.setItem(
                    'forgedvtt_static_campaign_sources',
                    JSON.stringify(this.sourcesConfig.disabledSources?.campaigns || {})
                );
            } catch (_) {}
        }

        async _saveCampaigns() {
            if (!this._isValidCampaignCollection(this.campaigns) || Object.keys(this.campaigns).length === 0) {
                throw new Error('Refusing to save empty or invalid campaign collection.');
            }
            const now = Date.now();
            for (const c of Object.values(this.campaigns || {})) {
                if (c && typeof c === 'object' && !c.updatedAt) c.updatedAt = now;
            }
            await idbSet('campaigns', this.campaigns);
            await idbSet('campaigns_backup', this.campaigns).catch(() => {});
            if (this.dirHandle) {
                const prevDisk = await this._readJsonFromDirSafe('campaigns.json');
                if (prevDisk.data && this._isValidCampaignCollection(prevDisk.data)) {
                    await this._writeJsonToDir('campaigns.json.bak', prevDisk.data).catch(() => {});
                }
                await this._writeJsonToDir('campaigns.json', this.campaigns);
                await this._mirrorIdbAssetsToDir().catch(() => {});
            }
            if (this._syncChannel) {
                try {
                    this._syncChannel.postMessage({ type: 'campaigns-updated', senderId: INSTANCE_ID });
                } catch (_) {}
            }
        }

        async _saveChatLogs() {
            if (!this.chatLogs || typeof this.chatLogs !== 'object' || Array.isArray(this.chatLogs)) {
                this.chatLogs = {};
            }
            await idbSet('chatLogs', this.chatLogs);
            if (this.dirHandle) {
                await this._writeJsonToDir('chat-log.json', this.chatLogs).catch(() => {});
            }
            if (this._syncChannel) {
                try {
                    this._syncChannel.postMessage({ type: 'chat-updated', senderId: INSTANCE_ID });
                } catch (_) {}
            }
        }

        async _saveSourcesConfig() {
            this._syncDisabledSourcesCache();
            await idbSet('sourcesConfig', this.sourcesConfig);
            if (this.dirHandle) {
                await this._writeJsonToDir('sources-config.json', this.sourcesConfig);
            }
            if (this._syncChannel) {
                try {
                    this._syncChannel.postMessage({ type: 'sources-updated', senderId: INSTANCE_ID });
                } catch (_) {}
            }
        }

        async _openAssetIdb() {
            return await new Promise((resolve) => {
                if (typeof indexedDB === 'undefined') return resolve(null);
                const req = indexedDB.open(IDB_NAME, 2);
                req.onupgradeneeded = () => {
                    const db = req.result;
                    if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
                    if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
                };
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => resolve(null);
            });
        }

        async _mirrorIdbAssetsToDir() {
            if (!this.dirHandle) return;
            const db = await this._openAssetIdb();
            if (!db || !db.objectStoreNames.contains('assets')) return;
            const records = await new Promise((resolve) => {
                const tx = db.transaction('assets', 'readonly');
                const req = tx.objectStore('assets').getAll();
                req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
                req.onerror = () => resolve([]);
            });
            if (!records.length) return;
            const assetsDir = await this.dirHandle.getDirectoryHandle('assets', { create: true });
            const manifest = {};
            for (const rec of records) {
                if (!rec?.id || !rec.blob || String(rec.id).startsWith('local:')) continue;
                manifest[rec.id] = {
                    id: rec.id,
                    name: rec.name || rec.id,
                    path: rec.path || rec.name || rec.id,
                    folderPath: rec.folderPath || '',
                    mimeType: rec.mimeType || rec.blob.type || 'application/octet-stream',
                    createdAt: rec.createdAt || Date.now()
                };
                try {
                    await assetsDir.getFileHandle(rec.id);
                } catch (_) {
                    const fh = await assetsDir.getFileHandle(rec.id, { create: true });
                    const wr = await fh.createWritable();
                    await wr.write(rec.blob);
                    await wr.close();
                }
            }
            const mfh = await assetsDir.getFileHandle('manifest.json', { create: true });
            const mwr = await mfh.createWritable();
            await mwr.write(JSON.stringify(manifest, null, 2));
            await mwr.close();
        }

        async _syncAssetsWithDir() {
            if (!this.dirHandle) return;

            const walkDirFiles = async (dirHandle, prefix = '') => {
                const out = [];
                for await (const [name, handle] of dirHandle.entries()) {
                    const rel = prefix ? `${prefix}/${name}` : name;
                    if (handle.kind === 'directory') {
                        out.push(...(await walkDirFiles(handle, rel)));
                    } else if (handle.kind === 'file') {
                        out.push({ name, rel });
                    }
                }
                return out;
            };

            const insertTreeNode = (root, relPath, url) => {
                const parts = String(relPath).split('/').filter(Boolean);
                if (!parts.length) return;
                let cur = root;
                let built = '';
                for (let i = 0; i < parts.length - 1; i++) {
                    const part = parts[i];
                    built = built ? `${built}/${part}` : part;
                    if (!Array.isArray(cur.children)) cur.children = [];
                    let folder = cur.children.find((c) => c && c.type === 'folder' && c.name === part);
                    if (!folder) {
                        folder = { name: part, path: built, type: 'folder', children: [] };
                        cur.children.push(folder);
                    }
                    cur = folder;
                }
                const fileName = parts[parts.length - 1];
                if (!Array.isArray(cur.children)) cur.children = [];
                if (!cur.children.some((c) => c && c.path === relPath)) {
                    cur.children.push({ id: `local:${url}`, name: fileName, path: relPath, type: 'file', url });
                }
            };

            const tree = (await idbGet('assetTree')) || { name: 'Root', path: '', type: 'folder', children: [] };
            let syncedCount = 0;

            const indexAssetsSubdir = async (assetsDir, urlPrefix = '/assets') => {
                let manifest = {};
                try {
                    const mfh = await assetsDir.getFileHandle('manifest.json');
                    const mfile = await mfh.getFile();
                    manifest = JSON.parse(await mfile.text());
                } catch (_) {}

                const assetFiles = await walkDirFiles(assetsDir);
                for (const { name, rel } of assetFiles) {
                    if (rel === 'manifest.json') continue;
                    const isStaticAssetId = !rel.includes('/') && (Boolean(manifest[name]) || /^asset_\d+_/.test(name));
                    if (isStaticAssetId) {
                        const meta = manifest[name] || {};
                        const urlPath = `forgedvtt-asset://${name}`;
                        insertTreeNode(tree, meta.path || meta.name || name, urlPath);
                    } else {
                        const urlPath = `${urlPrefix}/${rel}`;
                        insertTreeNode(tree, rel, urlPath);
                    }
                    syncedCount++;
                }
            };

            const indexUploadsSubdir = async (uploadsDir, urlPrefix = '/vtt-uploads', treePrefix = 'uploads') => {
                const uploadFiles = await walkDirFiles(uploadsDir);
                for (const { rel } of uploadFiles) {
                    const urlPath = `${urlPrefix}/${rel}`;
                    insertTreeNode(tree, `${treePrefix}/${rel}`, urlPath);
                    syncedCount++;
                }
            };

            // 1. Index top-level assets/ & uploads/ without copying GBs into IndexedDB
            try {
                const assetsDir = await this.dirHandle.getDirectoryHandle('assets', { create: false });
                await indexAssetsSubdir(assetsDir, '/assets');
            } catch (_) {}

            try {
                const uploadsDir = await this.dirHandle.getDirectoryHandle('uploads', { create: false });
                await indexUploadsSubdir(uploadsDir, '/vtt-uploads', 'uploads');
            } catch (_) {}

            // 2. Index per-campaign campaigns/<id>/uploads/ & campaigns/<id>/assets/
            try {
                const campaignsDir = await this.dirHandle.getDirectoryHandle('campaigns', { create: false });
                for await (const [campId, campHandle] of campaignsDir.entries()) {
                    if (campHandle.kind !== 'directory') continue;
                    try {
                        const campUploads = await campHandle.getDirectoryHandle('uploads', { create: false });
                        await indexUploadsSubdir(
                            campUploads,
                            `/assets/campaigns/${campId}/uploads`,
                            `campaigns/${campId}/uploads`
                        );
                    } catch (_) {}
                    try {
                        const campAssets = await campHandle.getDirectoryHandle('assets', { create: false });
                        await indexAssetsSubdir(campAssets, `/assets/campaigns/${campId}/assets`);
                    } catch (_) {}
                }
            } catch (_) {}

            this.syncedMediaCount = syncedCount;
            await idbSet('assetTree', tree);
            await this._mirrorIdbAssetsToDir().catch(() => {});
        }

        async getAllSources(campaignId = null) {
            const disabledGlobal = new Set(this.sourcesConfig.disabledSources?.global || []);
            const campOverrides = campaignId ? this.sourcesConfig.disabledSources?.campaigns?.[campaignId] : null;
            const disabledCamp = Array.isArray(campOverrides) ? new Set(campOverrides) : null;
            const activeDisabled = disabledCamp || disabledGlobal;
            const isSrdEnabled = (srdCode, catId) => {
                if (activeDisabled.has(srdCode)) return false;
                const catPrimary =
                    srdCode === 'SRD 5.1'
                        ? catId === 'bestiary'
                            ? 'MM'
                            : catId === 'items'
                              ? 'DMG'
                              : 'PHB'
                        : catId === 'bestiary'
                          ? 'XMM'
                          : catId === 'items'
                            ? 'XDMG'
                            : 'XPHB';
                return !activeDisabled.has(catPrimary);
            };
            const isEnabled = (code) => !activeDisabled.has(code);

            const builtinCategories = SOURCE_CATEGORIES.map((cat) => {
                const builtins = [
                    {
                        code: 'SRD 5.1',
                        name: 'D&D 5e SRD 5.1 (2014)',
                        category: cat.id,
                        edition: '2014',
                        isBuiltin: true,
                        isCustom: false,
                        enabled: isSrdEnabled('SRD 5.1', cat.id)
                    },
                    {
                        code: 'SRD 5.2',
                        name: 'D&D 5e SRD 5.2 (2024)',
                        category: cat.id,
                        edition: '2024',
                        isBuiltin: true,
                        isCustom: false,
                        enabled: isSrdEnabled('SRD 5.2', cat.id)
                    }
                ];
                const customForCat = (this.sourcesConfig.customSources || [])
                    .filter((s) => s.category === cat.id)
                    .map((s) => ({
                        ...s,
                        isBuiltin: false,
                        isCustom: true,
                        enabled: isEnabled(s.code)
                    }));
                return {
                    ...cat,
                    sources: [...builtins, ...customForCat]
                };
            });

            const flatSources = builtinCategories.flatMap((c) => c.sources);
            return {
                success: true,
                categories: builtinCategories,
                sources: flatSources,
                uiState: this.sourcesConfig.uiState,
                hasCampaignOverride: Boolean(campOverrides),
                isCampaignScoped: Boolean(campaignId),
                campaignOverrideCount: Array.isArray(campOverrides) ? campOverrides.length : 0
            };
        }

        async toggleSource(code, enabled, campaignId = null) {
            if (!this.sourcesConfig.disabledSources) {
                this.sourcesConfig.disabledSources = { global: [], campaigns: {} };
            }
            const targetList = campaignId
                ? (this.sourcesConfig.disabledSources.campaigns[campaignId] =
                      this.sourcesConfig.disabledSources.campaigns[campaignId] || [])
                : this.sourcesConfig.disabledSources.global;

            const idx = targetList.indexOf(code);
            if (enabled && idx !== -1) targetList.splice(idx, 1);
            if (!enabled && idx === -1) targetList.push(code);

            // Clean or sync Desktop-equivalent aliases when toggling SRD 5.1 / 5.2
            const aliases = SRD_CODE_ALIASES[code];
            if (aliases && enabled) {
                for (const alias of aliases) {
                    const aIdx = targetList.indexOf(alias);
                    if (aIdx !== -1) targetList.splice(aIdx, 1);
                }
            }

            await this._saveSourcesConfig();
            return { success: true };
        }

        async setGmCredentials({ username, password, clearPassword }) {
            const cleanUser = (username || '').trim();
            if (!cleanUser) return { success: false, error: 'Username cannot be empty.' };

            let salt = this.gmCredentials?.salt || '';
            let sha256Hash = this.gmCredentials?.sha256Hash || '';
            let pbkdf2Hash = this.gmCredentials?.pbkdf2Hash || '';
            let hashAlgo = this.gmCredentials?.hashAlgo || '';
            let hasPassword = Boolean(this.gmCredentials?.hasPassword);

            if (clearPassword) {
                salt = '';
                sha256Hash = '';
                pbkdf2Hash = '';
                hashAlgo = '';
                hasPassword = false;
            } else if (password && String(password).trim() !== '') {
                const bytes = new Uint8Array(16);
                global.crypto.getRandomValues(bytes);
                salt = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
                const keyMaterial = await global.crypto.subtle.importKey(
                    'raw',
                    new TextEncoder().encode(String(password)),
                    'PBKDF2',
                    false,
                    ['deriveBits']
                );
                const bits = await global.crypto.subtle.deriveBits(
                    {
                        name: 'PBKDF2',
                        salt: new TextEncoder().encode(salt),
                        iterations: 600000,
                        hash: 'SHA-256'
                    },
                    keyMaterial,
                    256
                );
                pbkdf2Hash = Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
                hashAlgo = 'pbkdf2-sha256-600k';
                sha256Hash = '';
                hasPassword = true;
            }

            this.gmCredentials = {
                username: cleanUser,
                salt,
                pbkdf2Hash,
                hashAlgo,
                iterations: hashAlgo === 'pbkdf2-sha256-600k' ? 600000 : 100000,
                sha256Hash,
                hasPassword
            };
            await idbSet('gmCredentials', this.gmCredentials);
            if (this.dirHandle) {
                await this._writeJsonToDir('gm-credentials.json', this.gmCredentials);
            }
            try {
                localStorage.setItem('forgedvtt_static_gm_creds', JSON.stringify(this.gmCredentials));
            } catch (_) {}
            return { success: true, username: cleanUser, hasPassword };
        }

        exportGranular({ campaignId, entityType, entityId, batch = false }) {
            const camp = this.campaigns[campaignId];
            if (!camp) return { success: false, error: 'Campaign not found' };

            const readTables = () => {
                const rt = camp.rollTables || {};
                return (Array.isArray(rt.tables) && rt.tables.length ? rt.tables : rt.customTables) || [];
            };
            const readDecks = () => {
                const rt = camp.rollTables || {};
                return (Array.isArray(rt.decks) && rt.decks.length ? rt.decks : rt.cardDecks) || [];
            };
            const readAssetTables = () => camp.rollTables?.assetTables || camp.assetTables || [];

            if (batch) {
                let items = [];
                if (entityType === 'map') {
                    items = Object.values(camp.maps || {});
                } else if (entityType === 'player') {
                    items = Object.values(camp.characters || {}).filter(
                        (c) => !c?.isCompanion && !c?.isCustomNpc && c?.type !== 'npc'
                    );
                } else if (entityType === 'companion') {
                    items = Object.values(camp.characters || {}).filter((c) => c?.isCompanion);
                } else if (entityType === 'customNpc') {
                    items = Object.values(camp.characters || {}).filter((c) => c?.isCustomNpc || c?.type === 'npc');
                } else if (entityType === 'tablesAndDecks') {
                    const seen = new Set();
                    for (const entry of [...readTables(), ...readAssetTables(), ...readDecks()]) {
                        const key = entry?.id || entry?.name;
                        if (key && seen.has(key)) continue;
                        if (key) seen.add(key);
                        items.push(entry);
                    }
                }
                if (!items.length) return { success: false, error: 'No items found to export' };
                const fileName = `${camp.id}-${entityType}-batch.json`;
                return {
                    success: true,
                    count: items.length,
                    fileName,
                    filePath: fileName,
                    content: JSON.stringify({ format: 'forgedvtt-batch-v1', entityType, items }, null, 2)
                };
            }

            let entity = null;
            if (entityType === 'map') entity = camp.maps?.[entityId];
            else if (['player', 'companion', 'customNpc', 'npc', 'character'].includes(entityType)) {
                entity = camp.characters?.[entityId];
            } else if (entityType === 'table') {
                entity =
                    readTables().find((t) => t.id === entityId) || readAssetTables().find((t) => t.id === entityId);
            } else if (entityType === 'deck') {
                entity = readDecks().find((d) => d.id === entityId);
            }
            if (!entity) return { success: false, error: 'Entity not found' };
            const safe = (entity.name || entityId || 'entity').replace(/[^a-zA-Z0-9_-]/g, '_');
            const fileName = `${safe}.json`;
            return {
                success: true,
                count: 1,
                fileName,
                filePath: fileName,
                content: JSON.stringify({ format: 'forgedvtt-entity-v1', entityType, entity }, null, 2)
            };
        }

        _importSingleEntity(camp, campaignId, entityType, rawItem) {
            if (!rawItem || typeof rawItem !== 'object') return false;
            const item = JSON.parse(
                JSON.stringify(rawItem, (k, v) =>
                    k === '__proto__' || k === 'constructor' || k === 'prototype' ? undefined : v
                )
            );
            camp.maps = camp.maps || {};
            camp.characters = camp.characters || {};
            camp.rollTables = camp.rollTables || { tables: [], assetTables: [], decks: [] };
            if (!Array.isArray(camp.rollTables.tables)) {
                camp.rollTables.tables = Array.isArray(camp.rollTables.customTables)
                    ? [...camp.rollTables.customTables]
                    : [];
            }
            if (!Array.isArray(camp.rollTables.assetTables)) {
                camp.rollTables.assetTables = Array.isArray(camp.assetTables) ? [...camp.assetTables] : [];
            }
            if (!Array.isArray(camp.rollTables.decks)) {
                camp.rollTables.decks = Array.isArray(camp.rollTables.cardDecks) ? [...camp.rollTables.cardDecks] : [];
            }

            const isDeck = entityType === 'deck' || (Array.isArray(item.cards) && !item.grid);
            const isAssetTable = entityType === 'assetTable' || (Array.isArray(item.sides) && !item.grid);
            const isTable =
                entityType === 'table' ||
                (entityType === 'tablesAndDecks' && (Array.isArray(item.rows) || item.dice)) ||
                (Array.isArray(item.rows) && !item.grid && !item.stats && !item.classes);

            if (isDeck) {
                const deckId = item.id || `deck_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                const nextDeck = { ...item, id: deckId };
                camp.rollTables.decks = camp.rollTables.decks.filter((d) => d.id !== deckId);
                camp.rollTables.decks.push(nextDeck);
                return true;
            }
            if (isAssetTable) {
                const tableId = item.id || `atable_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                const nextTable = { ...item, id: tableId };
                camp.rollTables.assetTables = camp.rollTables.assetTables.filter((t) => t.id !== tableId);
                camp.rollTables.assetTables.push(nextTable);
                return true;
            }
            if (isTable) {
                const tableId = item.id || `table_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                const nextTable = { ...item, id: tableId };
                camp.rollTables.tables = camp.rollTables.tables.filter((t) => t.id !== tableId);
                camp.rollTables.tables.push(nextTable);
                return true;
            }
            if (entityType === 'map' || item.grid || item.tokens !== undefined) {
                const mapId = `map_${campaignId}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
                camp.maps[mapId] = { ...item, id: mapId };
                return true;
            }

            const charId = `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const charData = { ...item, id: charId };
            if (entityType === 'companion' && charData.isCompanion === undefined) charData.isCompanion = true;
            if ((entityType === 'customNpc' || entityType === 'npc') && charData.isCustomNpc === undefined) {
                charData.isCustomNpc = true;
            }
            camp.characters[charId] = charData;
            return true;
        }

        async importGranular({ campaignId, entityType, entity, entities }) {
            const camp = this.campaigns[campaignId];
            const items = Array.isArray(entities) ? entities : entity ? [entity] : [];
            if (!camp || !items.length) return { success: false, error: 'Invalid campaign or entity' };

            let count = 0;
            for (const item of items) {
                if (this._importSingleEntity(camp, campaignId, entityType, item)) {
                    count++;
                }
            }
            if (!count) return { success: false, error: 'No valid items found to import' };
            camp.updatedAt = Date.now();
            await this._saveCampaigns();
            return { success: true, count, campaign: camp };
        }

        async deleteEntity({ campaignId, entityId }) {
            const camp = this.campaigns[campaignId];
            if (!camp) return { success: false, error: 'Campaign not found' };
            if (camp.maps?.[entityId]) {
                if (Object.keys(camp.maps).length <= 1) {
                    return { success: false, error: 'Cannot delete the only map in the campaign.' };
                }
                delete camp.maps[entityId];
                if (camp.activeMapId === entityId) camp.activeMapId = Object.keys(camp.maps)[0];
                if (camp.activeGMMapId === entityId) camp.activeGMMapId = camp.activeMapId;
            } else if (camp.characters?.[entityId]) {
                delete camp.characters[entityId];
            } else {
                if (camp.rollTables) {
                    for (const k of ['tables', 'customTables', 'assetTables', 'decks', 'cardDecks']) {
                        if (Array.isArray(camp.rollTables[k])) {
                            camp.rollTables[k] = camp.rollTables[k].filter((x) => x.id !== entityId);
                        }
                    }
                }
                if (Array.isArray(camp.assetTables)) {
                    camp.assetTables = camp.assetTables.filter((x) => x.id !== entityId);
                }
            }
            camp.updatedAt = Date.now();
            await this._saveCampaigns();
            return { success: true, deletedId: entityId };
        }

        async batchToggle({ codes = [], enabled, campaignId = null }) {
            for (const c of codes) await this.toggleSource(c, enabled, campaignId);
            return { success: true, count: codes.length };
        }

        async togglePartnered({ enabled, campaignId = null }) {
            this.sourcesConfig.uiState.includePartnered = Boolean(enabled);
            await this._saveSourcesConfig();
            return { success: true, campaignId };
        }

        async toggleUA({ enabled, campaignId = null }) {
            this.sourcesConfig.uiState.includeUA = Boolean(enabled);
            await this._saveSourcesConfig();
            return { success: true, campaignId };
        }

        async saveUiState(uiState = {}) {
            this.sourcesConfig.uiState = { ...this.sourcesConfig.uiState, ...uiState };
            await this._saveSourcesConfig();
            return { success: true };
        }

        async applyPreset({ preset, campaignId = null }) {
            const customSources = this.sourcesConfig.customSources || [];
            const setEnabledForAll = async (isEnabledFn) => {
                await this.toggleSource(
                    'SRD 5.1',
                    Boolean(isEnabledFn({ code: 'SRD 5.1', edition: '2014' })),
                    campaignId
                );
                await this.toggleSource(
                    'SRD 5.2',
                    Boolean(isEnabledFn({ code: 'SRD 5.2', edition: '2024' })),
                    campaignId
                );
                const seen = new Set(['SRD 5.1', 'SRD 5.2']);
                for (const src of customSources) {
                    if (!src?.code || seen.has(src.code)) continue;
                    seen.add(src.code);
                    await this.toggleSource(src.code, Boolean(isEnabledFn(src)), campaignId);
                }
            };

            switch (preset) {
                case '2024-ruleset':
                    await setEnabledForAll((s) => s.code !== 'SRD 5.1' && s.edition !== '2014');
                    break;
                case '2014-classic':
                    await setEnabledForAll((s) => s.code !== 'SRD 5.2' && s.edition !== '2024');
                    break;
                case 'core-only':
                case 'all-official':
                    await setEnabledForAll((s) => s.code === 'SRD 5.1' || s.code === 'SRD 5.2');
                    break;
                case 'everything':
                    await setEnabledForAll(() => true);
                    break;
                case 'disable-all':
                    await setEnabledForAll(() => false);
                    break;
                default:
                    return { success: false, error: `Unknown preset '${preset}'` };
            }

            this.sourcesConfig.uiState.lastPreset = preset;
            await this._saveSourcesConfig();
            return { success: true };
        }

        async resetCampaignSources(campaignId) {
            if (campaignId && this.sourcesConfig.disabledSources?.campaigns) {
                delete this.sourcesConfig.disabledSources.campaigns[campaignId];
                await this._saveSourcesConfig();
            }
            return { success: true };
        }

        getSourceDetails({ category, code }) {
            const found = (this.sourcesConfig.customSources || []).find(
                (s) => s.code === code && (!category || s.category === category)
            );
            if (found) {
                const rawJson =
                    typeof found.rawJson === 'string' ? found.rawJson : JSON.stringify(found.data || {}, null, 2);
                return {
                    success: true,
                    source: { ...found, isCustom: true, isBuiltin: false, filePath: 'Browser Storage' },
                    rawJson,
                    data: found.data || {}
                };
            }
            return {
                success: true,
                source: {
                    code,
                    category: category || 'bestiary',
                    isBuiltin: true,
                    isCustom: false,
                    filePath: 'SRD Compendium'
                },
                rawJson: '{}',
                data: {}
            };
        }

        async saveSourceDetails(data) {
            const list = this.sourcesConfig.customSources || (this.sourcesConfig.customSources = []);
            const idx = list.findIndex((s) => s.code === data.code && s.category === data.category);
            let parsedData = data.data;
            if (!parsedData && typeof data.rawJson === 'string') {
                try {
                    parsedData = JSON.parse(data.rawJson);
                } catch (_) {}
            }
            const existing = idx !== -1 ? list[idx] : null;
            const nextImageBaseUrl =
                data.imageBaseUrl !== undefined ? String(data.imageBaseUrl || '').trim() : existing?.imageBaseUrl;
            const imageBaseChanged =
                existing && data.imageBaseUrl !== undefined && nextImageBaseUrl !== String(existing.imageBaseUrl || '');
            const nextEntry = {
                ...data,
                ...(data.imageBaseUrl !== undefined ? { imageBaseUrl: nextImageBaseUrl } : {}),
                ...(imageBaseChanged && data.stripImgPrefix === undefined ? { stripImgPrefix: false } : {}),
                ...(parsedData ? { data: parsedData } : {}),
                isCustom: true,
                isBuiltin: false
            };
            if (idx !== -1) list[idx] = { ...list[idx], ...nextEntry };
            else list.push(nextEntry);
            await this._saveSourcesConfig();
            return { success: true };
        }

        async createCustomSource({
            category,
            code,
            name,
            author,
            license,
            licenseUrl,
            attribution,
            description,
            imageBaseUrl,
            stripImgPrefix = false,
            data,
            overwrite = false
        }) {
            const list = this.sourcesConfig.customSources || (this.sourcesConfig.customSources = []);
            const existingIdx = list.findIndex((s) => s.code === code && s.category === category);
            if (existingIdx !== -1 && !overwrite) {
                return {
                    success: false,
                    conflict: true,
                    code,
                    category,
                    error: `Source "${code}" already exists.`
                };
            }
            const created = {
                category,
                code,
                name: name || code,
                author: author || '',
                license: license || '',
                licenseUrl: licenseUrl || '',
                attribution: attribution || '',
                description: description || '',
                ...(imageBaseUrl ? { imageBaseUrl: String(imageBaseUrl).trim() } : {}),
                ...(stripImgPrefix ? { stripImgPrefix: true } : {}),
                data: data && typeof data === 'object' ? data : {},
                isCustom: true,
                isBuiltin: false
            };
            if (existingIdx !== -1) {
                list[existingIdx] = created;
            } else {
                list.push(created);
            }
            await this._saveSourcesConfig();
            return { success: true, source: created };
        }

        async deleteCustomSource({ category, code }) {
            this.sourcesConfig.customSources = (this.sourcesConfig.customSources || []).filter(
                (s) => !(s.code === code && s.category === category)
            );
            await this._saveSourcesConfig();
            return { success: true };
        }

        async addDatabaseFile({ category, fileName, content, metadata = {}, overwrite = false }) {
            let parsed;
            try {
                parsed = typeof content === 'string' ? JSON.parse(content) : content;
            } catch (err) {
                return { success: false, error: `Invalid JSON: ${err.message}` };
            }
            const detected = detectCategoryAndEntries(parsed);
            const resolvedCategory = category || detected.category || 'bestiary';
            const rawCode = (metadata.code || detected.sourceCode || fileName || 'custom').replace(/\.json$/i, '');
            const code = sanitizeFilenamePart(rawCode).toUpperCase() || 'CUSTOM';
            return await this.createCustomSource({
                category: resolvedCategory,
                code,
                name: metadata.name || code,
                author: metadata.author || '',
                license: metadata.license || '',
                licenseUrl: metadata.licenseUrl || '',
                attribution: metadata.attribution || '',
                imageBaseUrl: metadata.imageBaseUrl || '',
                stripImgPrefix: Boolean(metadata.stripImgPrefix),
                data: parsed,
                overwrite
            });
        }

        async storeLocalAssetFile(relPath, blob, mimeType = 'image/webp') {
            const cleanRel = String(relPath || '').replace(/^\/+/, '');
            if (!cleanRel) return;
            const db = await openIdb().catch(() => null);
            if (db && db.objectStoreNames.contains('assets')) {
                await new Promise((resolve, reject) => {
                    const tx = db.transaction('assets', 'readwrite');
                    tx.objectStore('assets').put({
                        id: cleanRel,
                        path: `/${cleanRel}`,
                        name: cleanRel.split('/').pop() || 'image',
                        mimeType: mimeType || blob?.type || 'image/webp',
                        blob
                    });
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => reject(tx.error || new Error('Failed to store image asset'));
                });
            }
            if (this._dirHandle) {
                try {
                    const parts = ['assets', ...cleanRel.split('/').filter(Boolean)];
                    let dir = this._dirHandle;
                    for (let i = 0; i < parts.length - 1; i++) {
                        dir = await dir.getDirectoryHandle(parts[i], { create: true });
                    }
                    const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
                    const writable = await fh.createWritable();
                    await writable.write(blob);
                    await writable.close();
                } catch (_) {}
            }
        }

        async localizeImagesFromBase({ paths = [], imageBaseUrl, stripImgPrefix = false, resolveUrlFn, onProgress }) {
            if (!imageBaseUrl || !Array.isArray(paths) || paths.length === 0) return 0;
            let completed = 0;
            let downloaded = 0;
            const total = paths.length;
            const concurrency = 6;
            let nextIdx = 0;

            const worker = async () => {
                while (nextIdx < total) {
                    const idx = nextIdx++;
                    const relPath = paths[idx];
                    try {
                        const remoteUrl = resolveUrlFn(relPath, imageBaseUrl, stripImgPrefix);
                        const res = await fetch(remoteUrl);
                        if (res.ok) {
                            const blob = await res.blob();
                            await this.storeLocalAssetFile(relPath, blob, blob.type || 'image/webp');
                            downloaded++;
                        }
                    } catch (_) {
                        // Keep imageBaseUrl as fallback for any individual image that fails
                    } finally {
                        completed++;
                        if (typeof onProgress === 'function' && (completed % 5 === 0 || completed === total)) {
                            onProgress(`Localizing images: ${completed} / ${total} (${downloaded} saved)...`);
                        }
                    }
                }
            };

            await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
            return downloaded;
        }

        async uploadAdventureImages({ code, files = [] }) {
            const cleanCode = sanitizeFilenamePart(code || 'ADV');
            let uploaded = 0;
            const db = await openIdb().catch(() => null);
            for (const file of files) {
                if (!file) continue;
                const relRaw = String(file.webkitRelativePath || file.relativePath || file.name || '').replace(
                    /\\/g,
                    '/'
                );
                let relPath = relRaw;
                const advMarker = relRaw.toLowerCase().indexOf('img/adventure/');
                if (advMarker !== -1) {
                    relPath = relRaw.slice(advMarker);
                } else {
                    const stripped = relRaw.replace(/^\/+/, '');
                    const firstSlash = stripped.indexOf('/');
                    const subPath = firstSlash !== -1 ? stripped.slice(firstSlash + 1) : stripped;
                    relPath = subPath.toLowerCase().startsWith(`${cleanCode.toLowerCase()}/`)
                        ? `img/adventure/${subPath}`
                        : `img/adventure/${cleanCode}/${subPath || file.name}`;
                }
                relPath = relPath.replace(/^\/+/, '');
                if (db && db.objectStoreNames.contains('assets')) {
                    await new Promise((resolve, reject) => {
                        const tx = db.transaction('assets', 'readwrite');
                        tx.objectStore('assets').put({
                            id: relPath,
                            path: `/${relPath}`,
                            name: file.name,
                            mimeType: file.type || 'image/webp',
                            blob: file
                        });
                        tx.oncomplete = () => resolve();
                        tx.onerror = () => reject(tx.error || new Error('Failed to store adventure image'));
                    });
                }
                if (this._dirHandle) {
                    try {
                        const parts = ['assets', ...relPath.split('/').filter(Boolean)];
                        let dir = this._dirHandle;
                        for (let i = 0; i < parts.length - 1; i++) {
                            dir = await dir.getDirectoryHandle(parts[i], { create: true });
                        }
                        const fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
                        const writable = await fh.createWritable();
                        await writable.write(file);
                        await writable.close();
                    } catch (_) {}
                }
                uploaded++;
            }
            return { success: true, uploaded };
        }

        exportSource({ category, code }) {
            const found = (this.sourcesConfig.customSources || []).find(
                (s) => s.code === code && (!category || s.category === category)
            );
            if (!found) return { success: false, error: 'Custom source not found' };
            return { success: true, fileName: `${code}.json`, content: JSON.stringify(found.data || found, null, 2) };
        }

        _extractCustomSourceEntries(src) {
            const raw = src?.data;
            if (!raw) return [];
            if (Array.isArray(raw)) return raw;
            const arrays = [];
            for (const key of [
                'monster',
                'spell',
                'item',
                'baseitem',
                'class',
                'subclass',
                'race',
                'feat',
                'background',
                'optionalfeature',
                'adventure',
                'table',
                'entries',
                'items'
            ]) {
                if (Array.isArray(raw[key])) arrays.push(...raw[key]);
            }
            return arrays;
        }

        async searchCompendium({ category, query = '', limit = 50 }) {
            if (!category || category === 'all') {
                return await this.searchAllCompendium({ query, limit });
            }
            const catMap = {
                bestiary: '../play/data/bestiary-catalog.json',
                spells: '../play/data/spells-catalog.json',
                items: '../play/data/items-catalog.json',
                classes: '../play/data/classes-catalog.json',
                races: '../play/data/races-catalog.json',
                feats: '../play/data/feats-catalog.json',
                backgrounds: '../play/data/backgrounds-catalog.json'
            };
            const url = catMap[category];
            const items = [];
            if (url) {
                this._compendiumCatalogCache = this._compendiumCatalogCache || new Map();
                let cached = this._compendiumCatalogCache.get(url);
                if (!cached) {
                    try {
                        const res = await fetch(url);
                        if (res.ok) {
                            const data = await res.json();
                            cached = Array.isArray(data) ? data : data?.entries || data?.items || [];
                            this._compendiumCatalogCache.set(url, cached);
                        }
                    } catch (_) {}
                }
                if (cached) items.push(...cached);
            }
            for (const custom of this.sourcesConfig.customSources || []) {
                if (custom.category !== category) continue;
                for (const entry of this._extractCustomSourceEntries(custom)) {
                    if (entry && typeof entry === 'object' && entry.name) {
                        items.push({ ...entry, source: entry.source || custom.code });
                    }
                }
            }
            const q = query.trim().toLowerCase();
            const filtered = q
                ? items.filter((it) =>
                      String(it.name || '')
                          .toLowerCase()
                          .includes(q)
                  )
                : items;
            return { success: true, results: filtered.slice(0, limit).map((it) => ({ ...it, category })) };
        }

        async searchAllCompendium({ query = '', category, limit = 50 }) {
            const cats =
                category && category !== 'all'
                    ? [category]
                    : [
                          'bestiary',
                          'spells',
                          'items',
                          'classes',
                          'races',
                          'feats',
                          'backgrounds',
                          'adventures',
                          'tables'
                      ];
            const all = [];
            for (const c of cats) {
                const { results } = await this.searchCompendium({ category: c, query, limit });
                all.push(...results);
                if (all.length >= limit) break;
            }
            return { success: true, results: all.slice(0, limit) };
        }

        async getEntityFullData({ category, name, source }) {
            const targetName = String(name || '')
                .trim()
                .toLowerCase();
            const targetSource = String(source || '')
                .trim()
                .toLowerCase();
            const isMatch = (entry) =>
                entry &&
                String(entry.name || '')
                    .trim()
                    .toLowerCase() === targetName &&
                (!targetSource ||
                    String(entry.source || '')
                        .trim()
                        .toLowerCase() === targetSource);

            // 1. Check custom homebrew sources stored in Prep
            for (const custom of this.sourcesConfig.customSources || []) {
                if (category && custom.category !== category) continue;
                const entries = this._extractCustomSourceEntries(custom);
                const found = entries.find((e) => {
                    const effective = e && !e.source ? { ...e, source: custom.code } : e;
                    return isMatch(effective);
                });
                if (found) {
                    return { success: true, entity: { ...found, source: found.source || custom.code, category } };
                }
            }

            // 2. Fetch full normalized statblock from partitioned JSON (same layout as /play)
            if (category && targetSource) {
                const safeSrc = targetSource.replace(/[^a-z0-9_-]/g, '');
                const normUrl = `../play/data/${category}-normalized/${category}-${safeSrc}.json`;
                try {
                    const res = await fetch(normUrl);
                    if (res.ok) {
                        const data = await res.json();
                        const list = Array.isArray(data) ? data : data?.entries || data?.items || [];
                        const match = list.find(isMatch);
                        if (match) return { success: true, entity: match };
                    }
                } catch (_) {}
            }

            // 3. Fallback to compendium catalog search
            const { results } = await this.searchCompendium({ category, query: name, limit: 25 });
            const match = results.find(isMatch);
            return match ? { success: true, entity: match } : { success: false, error: 'Entry not found' };
        }

        inspectImportFiles(files = []) {
            const existing = new Set((this.sourcesConfig.customSources || []).map((s) => s.code));
            const candidates = (files || []).map((f) => {
                let parsed = null;
                try {
                    parsed = typeof f?.content === 'string' ? JSON.parse(f.content) : f?.content;
                } catch (_) {}
                const detected = detectCategoryAndEntries(parsed);
                const fileName = f?.name || f?.fileName || 'custom.json';
                const detectedSource =
                    detected.sourceCode ||
                    String(fileName)
                        .replace(/\.json$/i, '')
                        .toUpperCase();
                return {
                    fileName,
                    originalPath: fileName,
                    code: detectedSource,
                    detectedSource,
                    detectedCategory: detected.category,
                    category: detected.category,
                    entryCount: detected.entryCount,
                    content: f?.content,
                    hasConflict: existing.has(detectedSource),
                    conflict: existing.has(detectedSource)
                };
            });
            return { success: true, candidates };
        }

        async bulkImportSources({ candidates = [], conflictDecisions = {} }) {
            let count = 0;
            const usedCodes = new Set((this.sourcesConfig.customSources || []).map((s) => `${s.category}:${s.code}`));
            for (const c of candidates) {
                if (c.selected === false) continue;
                const category = c.detectedCategory || c.category || 'bestiary';
                let code =
                    c.detectedSource ||
                    c.code ||
                    String(c.fileName || 'CUSTOM')
                        .replace(/\.json$/i, '')
                        .toUpperCase();
                code = sanitizeFilenamePart(code).toUpperCase() || 'CUSTOM';

                const decision =
                    c.conflictDecision ||
                    conflictDecisions[c.originalPath || c.fileName] ||
                    (usedCodes.has(`${category}:${code}`) ? 'rename' : '');

                let overwrite = false;
                if (usedCodes.has(`${category}:${code}`) || c.hasConflict) {
                    if (decision === 'skip') continue;
                    if (decision === 'overwrite') {
                        overwrite = true;
                    } else if (usedCodes.has(`${category}:${code}`)) {
                        let suffix = 1;
                        let candidateCode = `${code}_COPY`;
                        while (usedCodes.has(`${category}:${candidateCode}`)) {
                            suffix++;
                            candidateCode = `${code}_COPY${suffix}`;
                        }
                        code = candidateCode;
                    }
                }

                const res = await this.addDatabaseFile({
                    category,
                    fileName: `${code}.json`,
                    content: c.content,
                    overwrite
                });
                if (res.success) {
                    usedCodes.add(`${category}:${code}`);
                    count++;
                }
            }
            return { success: true, count, importedCount: count };
        }

        getP2pStatus() {
            return {
                active: false,
                statusLabel: 'Ready (Host opens in /play)',
                roomCode: this.p2pRoomCode,
                peerCount: 0,
                peers: []
            };
        }

        regenP2pCode() {
            this.p2pRoomCode = generateRoomCode();
            try {
                localStorage.setItem('forgedvtt_static_p2p_code', this.p2pRoomCode);
            } catch (_) {}
            return this.getP2pStatus();
        }
    }

    global.__staticStorageDriver = new StaticStorageDriver();
})(typeof window !== 'undefined' ? window : globalThis);
