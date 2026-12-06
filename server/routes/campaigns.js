import express from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import crypto from 'crypto';
import { execFileSync } from 'child_process';
import multer from 'multer';
import {
    ASSETS_DIR,
    DATA_DIR,
    DISCORD_CACHE_DIR,
    UPLOADS_DIR,
    campaigns,
    chatLogs,
    extractSubdomain,
    getOrCreateCampaign,
    isAuthorizedGmOrSecret,
    loadSourcesConfig,
    sanitizeImportedObject,
    saveCampaigns,
    saveChat,
    verifyGmOrSecret
} from '../state.js';
import { invalidateAssetTree } from './assets.js';
import { safeFetchPublicUrl } from '../url-safety.js';
import {
    atomicWriteFileSync,
    createCampaignTemplate,
    isValidAssetPath,
    RESERVED_OBJECT_KEYS,
    validateZipArchiveEntries
} from '../../utils.js';
import {
    isRoll20CharacterJson,
    convertRoll20Character,
    isRoll20TableJson,
    convertRoll20TableToVTT
} from '../../electron/importers/roll20-importer.js';

export const campaignsRouter = express.Router();

let broadcastSyncFn = null;
export function registerCampaignBroadcaster(fn) {
    broadcastSyncFn = fn;
}

function notifyCampaignSync(campId) {
    if (typeof broadcastSyncFn === 'function') {
        broadcastSyncFn(campId);
    }
}

// Get campaign list (sanitized public descriptor for players, full metadata for authorized GM)
campaignsRouter.get('/campaigns', (req, res) => {
    const sub = extractSubdomain(req.headers.host);
    const isAuthed = isAuthorizedGmOrSecret(req);
    if (sub && (campaigns[sub] || isAuthed)) {
        getOrCreateCampaign(sub);
    }
    const campaignsList = Object.values(campaigns).map((c) => {
        const safeName =
            typeof c.name === 'string' && c.name.trim() ? c.name.trim() : String(c.id || 'Untitled Campaign');
        if (!isAuthed) {
            // Intentionally public metadata to populate login campaign selector
            return {
                id: c.id,
                name: safeName
            };
        }
        return {
            id: c.id,
            name: safeName,
            description: c.description || '',
            allowedUsers: c.allowedUsers || [],
            knownPlayers: c.knownPlayers || [],
            activeMapId: c.activeMapId,
            mapsCount: Object.keys(c.maps || {}).length,
            playersCount: (c.knownPlayers || []).length
        };
    });
    res.json({
        activeSubdomain: sub || null,
        campaigns: campaignsList
    });
});

// Get detailed campaign state (GM or internal secret only)
campaignsRouter.get('/campaigns/:id', verifyGmOrSecret, (req, res) => {
    const campId = req.params.id;
    if (!campId || RESERVED_OBJECT_KEYS.has(campId) || !campaigns[campId]) {
        return res.status(404).json({ error: 'Campaign not found' });
    }
    res.json(campaigns[campId]);
});

// Create new campaign
campaignsRouter.post('/campaigns', verifyGmOrSecret, (req, res) => {
    const { name, description, allowedUsers } = req.body;
    if (!name || !name.trim()) return res.status(400).json({ error: 'Campaign name required' });
    const id =
        name
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]/gi, '_') +
        '_' +
        Date.now();
    const newCamp = createCampaignTemplate(id, name.trim());
    if (description) newCamp.description = description;
    if (Array.isArray(allowedUsers)) newCamp.allowedUsers = allowedUsers;
    campaigns[id] = newCamp;
    saveCampaigns();
    res.json(campaigns[id]);
});

// Update existing campaign metadata
campaignsRouter.put('/campaigns/:id', verifyGmOrSecret, (req, res) => {
    const campId = req.params.id;
    const campaign = campaigns[campId];
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    const { name, description, allowedUsers } = req.body;
    if (name && name.trim()) {
        campaign.name = name.trim();
    }
    if (description !== undefined) {
        campaign.description = description;
    }
    if (Array.isArray(allowedUsers)) {
        campaign.allowedUsers = allowedUsers;
    }
    saveCampaigns();
    notifyCampaignSync(campId);
    res.json(campaign);
});

// Delete campaign
campaignsRouter.delete('/campaigns/:id', verifyGmOrSecret, (req, res) => {
    const campId = req.params.id;
    if (!campaigns[campId]) return res.status(404).json({ error: 'Campaign not found' });

    // Prevent deleting if it's the only campaign
    const keys = Object.keys(campaigns);
    if (keys.length <= 1) {
        return res.status(400).json({ error: 'Cannot delete the only campaign. Create another campaign first.' });
    }

    delete campaigns[campId];
    saveCampaigns(true);
    res.json({ success: true, deletedId: campId });
});

// Duplicate campaign
campaignsRouter.post('/campaigns/:id/duplicate', verifyGmOrSecret, (req, res) => {
    const origId = req.params.id;
    const origCamp = campaigns[origId];
    if (!origCamp) return res.status(404).json({ error: 'Campaign not found' });

    const safeName = (origCamp.name || 'Campaign').trim();
    const newName = `${safeName} (Copy)`;
    const newId = safeName.toLowerCase().replace(/[^a-z0-9]/gi, '_') + '_copy_' + Date.now();

    // Deep clone campaign object and migrate internal asset paths to new ID
    let clonedStr = JSON.stringify(origCamp);
    const escapedOrigId = String(origId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const oldPathRegex = new RegExp(`(/assets/campaigns/|assets/campaigns/)${escapedOrigId}([/\\\\])`, 'g');
    clonedStr = clonedStr.replace(oldPathRegex, `$1${newId}$2`);
    const cloned = JSON.parse(clonedStr);
    cloned.id = newId;
    cloned.name = newName;
    cloned.initiative = {
        combatants: [],
        currentRound: 1,
        activeTurnIndex: -1,
        isVisible: false
    };

    // Copy campaign uploads folder if it exists
    const origUploads = path.join(DATA_DIR, 'campaigns', origId, 'uploads');
    const newUploads = path.join(DATA_DIR, 'campaigns', newId, 'uploads');
    if (fs.existsSync(origUploads)) {
        try {
            fs.cpSync(origUploads, newUploads, { recursive: true });
        } catch (e) {
            console.error('[Duplicate] Failed copying uploads folder:', e);
        }
    }

    // Clear chat log for the new duplicate campaign
    if (chatLogs) {
        chatLogs[newId] = [];
        saveChat();
    }

    campaigns[newId] = cloned;
    saveCampaigns(true);
    res.json({ success: true, campaign: cloned });
});

const zipImportUpload = multer({
    dest: path.join(os.tmpdir(), 'forgedvtt-zip-uploads'),
    limits: { fileSize: 100 * 1024 * 1024 }
});

const maybeMultipartZip = (req, res, next) =>
    req.is('multipart/form-data') ? zipImportUpload.single('file')(req, res, next) : next();

function getSystemTarBin() {
    if (process.platform === 'win32') {
        const winTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
        return fs.existsSync(winTar) ? winTar : 'tar.exe';
    }
    return 'tar';
}

function copyUploadsSafely(srcDir, dstDir) {
    if (!fs.existsSync(srcDir)) return;
    fs.mkdirSync(dstDir, { recursive: true });
    const srcRoot = fs.realpathSync(srcDir);
    const dstRoot = fs.realpathSync(dstDir);
    for (const entry of fs.readdirSync(srcRoot, { withFileTypes: true })) {
        const s = path.join(srcRoot, entry.name);
        const d = path.join(dstRoot, entry.name);
        if (!s.startsWith(srcRoot + path.sep) || !d.startsWith(dstRoot + path.sep)) continue;
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
            copyUploadsSafely(s, d);
        } else if (entry.isFile()) {
            fs.copyFileSync(s, d);
        }
    }
}

function withExtractedZip(zipFilePath, fn) {
    const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forgedvtt-zip-ext-'));
    try {
        const tarBin = getSystemTarBin();
        validateZipArchiveEntries(zipFilePath, tarBin);
        execFileSync(tarBin, ['-xf', zipFilePath, '-C', extractDir], { stdio: 'ignore' });
        return fn(extractDir);
    } finally {
        try {
            fs.rmSync(zipFilePath, { force: true });
        } catch (_) {}
        try {
            fs.rmSync(extractDir, { recursive: true, force: true });
        } catch (_) {}
    }
}

// Import full campaign into server
campaignsRouter.post('/campaigns/import', verifyGmOrSecret, maybeMultipartZip, (req, res) => {
    let stagedUploadsDir = null;
    try {
        if (req.file) {
            withExtractedZip(req.file.path, (extractDir) => {
                const campJsonPath = path.join(extractDir, 'campaign.json');
                const manifestPath = path.join(extractDir, 'manifest.json');
                const targetJson = fs.existsSync(campJsonPath)
                    ? campJsonPath
                    : fs.existsSync(manifestPath)
                      ? manifestPath
                      : null;
                if (targetJson) {
                    const parsed = JSON.parse(fs.readFileSync(targetJson, 'utf8'));
                    req.body = { ...(req.body || {}), campaign: parsed?.campaign || parsed };
                }
                const extUploads = path.join(extractDir, 'uploads');
                if (fs.existsSync(extUploads)) {
                    stagedUploadsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forgedvtt-zip-up-'));
                    copyUploadsSafely(extUploads, stagedUploadsDir);
                }
            });
        }
    } catch (err) {
        return res.status(400).json({ error: `Invalid ZIP archive: ${err.message}` });
    }

    const { campaign } = req.body || {};
    if (!campaign || !campaign.name) {
        if (stagedUploadsDir) fs.rmSync(stagedUploadsDir, { recursive: true, force: true });
        return res.status(400).json({ error: 'Invalid campaign data for import' });
    }

    let campId = typeof campaign.id === 'string' ? campaign.id.trim() : '';
    const isSafeCampId = /^[a-zA-Z0-9_-]+$/.test(campId);
    if (!campId || !isSafeCampId || RESERVED_OBJECT_KEYS.has(campId) || campaigns[campId]) {
        campId = (campaign.name || 'imported').toLowerCase().replace(/[^a-z0-9]/gi, '_') + '_' + Date.now();
    }

    if (stagedUploadsDir) {
        try {
            const campaignsRoot = path.resolve(DATA_DIR, 'campaigns');
            const targetUploadsDir = path.resolve(campaignsRoot, campId, 'uploads');
            if (!isValidAssetPath(targetUploadsDir, campaignsRoot)) {
                return res.status(400).json({ error: 'Invalid campaign upload destination' });
            }
            copyUploadsSafely(stagedUploadsDir, targetUploadsDir);
        } finally {
            fs.rmSync(stagedUploadsDir, { recursive: true, force: true });
        }
    }

    let campDataToImport = campaign;
    if (campaign.id && campId !== campaign.id) {
        let campStr = JSON.stringify(campaign);
        const escapedOldId = campaign.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const oldPathRegex = new RegExp(
            `(/assets/campaigns/|assets/campaigns/|/vtt-uploads/|vtt-uploads/)${escapedOldId}([/\\\\])`,
            'g'
        );
        campStr = campStr.replace(oldPathRegex, `$1${campId}$2`);
        campDataToImport = JSON.parse(campStr);
    }

    const targetGm = (req.body.gmUsername || req.body.username || '').trim();
    const importedCamp = sanitizeImportedObject({
        ...createCampaignTemplate(campId, campaign.name || 'Imported Campaign'),
        ...campDataToImport,
        id: campId
    });

    if (targetGm) {
        importedCamp.gmUsername = targetGm;
    } else if (!importedCamp.gmUsername) {
        importedCamp.gmUsername = 'DungeonMaster';
    }

    campaigns[campId] = importedCamp;
    saveCampaigns(true);
    res.json({ success: true, campaign: importedCamp });
});

// Import granular entity (map, player, companion, customNpc) into a campaign
campaignsRouter.post('/campaigns/:id/import-entity', verifyGmOrSecret, maybeMultipartZip, (req, res) => {
    const campId = req.params.id;
    const campaign = campaigns[campId];
    if (!campaign) {
        if (req.file?.path) {
            try {
                fs.rmSync(req.file.path, { force: true });
            } catch (_) {}
        }
        return res.status(404).json({ error: 'Campaign not found' });
    }

    try {
        if (req.file) {
            withExtractedZip(req.file.path, (extractDir) => {
                const entityPath = path.join(extractDir, 'entity.json');
                const manifestPath = path.join(extractDir, 'manifest.json');
                const targetJson = fs.existsSync(entityPath)
                    ? entityPath
                    : fs.existsSync(manifestPath)
                      ? manifestPath
                      : fs
                            .readdirSync(extractDir)
                            .map((f) => path.join(extractDir, f))
                            .find((p) => p.endsWith('.json') && fs.statSync(p).isFile());
                if (targetJson) {
                    const parsed = JSON.parse(fs.readFileSync(targetJson, 'utf8'));
                    const parsedEntities = Array.isArray(parsed?.items)
                        ? parsed.items
                        : Array.isArray(parsed?.entities)
                          ? parsed.entities
                          : Array.isArray(parsed)
                            ? parsed
                            : null;
                    req.body = {
                        ...(req.body || {}),
                        entityType: req.body?.entityType || parsed?.entityType,
                        entities: parsedEntities,
                        entity: parsed?.entity || (!parsedEntities ? parsed : null)
                    };
                }
                const extUploads = path.join(extractDir, 'uploads');
                if (fs.existsSync(extUploads)) {
                    copyUploadsSafely(extUploads, path.join(DATA_DIR, 'campaigns', campId, 'uploads'));
                }
            });
        }
    } catch (err) {
        return res.status(400).json({ error: `Invalid ZIP archive: ${err.message}` });
    }

    const { entityType, entity, entities } = req.body || {};
    const items = Array.isArray(entities) ? entities : entity ? [entity] : [];
    if (items.length === 0) {
        return res.status(400).json({ error: 'No entity data provided' });
    }

    if (!campaign.maps) campaign.maps = {};
    if (!campaign.characters) campaign.characters = {};

    const importedIds = [];

    for (let item of items) {
        if (!item) continue;
        let itemStr = JSON.stringify(item);
        itemStr = itemStr.replace(
            /(?:\/assets\/campaigns\/|assets\/campaigns\/)[^/\\\s"']+(?=[/\\\\]uploads[/\\\\])/g,
            `/assets/campaigns/${campId}`
        );
        item = JSON.parse(itemStr);
        item = sanitizeImportedObject(item);
        item = maybeConvertRoll20Item(item);

        if (entityType === 'map' || item.grid || item.tokens !== undefined) {
            // It's a map
            let mapId = item.id;
            let mapName = item.name || 'Imported Map';
            if (!mapId || RESERVED_OBJECT_KEYS.has(mapId) || campaign.maps[mapId]) {
                mapId = `map_${campId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                mapName = `${mapName} (Copy)`;
            }
            const clonedMap = { ...item, id: mapId, name: mapName };
            campaign.maps[mapId] = clonedMap;
            if (!campaign.mapOrder) campaign.mapOrder = Object.keys(campaign.maps).filter((id) => id !== mapId);
            if (!campaign.mapOrder.includes(mapId)) campaign.mapOrder.push(mapId);
            importedIds.push(mapId);
        } else if (
            entityType === 'table' ||
            entityType === 'deck' ||
            item._entityCategory === 'customTable' ||
            item._entityCategory === 'assetTable' ||
            item._entityCategory === 'cardDeck' ||
            item.isAssetTable ||
            item.sides ||
            item.cards ||
            (item.dice && item.rows)
        ) {
            // It's a rollable table, asset table, or card deck
            if (!campaign.rollTables) campaign.rollTables = {};
            if (item.isAssetTable || item.sides || item._entityCategory === 'assetTable') {
                if (!campaign.rollTables.assetTables) campaign.rollTables.assetTables = [];
                let tId = item.id;
                let tName = item.name || 'Imported Asset Table';
                if (!tId || campaign.rollTables.assetTables.some((t) => t.id === tId)) {
                    tId = `asset_table_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                    tName = `${tName} (Copy)`;
                }
                const cloned = { ...item, id: tId, name: tName, isAssetTable: true };
                delete cloned._entityCategory;
                campaign.rollTables.assetTables.push(cloned);
                importedIds.push(tId);
            } else if (item.cards || item._entityCategory === 'cardDeck') {
                if (!Array.isArray(campaign.rollTables.decks)) {
                    campaign.rollTables.decks = Array.isArray(campaign.rollTables.cardDecks)
                        ? [...campaign.rollTables.cardDecks]
                        : [];
                }
                let dId = item.id;
                let dName = item.name || 'Imported Card Deck';
                if (!dId || campaign.rollTables.decks.some((d) => d.id === dId)) {
                    dId = `deck_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                    dName = `${dName} (Copy)`;
                }
                const cloned = { ...item, id: dId, name: dName };
                delete cloned._entityCategory;
                campaign.rollTables.decks.push(cloned);
                campaign.rollTables.cardDecks = campaign.rollTables.decks;
                importedIds.push(dId);
            } else {
                if (!Array.isArray(campaign.rollTables.tables)) {
                    campaign.rollTables.tables = Array.isArray(campaign.rollTables.customTables)
                        ? [...campaign.rollTables.customTables]
                        : [];
                }
                let tId = item.id;
                let tName = item.name || 'Imported Roll Table';
                if (!tId || campaign.rollTables.tables.some((t) => t.id === tId)) {
                    tId = `table_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                    tName = `${tName} (Copy)`;
                }
                const cloned = { ...item, id: tId, name: tName };
                delete cloned._entityCategory;
                campaign.rollTables.tables.push(cloned);
                campaign.rollTables.customTables = campaign.rollTables.tables;
                importedIds.push(tId);
            }
        } else {
            // It's a character (player sheet, companion, custom NPC)
            let charId = item.id;
            let charName = item.name || 'Imported Character';
            const isOverwrite =
                item._overwrite !== undefined
                    ? Boolean(item._overwrite)
                    : item.overwrite !== undefined
                      ? Boolean(item.overwrite)
                      : Boolean(req.body.overwrite);
            const existingByName = Object.values(campaign.characters).find(
                (c) => c && (c.name === charName || c.characterName === charName)
            );
            if (
                !charId ||
                RESERVED_OBJECT_KEYS.has(charId) ||
                (!isOverwrite && (campaign.characters[charId] || existingByName))
            ) {
                charId = `char_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
                charName = `${charName} (Copy)`;
            } else if (isOverwrite && existingByName && !campaign.characters[charId]) {
                charId = existingByName.id;
            }
            const clonedChar = { ...item, id: charId, name: charName };
            delete clonedChar._overwrite;
            delete clonedChar.overwrite;
            campaign.characters[charId] = clonedChar;
            importedIds.push(charId);
        }
    }

    saveCampaigns();
    notifyCampaignSync(campId);
    res.json({ success: true, count: importedIds.length, importedIds, campaign });
});

// Delete granular entity (map or character) from a campaign
campaignsRouter.delete('/campaigns/:id/entities/:entityId', verifyGmOrSecret, (req, res) => {
    const campId = req.params.id;
    const entityId = req.params.entityId;
    const campaign = campaigns[campId];
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    let deleted = false;
    let entityType = null;

    if (campaign.maps && campaign.maps[entityId]) {
        const mapKeys = Object.keys(campaign.maps);
        if (mapKeys.length <= 1) {
            return res.status(400).json({ error: 'Cannot delete the only map in the campaign.' });
        }
        delete campaign.maps[entityId];
        if (Array.isArray(campaign.mapOrder)) {
            campaign.mapOrder = campaign.mapOrder.filter((id) => id !== entityId);
        }
        if (campaign.activeMapId === entityId) {
            campaign.activeMapId = (campaign.mapOrder && campaign.mapOrder[0]) || Object.keys(campaign.maps)[0];
        }
        if (campaign.activeGMMapId === entityId) {
            campaign.activeGMMapId = campaign.activeMapId;
        }
        deleted = true;
        entityType = 'map';
    } else if (campaign.characters && campaign.characters[entityId]) {
        delete campaign.characters[entityId];
        deleted = true;
        entityType = 'character';
    } else if (campaign.rollTables || campaign.assetTables) {
        const rt = campaign.rollTables || {};
        let found = false;
        for (const tableKey of ['tables', 'customTables', 'assetTables']) {
            if (Array.isArray(rt[tableKey])) {
                const initLen = rt[tableKey].length;
                rt[tableKey] = rt[tableKey].filter((t) => t.id !== entityId);
                if (rt[tableKey].length < initLen) {
                    found = true;
                    entityType = 'table';
                }
            }
        }
        if (Array.isArray(campaign.assetTables)) {
            const initLen = campaign.assetTables.length;
            campaign.assetTables = campaign.assetTables.filter((t) => t.id !== entityId);
            if (campaign.assetTables.length < initLen) {
                found = true;
                entityType = 'table';
            }
        }
        for (const deckKey of ['decks', 'cardDecks']) {
            if (Array.isArray(rt[deckKey])) {
                const initLen = rt[deckKey].length;
                rt[deckKey] = rt[deckKey].filter((d) => d.id !== entityId);
                if (rt[deckKey].length < initLen) {
                    found = true;
                    entityType = 'deck';
                }
            }
        }
        if (found) {
            campaign.rollTables = rt;
            deleted = true;
        }
    }

    if (!deleted) {
        return res.status(404).json({ error: 'Entity not found in campaign' });
    }

    saveCampaigns();
    notifyCampaignSync(campId);
    res.json({ success: true, deletedId: entityId, entityType });
});

// Chat log endpoint (/api/chat when mounted under /api - GM or internal secret only)
campaignsRouter.get('/chat', verifyGmOrSecret, (req, res) => {
    const campaignId = String(req.query.campaignId || 'default');
    if (RESERVED_OBJECT_KEYS.has(campaignId)) {
        return res.status(400).json({ success: false, error: 'Invalid campaignId' });
    }
    const log = Array.isArray(chatLogs[campaignId]) ? chatLogs[campaignId] : [];
    res.json(log.slice(-500));
});

campaignsRouter.put('/chat', verifyGmOrSecret, (req, res) => {
    const campaignId = String(req.query.campaignId || req.body?.campaignId || 'default');
    if (RESERVED_OBJECT_KEYS.has(campaignId)) {
        return res.status(400).json({ success: false, error: 'Invalid campaignId' });
    }
    const rawLog = Array.isArray(req.body) ? req.body : req.body?.chatLog;
    if (!Array.isArray(rawLog)) {
        return res.status(400).json({ success: false, error: 'chatLog must be an array' });
    }
    const sanitized = rawLog
        .slice(-500)
        .filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry))
        .map((entry) => sanitizeImportedObject(entry));
    chatLogs[campaignId] = sanitized;
    saveChat();
    res.json({ success: true, count: sanitized.length });
});

// Export full campaign JSON for browser download
campaignsRouter.get('/campaigns/:id/export', verifyGmOrSecret, (req, res) => {
    const campaign = campaigns[req.params.id];
    if (!campaign) return res.status(404).json({ success: false, error: 'Campaign not found' });
    const safeName = (campaign.name || campaign.id || 'campaign').replace(/[^a-zA-Z0-9_-]/g, '_');
    const payload = {
        format: 'forgedvtt-campaign-v1',
        exportedAt: new Date().toISOString(),
        campaign,
        chatLog: chatLogs[campaign.id] || []
    };
    res.json({
        success: true,
        fileName: `${safeName}.json`,
        content: JSON.stringify(payload, null, 2)
    });
});

function collectBatchEntities(campaign, entityType) {
    if (entityType === 'map') {
        return Object.values(campaign.maps || {});
    }
    if (entityType === 'player') {
        return Object.values(campaign.characters || {}).filter(
            (c) => !c?.isCompanion && !c?.isCustomNpc && c?.type !== 'npc'
        );
    }
    if (entityType === 'companion') {
        return Object.values(campaign.characters || {}).filter((c) => Boolean(c?.isCompanion));
    }
    if (entityType === 'customNpc' || entityType === 'npc') {
        return Object.values(campaign.characters || {}).filter((c) => Boolean(c?.isCustomNpc || c?.type === 'npc'));
    }
    if (entityType === 'tablesAndDecks' || entityType === 'table') {
        const rt = campaign.rollTables || {};
        const tables = (Array.isArray(rt.tables) && rt.tables.length ? rt.tables : rt.customTables) || [];
        const assetTables = rt.assetTables || campaign.assetTables || [];
        const decks = (Array.isArray(rt.decks) && rt.decks.length ? rt.decks : rt.cardDecks) || [];
        const combined = [...tables, ...assetTables, ...decks];
        const seen = new Set();
        return combined.filter((item) => {
            const k = item?.id || item?.name;
            if (!k || !seen.has(k)) {
                if (k) seen.add(k);
                return true;
            }
            return false;
        });
    }
    return [];
}

// Export single entity or batch of entities (map, character, table, deck) for browser download
campaignsRouter.get('/campaigns/:id/export-granular', verifyGmOrSecret, (req, res) => {
    const campaign = campaigns[req.params.id];
    if (!campaign) return res.status(404).json({ success: false, error: 'Campaign not found' });

    const entityType = String(req.query.entityType || '');
    const entityId = String(req.query.entityId || '');
    const isBatch = String(req.query.batch || '').toLowerCase() === 'true';

    if (isBatch) {
        const items = collectBatchEntities(campaign, entityType);
        if (!items.length) {
            return res.status(404).json({ success: false, error: 'No items found to export' });
        }
        const safeType = entityType.replace(/[^a-zA-Z0-9_-]/g, '_') || 'entities';
        const payload = {
            format: 'forgedvtt-batch-v1',
            entityType,
            exportedAt: new Date().toISOString(),
            items
        };
        return res.json({
            success: true,
            count: items.length,
            fileName: `${campaign.id}-${safeType}-batch.json`,
            content: JSON.stringify(payload, null, 2)
        });
    }

    let entity = null;

    if (entityType === 'map') {
        entity = campaign.maps?.[entityId];
    } else if (['player', 'companion', 'customNpc', 'npc', 'character'].includes(entityType)) {
        entity = campaign.characters?.[entityId];
    } else if (entityType === 'table') {
        const rt = campaign.rollTables || {};
        const tables = (Array.isArray(rt.tables) && rt.tables.length ? rt.tables : rt.customTables) || [];
        entity =
            tables.find((t) => t.id === entityId) ||
            (rt.assetTables || []).find((t) => t.id === entityId) ||
            (campaign.assetTables || []).find((t) => t.id === entityId);
    } else if (entityType === 'deck') {
        const rt = campaign.rollTables || {};
        const decks = (Array.isArray(rt.decks) && rt.decks.length ? rt.decks : rt.cardDecks) || [];
        entity = decks.find((d) => d.id === entityId);
    }

    if (!entity) {
        return res.status(404).json({ success: false, error: 'Entity not found' });
    }

    const safeName = (entity.name || entityId || 'entity').replace(/[^a-zA-Z0-9_-]/g, '_');
    const payload = {
        format: 'forgedvtt-entity-v1',
        entityType,
        exportedAt: new Date().toISOString(),
        entity
    };
    res.json({
        success: true,
        fileName: `${safeName}.json`,
        content: JSON.stringify(payload, null, 2)
    });
});

// Full Server Backup Export (JSON snapshot for browser download)
campaignsRouter.get('/server/backup', verifyGmOrSecret, (req, res) => {
    let sourcesConfig = null;
    try {
        const srcCfgPath = path.join(DATA_DIR, 'sources-config.json');
        if (fs.existsSync(srcCfgPath)) {
            sourcesConfig = JSON.parse(fs.readFileSync(srcCfgPath, 'utf8'));
        }
    } catch (_) {}

    const backupPayload = {
        format: 'forgedvtt-backup-v1',
        exportedAt: new Date().toISOString(),
        campaigns,
        chatLogs,
        sourcesConfig
    };
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    res.json({
        success: true,
        fileName: `ForgeDVTT-Backup-${stamp}.json`,
        content: JSON.stringify(backupPayload, null, 2)
    });
});

// Full Server Backup Restore (from uploaded JSON)
campaignsRouter.post('/server/restore', verifyGmOrSecret, (req, res) => {
    const raw = req.body?.backupData || req.body;
    if (!raw || typeof raw !== 'object' || !raw.campaigns || typeof raw.campaigns !== 'object') {
        return res.status(400).json({ success: false, error: 'Invalid backup JSON: missing campaigns object.' });
    }

    let restoredCount = 0;
    for (const [id, camp] of Object.entries(raw.campaigns)) {
        if (RESERVED_OBJECT_KEYS.has(id) || !camp || typeof camp !== 'object') continue;
        campaigns[id] = sanitizeImportedObject(camp);
        restoredCount++;
    }
    if (raw.chatLogs && typeof raw.chatLogs === 'object') {
        for (const [id, log] of Object.entries(raw.chatLogs)) {
            if (RESERVED_OBJECT_KEYS.has(id) || !Array.isArray(log)) continue;
            chatLogs[id] = sanitizeImportedObject(log);
        }
    }
    if (raw.sourcesConfig && typeof raw.sourcesConfig === 'object') {
        try {
            atomicWriteFileSync(
                path.join(DATA_DIR, 'sources-config.json'),
                JSON.stringify(sanitizeImportedObject(raw.sourcesConfig), null, 2)
            );
            loadSourcesConfig(true);
        } catch (_) {}
    }

    saveCampaigns(true);
    saveChat(true);
    for (const id of Object.keys(raw.campaigns)) {
        notifyCampaignSync(id);
    }

    res.json({ success: true, restoredCount });
});

// Generic asset upload for web /prep (tokens, portraits, icons)
const ALLOWED_PREP_ASSET_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.webm', '.mp4', '.svg']);
const ALLOWED_PREP_ASSET_MIMES = new Set([
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'video/webm',
    'video/mp4',
    'image/svg+xml'
]);
const prepAssetUpload = multer({
    storage: multer.diskStorage({
        destination: (_req, _file, cb) => {
            if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
            cb(null, UPLOADS_DIR);
        },
        filename: (_req, file, cb) => {
            const ext = path.extname(file.originalname).toLowerCase() || '.png';
            const base = path
                .basename(file.originalname, ext)
                .replace(/[^a-z0-9]/gi, '_')
                .toLowerCase();
            cb(null, `${base}-${Date.now()}${ext}`);
        }
    }),
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const mime = String(file.mimetype || '').toLowerCase();
        const mimeOk =
            ALLOWED_PREP_ASSET_MIMES.has(mime) || ((!mime || mime === 'application/octet-stream') && ext !== '.svg');
        if (!ALLOWED_PREP_ASSET_EXTS.has(ext) || !mimeOk) {
            return cb(new Error('Invalid file type: only supported image/video media files are allowed'));
        }
        cb(null, true);
    }
});

campaignsRouter.post('/server/upload-asset', verifyGmOrSecret, prepAssetUpload.single('file'), (req, res) => {
    if (!req.file) {
        return res.status(400).json({ success: false, error: 'No file uploaded' });
    }
    res.json({
        success: true,
        url: `/vtt-uploads/${req.file.filename}`,
        filename: req.file.filename
    });
});

// Localize cached Discord CDN URLs into ASSETS_DIR/discord-localized/ so tokens work offline & in static web
const LOCALIZE_DISCORD_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.webm', '.mp4']);
function isDiscordMediaUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.startsWith('https://')) return false;
    try {
        const h = new URL(rawUrl.trim()).hostname.toLowerCase();
        return (
            h === 'discordapp.com' ||
            h.endsWith('.discordapp.com') ||
            h === 'discordapp.net' ||
            h.endsWith('.discordapp.net') ||
            h === 'discord.com' ||
            h.endsWith('.discord.com')
        );
    } catch {
        return false;
    }
}

campaignsRouter.post('/campaigns/:id/localize-discord-media', verifyGmOrSecret, async (req, res) => {
    const campId = req.params.id;
    const campaign = campaigns[campId];
    if (!campaign) {
        return res.status(404).json({ success: false, error: 'Campaign not found' });
    }

    const localizedDir = path.join(ASSETS_DIR, 'discord-localized');
    if (!fs.existsSync(localizedDir)) {
        fs.mkdirSync(localizedDir, { recursive: true });
    }

    const urlMap = new Map();
    let failedCount = 0;

    const localizeUrl = async (rawUrl) => {
        if (!isDiscordMediaUrl(rawUrl)) return null;
        if (urlMap.has(rawUrl)) return urlMap.get(rawUrl);

        let parsed;
        try {
            parsed = new URL(rawUrl.trim());
        } catch {
            failedCount++;
            return null;
        }
        const extMatch = parsed.pathname.match(/\.([a-zA-Z0-9]+)$/);
        const ext = extMatch ? `.${extMatch[1].toLowerCase()}` : '.png';
        if (!LOCALIZE_DISCORD_EXTS.has(ext)) {
            failedCount++;
            return null;
        }

        const hash = crypto.createHash('md5').update(rawUrl).digest('hex');
        const filename = `${hash}${ext}`;
        const destPath = path.resolve(localizedDir, filename);
        if (!isValidAssetPath(destPath, ASSETS_DIR)) {
            failedCount++;
            return null;
        }

        if (!fs.existsSync(destPath)) {
            const cachedPath = path.resolve(DISCORD_CACHE_DIR, filename);
            if (isValidAssetPath(cachedPath, DISCORD_CACHE_DIR) && fs.existsSync(cachedPath)) {
                fs.copyFileSync(cachedPath, destPath);
            } else {
                try {
                    const { response } = await safeFetchPublicUrl(parsed.href, { maxRedirects: 0 });
                    if (response.status === 200) {
                        const buf = Buffer.from(await response.arrayBuffer());
                        fs.writeFileSync(destPath, buf);
                    } else {
                        failedCount++;
                        return null;
                    }
                } catch {
                    failedCount++;
                    return null;
                }
            }
        }

        const localAssetUrl = `/assets/discord-localized/${filename}`;
        urlMap.set(rawUrl, localAssetUrl);
        return localAssetUrl;
    };

    let localizedCount = 0;
    const rewriteField = async (obj, key) => {
        if (!obj || typeof obj[key] !== 'string') return;
        const next = await localizeUrl(obj[key]);
        if (next && next !== obj[key]) {
            obj[key] = next;
            localizedCount++;
        }
    };

    for (const ch of Object.values(campaign.characters || {})) {
        await rewriteField(ch, 'tokenImage');
        await rewriteField(ch, 'avatar');
        await rewriteField(ch, 'img');
        if (Array.isArray(ch.tokenImages)) {
            for (const entry of ch.tokenImages) {
                if (entry && typeof entry === 'object') {
                    await rewriteField(entry, 'url');
                }
            }
        }
    }

    for (const m of Object.values(campaign.maps || {})) {
        await rewriteField(m, 'img');
        await rewriteField(m, 'backgroundUrl');
        for (const tok of Object.values(m.tokens || {})) {
            await rewriteField(tok, 'img');
        }
    }

    if (localizedCount > 0) {
        saveCampaigns();
        invalidateAssetTree();
        if (typeof broadcastSyncFn === 'function') {
            broadcastSyncFn(campId);
        }
    }

    return res.json({ success: true, localizedCount, failedCount });
});

// Roll20 auto-conversion helper export check (kept ready for /campaigns/:id/import-entity)
export function maybeConvertRoll20Item(item) {
    if (isRoll20CharacterJson(item)) return convertRoll20Character(item);
    if (isRoll20TableJson(item)) return convertRoll20TableToVTT(item);
    return item;
}
