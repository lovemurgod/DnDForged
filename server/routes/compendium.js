import express from 'express';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { promisify } from 'util';

const gzipAsync = promisify(zlib.gzip);
const filteredCatalogGzipCache = new Map(); // key -> { buf, etag }
const compendiumTypeBaseCache = new Map(); // type -> { items, mtimeMs }

function setFilteredCache(key, val) {
    if (filteredCatalogGzipCache.size >= 32) {
        const firstKey = filteredCatalogGzipCache.keys().next().value;
        filteredCatalogGzipCache.delete(firstKey);
    }
    filteredCatalogGzipCache.set(key, val);
}
import {
    DATA_DIR,
    ASSETS_DIR,
    VTT_DATA_DIR,
    extractSubdomain,
    getDisabledSourcesSet,
    loadSourcesConfig,
    loadCustomEntities,
    extractEntityArray,
    onDatabaseDirectoryChanged
} from '../state.js';
import { normalizeMonsterList, resolveRemoteImageUrl } from '../../vtt/js/shared/fiveetools-normalizer.js';
import {
    extractHandoutsFromAdventure,
    extractMapCatalogFromAdventure,
    normalizeAdventureDataPayload
} from '../../vtt/js/shared/adventure-extractor.js';

export const compendiumRouter = express.Router();

/**
 * Validates that a compendium route parameter contains only safe alphanumeric/hyphen/underscore characters
 * and prevents directory traversal attacks.
 */
export function isValidCompendiumParam(param) {
    if (!param || typeof param !== 'string') return false;
    if (param.includes('\0') || param.includes('..') || param.includes('/') || param.includes('\\')) {
        return false;
    }
    return /^[a-zA-Z0-9_\-]+$/.test(param);
}

// --- Spells Caches & Handlers ---
let gzippedSpellsCatalogBuf = null;
let spellsCatalogEtag = null;
let rawSpellsCatalogData = null;
let rawSpellsCatalogMtime = 0;
let gzippedSpellsCatalogMtime = 0;

function getRawSpellsCatalog() {
    const catPath = path.join(VTT_DATA_DIR, 'spells-catalog.json');
    if (fs.existsSync(catPath)) {
        try {
            const stat = fs.statSync(catPath);
            if (!rawSpellsCatalogData || stat.mtimeMs !== rawSpellsCatalogMtime) {
                rawSpellsCatalogMtime = stat.mtimeMs;
                rawSpellsCatalogData = JSON.parse(fs.readFileSync(catPath, 'utf8'));
            }
            return rawSpellsCatalogData;
        } catch (e) {}
    }
    return [];
}

export function loadGzippedSpellsCatalog() {
    try {
        const catPath = path.join(VTT_DATA_DIR, 'spells-catalog.json');
        if (fs.existsSync(catPath)) {
            const stat = fs.statSync(catPath);
            if (!gzippedSpellsCatalogBuf || stat.mtimeMs !== gzippedSpellsCatalogMtime) {
                gzippedSpellsCatalogMtime = stat.mtimeMs;
                const raw = fs.readFileSync(catPath);
                gzippedSpellsCatalogBuf = zlib.gzipSync(raw, { level: 9 });
                spellsCatalogEtag = `W/"${gzippedSpellsCatalogBuf.length}-${stat.mtimeMs}"`;
            }
        }
    } catch (e) {
        console.error('Error loading gzipped spells catalog cache:', e);
    }
}
loadGzippedSpellsCatalog();

const MAX_SPELL_PARTITION_CACHE_ENTRIES = 32;
const spellPartitionCache = new Map();
let spellPartitionHits = 0;
let spellPartitionMisses = 0;
let spellPartitionEvictions = 0;

function setSpellPartitionCacheEntry(key, val, maxEntries = MAX_SPELL_PARTITION_CACHE_ENTRIES) {
    if (spellPartitionCache.has(key)) {
        spellPartitionCache.delete(key);
    } else if (spellPartitionCache.size >= maxEntries) {
        const oldestKey = spellPartitionCache.keys().next().value;
        if (oldestKey !== undefined) {
            spellPartitionCache.delete(oldestKey);
            spellPartitionEvictions++;
        }
    }
    spellPartitionCache.set(key, val);
}

export function getSpellPartitionCacheStats() {
    return {
        size: spellPartitionCache.size,
        maxEntries: MAX_SPELL_PARTITION_CACHE_ENTRIES,
        hits: spellPartitionHits,
        misses: spellPartitionMisses,
        evictions: spellPartitionEvictions
    };
}

export function getSpellPartition(source, maxEntries = MAX_SPELL_PARTITION_CACHE_ENTRIES) {
    if (!isValidCompendiumParam(source)) return null;
    const srcKey = (source || 'phb').toLowerCase();
    if (spellPartitionCache.has(srcKey)) {
        spellPartitionHits++;
        const cached = spellPartitionCache.get(srcKey);
        spellPartitionCache.delete(srcKey);
        spellPartitionCache.set(srcKey, cached);
        return cached;
    }
    spellPartitionMisses++;
    const partPath = path.join(VTT_DATA_DIR, 'spells-normalized', `spells-${srcKey}.json`);
    if (path.resolve(partPath).startsWith(path.resolve(VTT_DATA_DIR)) && fs.existsSync(partPath)) {
        try {
            const data = JSON.parse(fs.readFileSync(partPath, 'utf8'));
            setSpellPartitionCacheEntry(srcKey, data, maxEntries);
            return data;
        } catch (err) {
            console.error(`Failed to load spell partition for ${srcKey}:`, err);
        }
    }
    const customPartPath = path.join(DATA_DIR, 'sources', 'spells', `${srcKey}.json`);
    if (path.resolve(customPartPath).startsWith(path.resolve(DATA_DIR)) && fs.existsSync(customPartPath)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(customPartPath, 'utf8'));
            const list = extractEntityArray(parsed, 'spells');
            setSpellPartitionCacheEntry(srcKey, list, maxEntries);
            return list;
        } catch (err) {
            console.error(`Failed to load custom spell partition for ${srcKey}:`, err);
        }
    }
    return null;
}

compendiumRouter.get(
    [
        '/api/spells/catalog',
        '/data/spells-catalog.json',
        '/vtt/data/spells-catalog.json',
        '/5etools-src/data/spells-catalog.json'
    ],
    (req, res) => {
        const campId = req.query.campaignId || extractSubdomain(req.headers.host);
        const disabledSet = getDisabledSourcesSet(campId);
        const customSpells = loadCustomEntities('spells');

        if (disabledSet.size === 0 && customSpells.length === 0) {
            loadGzippedSpellsCatalog();
            if (!gzippedSpellsCatalogBuf) return res.status(404).send('Spells catalog not found');
            if (spellsCatalogEtag && req.headers['if-none-match'] === spellsCatalogEtag) {
                return res.status(304).end();
            }
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Cache-Control', 'private, max-age=60, must-revalidate');
            res.setHeader('Vary', 'Accept-Encoding');
            res.setHeader('ETag', spellsCatalogEtag);
            return res.send(gzippedSpellsCatalogBuf);
        }

        const cacheKey = `spells|${[...disabledSet].sort().join(',')}|${customSpells.length}`;
        const cached = filteredCatalogGzipCache.get(cacheKey);
        if (cached) {
            if (req.headers['if-none-match'] === cached.etag) return res.status(304).end();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Cache-Control', 'private, max-age=60, must-revalidate');
            res.setHeader('ETag', cached.etag);
            return res.send(cached.buf);
        }

        const raw = getRawSpellsCatalog();
        const filtered = raw.filter((sp) => !disabledSet.has(String(sp.source || 'PHB').toUpperCase()));
        for (const cs of customSpells) {
            if (!disabledSet.has(String(cs.source).toUpperCase())) {
                const genId =
                    cs.id ||
                    `spell_${(cs.name || 'unnamed').toLowerCase().replace(/[^a-z0-9]/g, '_')}_${(cs.source || 'mybrew').toLowerCase()}`;
                filtered.push({
                    id: genId,
                    name: cs.name || 'Unnamed Spell',
                    source: cs.source || 'MYBREW',
                    level: cs.level !== undefined ? parseInt(cs.level, 10) || 0 : 0,
                    school: cs.school || 'A',
                    time: cs.time || [{ number: 1, unit: 'action' }],
                    range: cs.range || { type: 'point' },
                    duration: cs.duration || [{ type: 'instant' }]
                });
            }
        }

        gzipAsync(Buffer.from(JSON.stringify(filtered)))
            .then((buf) => {
                const etag = `"spells-f-${buf.length}-${customSpells.length}"`;
                setFilteredCache(cacheKey, { buf, etag });
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.setHeader('Content-Encoding', 'gzip');
                res.setHeader('Cache-Control', 'private, max-age=60, must-revalidate');
                res.setHeader('ETag', etag);
                res.send(buf);
            })
            .catch(() => res.status(500).send('Failed to compress spells catalog'));
    }
);

compendiumRouter.get('/api/spell/:source/:id', (req, res) => {
    const { source, id } = req.params;
    if (!isValidCompendiumParam(source)) {
        return res.status(400).json({ error: 'Invalid source parameter' });
    }
    const partition = getSpellPartition(source);
    if (!partition) {
        return res.status(404).json({ error: `Spell source '${source}' not found` });
    }

    const cleanId = id.toLowerCase();
    const spell = partition.find(
        (sp) =>
            sp.id?.toLowerCase() === cleanId ||
            sp.name?.toLowerCase() === cleanId ||
            sp.id?.toLowerCase() === `sp_${cleanId}_${source.toLowerCase()}`
    );

    if (!spell) {
        return res.status(404).json({ error: `Spell '${id}' not found in source '${source}'` });
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(spell);
});

compendiumRouter.get('/api/spell/partition/:source', (req, res) => {
    const { source } = req.params;
    if (!isValidCompendiumParam(source)) {
        return res.status(400).json({ error: 'Invalid source parameter' });
    }
    const partition = getSpellPartition(source);
    if (!partition) {
        return res.status(404).json({ error: `Spell partition '${source}' not found` });
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(partition);
});

// --- Items Caches & Handlers ---
let gzippedItemsCatalogBuf = null;
let itemsCatalogEtag = null;
let rawItemsCatalogData = null;
let rawItemsCatalogMtime = 0;
let gzippedItemsCatalogMtime = 0;

function getRawItemsCatalog() {
    const catPath = path.join(VTT_DATA_DIR, 'items-catalog.json');
    if (fs.existsSync(catPath)) {
        try {
            const stat = fs.statSync(catPath);
            if (!rawItemsCatalogData || stat.mtimeMs !== rawItemsCatalogMtime) {
                rawItemsCatalogMtime = stat.mtimeMs;
                rawItemsCatalogData = JSON.parse(fs.readFileSync(catPath, 'utf8'));
            }
            return rawItemsCatalogData;
        } catch (e) {}
    }
    return [];
}

export function loadGzippedItemsCatalog() {
    try {
        const catPath = path.join(VTT_DATA_DIR, 'items-catalog.json');
        if (fs.existsSync(catPath)) {
            const stat = fs.statSync(catPath);
            if (!gzippedItemsCatalogBuf || stat.mtimeMs !== gzippedItemsCatalogMtime) {
                gzippedItemsCatalogMtime = stat.mtimeMs;
                const raw = fs.readFileSync(catPath);
                gzippedItemsCatalogBuf = zlib.gzipSync(raw, { level: 9 });
                itemsCatalogEtag = `W/"${gzippedItemsCatalogBuf.length}-${stat.mtimeMs}"`;
            }
        }
    } catch (e) {
        console.error('Error loading gzipped items catalog cache:', e);
    }
}
loadGzippedItemsCatalog();

const itemPartitionCache = new Map();

function getItemPartition(source) {
    if (!isValidCompendiumParam(source)) return null;
    const srcKey = (source || 'phb').toLowerCase();
    if (itemPartitionCache.has(srcKey)) {
        return itemPartitionCache.get(srcKey);
    }
    const partPath = path.join(VTT_DATA_DIR, 'items-normalized', `items-${srcKey}.json`);
    if (path.resolve(partPath).startsWith(path.resolve(VTT_DATA_DIR)) && fs.existsSync(partPath)) {
        try {
            const data = JSON.parse(fs.readFileSync(partPath, 'utf8'));
            itemPartitionCache.set(srcKey, data);
            return data;
        } catch (err) {
            console.error(`Failed to load item partition for ${srcKey}:`, err);
        }
    }
    const customPartPath = path.join(DATA_DIR, 'sources', 'items', `${srcKey}.json`);
    if (path.resolve(customPartPath).startsWith(path.resolve(DATA_DIR)) && fs.existsSync(customPartPath)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(customPartPath, 'utf8'));
            const list = extractEntityArray(parsed, 'items');
            itemPartitionCache.set(srcKey, list);
            return list;
        } catch (err) {
            console.error(`Failed to load custom item partition for ${srcKey}:`, err);
        }
    }
    return null;
}

compendiumRouter.get(
    [
        '/api/items/catalog',
        '/data/items-catalog.json',
        '/vtt/data/items-catalog.json',
        '/5etools-src/data/items-catalog.json'
    ],
    (req, res) => {
        const campId = req.query.campaignId || extractSubdomain(req.headers.host);
        const disabledSet = getDisabledSourcesSet(campId);
        const customItems = loadCustomEntities('items');

        if (disabledSet.size === 0 && customItems.length === 0) {
            loadGzippedItemsCatalog();
            if (!gzippedItemsCatalogBuf) return res.status(404).send('Items catalog not found');
            if (itemsCatalogEtag && req.headers['if-none-match'] === itemsCatalogEtag) {
                return res.status(304).end();
            }
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Cache-Control', 'private, max-age=60, must-revalidate');
            res.setHeader('Vary', 'Accept-Encoding');
            res.setHeader('ETag', itemsCatalogEtag);
            return res.send(gzippedItemsCatalogBuf);
        }

        const cacheKey = `items|${[...disabledSet].sort().join(',')}|${customItems.length}`;
        const cached = filteredCatalogGzipCache.get(cacheKey);
        if (cached) {
            if (req.headers['if-none-match'] === cached.etag) return res.status(304).end();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Cache-Control', 'private, max-age=60, must-revalidate');
            res.setHeader('ETag', cached.etag);
            return res.send(cached.buf);
        }

        const raw = getRawItemsCatalog();
        const filtered = raw.filter((it) => !disabledSet.has(String(it.source || 'PHB').toUpperCase()));
        for (const ci of customItems) {
            if (!disabledSet.has(String(ci.source).toUpperCase())) {
                const genId =
                    ci.id ||
                    `item_${(ci.name || 'unnamed').toLowerCase().replace(/[^a-z0-9]/g, '_')}_${(ci.source || 'mybrew').toLowerCase()}`;
                filtered.push({
                    id: genId,
                    name: ci.name || 'Unnamed Item',
                    source: ci.source || 'MYBREW',
                    type: ci.type || ci.itemType || 'G',
                    rarity: ci.rarity || 'none',
                    value: ci.value || 0
                });
            }
        }

        gzipAsync(Buffer.from(JSON.stringify(filtered)))
            .then((buf) => {
                const etag = `"items-f-${buf.length}-${customItems.length}"`;
                setFilteredCache(cacheKey, { buf, etag });
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.setHeader('Content-Encoding', 'gzip');
                res.setHeader('Cache-Control', 'private, max-age=60, must-revalidate');
                res.setHeader('ETag', etag);
                res.send(buf);
            })
            .catch(() => res.status(500).send('Failed to compress items catalog'));
    }
);

// Fast paginated/filtered server-side item search (avoids downloading full 13.4MB+ catalog)
let rawItemsIndexData = null;
let rawItemsIndexMtime = 0;
function getRawItemsIndex() {
    const idxPath = path.join(VTT_DATA_DIR, 'items-index.json');
    if (fs.existsSync(idxPath)) {
        try {
            const stat = fs.statSync(idxPath);
            if (!rawItemsIndexData || stat.mtimeMs !== rawItemsIndexMtime) {
                rawItemsIndexMtime = stat.mtimeMs;
                rawItemsIndexData = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
            }
            return rawItemsIndexData;
        } catch (_) {}
    }
    return getRawItemsCatalog();
}

const SERVER_RARITY_ORDER = {
    none: 0,
    mundane: 0,
    '': 0,
    common: 1,
    uncommon: 2,
    rare: 3,
    'very rare': 4,
    legendary: 5,
    artifact: 6,
    varies: 7,
    'unknown (magic)': 8,
    unknown: 9
};

compendiumRouter.get('/api/items/search', (req, res) => {
    const q = String(req.query.q || '')
        .trim()
        .toLowerCase();
    const mode = String(req.query.mode || 'all')
        .trim()
        .toLowerCase();
    const typeFilter = String(req.query.type || '')
        .trim()
        .toLowerCase();
    const rarityFilter = String(req.query.rarity || '')
        .trim()
        .toLowerCase();
    const sourceFilter = String(req.query.source || '')
        .trim()
        .toUpperCase();
    const sortCol = String(req.query.sortCol || 'name')
        .trim()
        .toLowerCase();
    const sortDir = String(req.query.sortDir || 'asc')
        .trim()
        .toLowerCase();
    const includeFacets = req.query.includeFacets === '1' || req.query.includeFacets === 'true';
    const limit = Math.max(1, Math.min(250, parseInt(req.query.limit, 10) || 50));
    const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);

    const disabledSet = getDisabledSourcesSet(req.query.campaignId || null);
    const baseItems = getRawItemsIndex();
    const customItems = loadCustomEntities('items');
    const combined = baseItems.slice();
    for (const ci of customItems) {
        if (!ci || typeof ci !== 'object') continue;
        const genId =
            ci.id ||
            `item_${(ci.name || 'unnamed').toLowerCase().replace(/[^a-z0-9]/g, '_')}_${(ci.source || 'mybrew').toLowerCase()}`;
        combined.push({
            id: genId,
            name: ci.name || 'Unnamed Item',
            source: ci.source || 'MYBREW',
            type: ci.type || ci.itemType || 'G',
            rawType: ci.rawType || ci.type || 'G',
            rarity: ci.rarity || 'none',
            value: ci.value || 0,
            weight: ci.weight || 0
        });
    }

    const facetTypes = includeFacets ? new Set() : null;
    const facetSources = includeFacets ? new Set() : null;
    const matches = [];
    for (let i = 0; i < combined.length; i++) {
        const it = combined[i];
        if (it.type === 'GV' || String(it.type).startsWith('GV|')) continue;
        const src = String(it.source || 'PHB').toUpperCase();
        if (disabledSet.has(src)) continue;

        if (includeFacets) {
            if (it.type) facetTypes.add(it.type);
            else if (it.weaponCategory) facetTypes.add(it.weaponCategory);
            if (it.source) facetSources.add(it.source);
        }

        const normRarity = String(it.rarity || 'none')
            .trim()
            .toLowerCase();
        const isMundane = !normRarity || normRarity === 'none' || normRarity === 'mundane';
        if (mode === 'mundane' && !isMundane) continue;
        if (mode === 'magic' && isMundane) continue;

        if (sourceFilter && sourceFilter !== 'ALL' && src !== sourceFilter) continue;
        if (typeFilter && typeFilter !== 'all') {
            const t = String(it.type || it.weaponCategory || '').toLowerCase();
            const rt = String(it.rawType || '').toLowerCase();
            if (t !== typeFilter && rt !== typeFilter) continue;
        }
        if (rarityFilter && rarityFilter !== 'all') {
            const effectiveR = isMundane ? 'none' : normRarity;
            if (effectiveR !== rarityFilter) continue;
        }
        if (q) {
            const nameL = String(it.name || '').toLowerCase();
            const typeL = String(it.type || it.weaponCategory || '').toLowerCase();
            const srcL = String(it.source || '').toLowerCase();
            if (!nameL.includes(q) && !typeL.includes(q) && !srcL.includes(q)) continue;
        }
        matches.push(it);
    }

    if (sortCol === 'rarity') {
        matches.sort((a, b) => {
            const ra = SERVER_RARITY_ORDER[String(a.rarity || 'none').toLowerCase()] ?? 99;
            const rb = SERVER_RARITY_ORDER[String(b.rarity || 'none').toLowerCase()] ?? 99;
            if (ra !== rb) return sortDir === 'asc' ? ra - rb : rb - ra;
            return String(a.name || '').localeCompare(String(b.name || ''));
        });
    } else if (sortDir === 'desc') {
        matches.sort((a, b) => String(b.name || '').localeCompare(String(a.name || '')));
    }

    const payload = {
        total: matches.length,
        offset,
        limit,
        items: matches.slice(offset, offset + limit)
    };
    if (includeFacets) {
        payload.facets = {
            types: Array.from(facetTypes).sort((a, b) => a.localeCompare(b)),
            sources: Array.from(facetSources).sort((a, b) => a.localeCompare(b))
        };
    }
    res.json(payload);
});

compendiumRouter.get('/api/item/:source/:id', (req, res) => {
    const { source, id } = req.params;
    if (!isValidCompendiumParam(source)) {
        return res.status(400).json({ error: 'Invalid source parameter' });
    }
    const partition = getItemPartition(source);
    if (!partition) {
        return res.status(404).json({ error: `Item source '${source}' not found` });
    }

    const cleanId = id.toLowerCase();
    const item = partition.find(
        (it) =>
            it.id?.toLowerCase() === cleanId ||
            it.name?.toLowerCase() === cleanId ||
            it.id?.toLowerCase() === `it_${cleanId}_${source.toLowerCase()}`
    );

    if (!item) {
        return res.status(404).json({ error: `Item '${id}' not found in source '${source}'` });
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(item);
});

// --- Generic Compendium Partitions (Classes, Races, Feats, Backgrounds) ---
const compendiumPartitionCache = new Map();

function getCompendiumPartition(type, source) {
    if (!isValidCompendiumParam(type) || !isValidCompendiumParam(source)) return null;
    let cleanType = (type || '').toLowerCase();
    if (cleanType === 'optionalfeature') cleanType = 'optionalfeatures';
    const srcKey = (source || 'phb').toLowerCase();
    const cacheKey = `${cleanType}:${srcKey}`;
    if (compendiumPartitionCache.has(cacheKey)) {
        return compendiumPartitionCache.get(cacheKey);
    }
    const partPath = path.join(VTT_DATA_DIR, `${cleanType}-normalized`, `${cleanType}-${srcKey}.json`);
    if (path.resolve(partPath).startsWith(path.resolve(VTT_DATA_DIR)) && fs.existsSync(partPath)) {
        try {
            const data = JSON.parse(fs.readFileSync(partPath, 'utf8'));
            compendiumPartitionCache.set(cacheKey, data);
            return data;
        } catch (err) {
            console.error(`Failed to load compendium partition ${cacheKey}:`, err);
        }
    }
    const customPartPath = path.join(DATA_DIR, 'sources', cleanType, `${srcKey}.json`);
    if (path.resolve(customPartPath).startsWith(path.resolve(DATA_DIR)) && fs.existsSync(customPartPath)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(customPartPath, 'utf8'));
            const list = extractEntityArray(parsed, cleanType);
            compendiumPartitionCache.set(cacheKey, list);
            return list;
        } catch (err) {
            console.error(`Failed to load custom compendium partition ${cacheKey}:`, err);
        }
    }
    return null;
}

function parseEquipmentTextToData(rawEquip) {
    if (!rawEquip) {
        return { fixedItems: [], fixedGold: 0, choiceSets: [] };
    }
    let fixedGold = 0;
    const fixedItems = [];

    if (Array.isArray(rawEquip)) {
        for (const entry of rawEquip) {
            if (typeof entry === 'string') {
                const sub = parseEquipmentTextToData(entry);
                fixedGold += sub.fixedGold;
                fixedItems.push(...sub.fixedItems);
            } else if (entry && typeof entry === 'object') {
                if (entry.special) {
                    const sub = parseEquipmentTextToData(entry.special);
                    fixedGold += sub.fixedGold;
                    fixedItems.push(...sub.fixedItems);
                } else if (entry.item) {
                    const qty = parseInt(entry.quantity, 10) || 1;
                    const name = typeof entry.item === 'string' ? entry.item.split('|')[0] : 'Item';
                    fixedItems.push({ name, quantity: qty, type: 'item' });
                }
            }
        }
        return { fixedItems, fixedGold, choiceSets: [] };
    }

    if (typeof rawEquip !== 'string') {
        return { fixedItems: [], fixedGold: 0, choiceSets: [] };
    }

    let clean = rawEquip.trim();
    const goldMatch = clean.match(/(?:(?:a\s+)?pouch\s+containing\s+)?(\d+)\s*(?:gp|gold(?:\s*pieces?)?)/i);
    if (goldMatch) {
        fixedGold = parseInt(goldMatch[1], 10) || 0;
        clean = clean.replace(goldMatch[0], '').replace(/,\s*,/g, ',').trim();
    }

    const parts = clean
        .split(/(?:,\s*(?:and\s+)?|;\s*|\s+and\s+(?:a|an|the)?\s*)/i)
        .map((s) => s.replace(/^[,\s\.]+|[,\s\.]+$/g, ''))
        .map((s) => s.replace(/^(?:a|an|the|one|set of)\s+/i, '').trim())
        .filter((s) => s.length > 1 && !/^\s*pouch\s*$/i.test(s));

    parts.forEach((part) => {
        const qtyMatch = part.match(/^(\d+)\s+(.*)/);
        if (qtyMatch) {
            fixedItems.push({ name: qtyMatch[2].trim(), quantity: parseInt(qtyMatch[1], 10) || 1, type: 'item' });
        } else {
            fixedItems.push({ name: part, quantity: 1, type: 'item' });
        }
    });

    return { fixedItems, fixedGold, choiceSets: [] };
}

compendiumRouter.get(
    [
        '/api/compendium/:type/catalog',
        '/data/:type-catalog.json',
        '/vtt/data/:type-catalog.json',
        '/5etools-src/data/:type-catalog.json',
        '/api/:type(classes|races|feats|backgrounds)/catalog'
    ],
    (req, res) => {
        let type = req.params.type.replace(/-catalog\.json$/i, '').toLowerCase();
        if (type === 'optionalfeature') type = 'optionalfeatures';
        const campId = req.query.campaignId || extractSubdomain(req.headers.host);
        const disabledSet = getDisabledSourcesSet(campId);
        const customEntries = loadCustomEntities(type);

        const catPath = path.join(VTT_DATA_DIR, `${type}-catalog.json`);
        if (!fs.existsSync(catPath) && customEntries.length === 0) {
            return res.status(404).json({ error: `Compendium catalog '${type}' not found` });
        }

        let items = [];
        if (fs.existsSync(catPath)) {
            const cachedType = compendiumTypeBaseCache.get(type);
            if (cachedType) {
                items = cachedType.items.slice();
            } else {
                try {
                    const parsed = JSON.parse(fs.readFileSync(catPath, 'utf8'));
                    compendiumTypeBaseCache.set(type, { items: parsed });
                    items = parsed.slice();
                } catch (e) {}
            }
        }

        if (disabledSet.size > 0) {
            items = items.filter((it) => !disabledSet.has(String(it.source || 'PHB').toUpperCase()));
            if (type === 'classes') {
                items.forEach((cls) => {
                    if (Array.isArray(cls.subclasses)) {
                        cls.subclasses = cls.subclasses.filter(
                            (sc) => !disabledSet.has(String(sc.source || cls.source || 'PHB').toUpperCase())
                        );
                    }
                });
            }
        }

        for (const ce of customEntries) {
            if (!disabledSet.has(String(ce.source).toUpperCase())) {
                const srcCode = ce.source || 'MYBREW';
                const genId =
                    ce.id ||
                    `${type}_${(ce.name || 'unnamed').toLowerCase().replace(/[^a-z0-9]/g, '_')}_${srcCode.toLowerCase()}`;

                const hydrated = {
                    ...ce,
                    id: genId,
                    name: ce.name || 'Unnamed Entry',
                    source: srcCode
                };

                if (type === 'races') {
                    hydrated.raceName = ce.raceName || ce.name || 'Unnamed Race';
                    hydrated.subraceName = ce.subraceName || null;
                    hydrated.size = Array.isArray(ce.size) ? ce.size[0] : ce.size || 'M';
                    const walk =
                        typeof ce.speed === 'object'
                            ? ce.speed.walk || 30
                            : parseInt(ce.speed || ce.speedWalk, 10) || 30;
                    const fly = typeof ce.speed === 'object' ? ce.speed.fly || 0 : parseInt(ce.speedFly, 10) || 0;
                    const swim = typeof ce.speed === 'object' ? ce.speed.swim || 0 : parseInt(ce.speedSwim, 10) || 0;
                    const climb = typeof ce.speed === 'object' ? ce.speed.climb || 0 : parseInt(ce.speedClimb, 10) || 0;
                    const burrow =
                        typeof ce.speed === 'object' ? ce.speed.burrow || 0 : parseInt(ce.speedBurrow, 10) || 0;
                    hydrated.speed = `${walk} ft` + (fly ? `, fly ${fly} ft` : '') + (swim ? `, swim ${swim} ft` : '');
                    hydrated.speeds = { walk, fly, swim, climb, burrow };
                    hydrated.senses =
                        ce.senses && typeof ce.senses === 'object'
                            ? ce.senses
                            : {
                                  darkvision: parseInt(ce.darkvision, 10) || 0,
                                  blindsight: 0,
                                  truesight: 0,
                                  devilSight: 0
                              };
                    const rawTraits = ce.traits || ce.trait || ce.entries || [];
                    hydrated.traits = Array.isArray(rawTraits)
                        ? rawTraits.map((t, idx) => ({
                              id: t.id || `trait_${genId}_${idx}`,
                              name: t.name || 'Racial Trait',
                              source: srcCode,
                              raceName: hydrated.name,
                              actionType: t.actionType || 'passive',
                              description:
                                  t.description || (Array.isArray(t.entries) ? t.entries.join('\n\n') : t.text || ''),
                              hasCounter: !!t.hasCounter,
                              usesMax: t.usesMax || null,
                              resetType: t.resetType || null,
                              formula: t.formula || '',
                              formulaConfig: t.formulaConfig || null,
                              rawEntries: Array.isArray(t.entries) ? t.entries : [t.text || t.description || '']
                          }))
                        : [];
                    if (!hydrated.ability) {
                        const ai = ce.abilityIncreases || {};
                        hydrated.ability = [
                            {
                                str: ai.str !== undefined ? ai.str : ce.strMod || 0,
                                dex: ai.dex !== undefined ? ai.dex : ce.dexMod || 0,
                                con: ai.con !== undefined ? ai.con : ce.conMod || 0,
                                int: ai.int !== undefined ? ai.int : ce.intMod || 0,
                                wis: ai.wis !== undefined ? ai.wis : ce.wisMod || 0,
                                cha: ai.cha !== undefined ? ai.cha : ce.chaMod || 0
                            }
                        ];
                    }
                } else if (type === 'backgrounds') {
                    const rawSkills = ce.skillProficiencies || ce.skills || '';
                    let skillList = [];
                    if (Array.isArray(rawSkills)) {
                        skillList = rawSkills
                            .map((s) => (typeof s === 'string' ? s : Object.keys(s).filter((k) => k !== 'choose')))
                            .flat();
                    } else if (typeof rawSkills === 'string' && rawSkills.trim()) {
                        skillList = rawSkills
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean);
                    }
                    hydrated.skills = typeof rawSkills === 'string' ? rawSkills : skillList.join(', ');
                    hydrated.skillsData = ce.skillsData || { fixed: skillList, choose: null };

                    const rawTools = ce.toolProficiencies || ce.tools || '';
                    let toolList = [];
                    if (Array.isArray(rawTools)) {
                        toolList = rawTools
                            .map((t) => (typeof t === 'string' ? t : Object.keys(t).filter((k) => k !== 'choose')))
                            .flat();
                    } else if (typeof rawTools === 'string' && rawTools.trim()) {
                        toolList = rawTools
                            .split(',')
                            .map((t) => t.trim())
                            .filter(Boolean);
                    }
                    hydrated.tools = typeof rawTools === 'string' ? rawTools : toolList.join(', ');
                    hydrated.toolsData = ce.toolsData || { fixed: toolList, choose: null };

                    const featEntry = Array.isArray(ce.entries) ? ce.entries.find((e) => e && e.name) : null;
                    const featName =
                        ce.featureName || featEntry?.name || ce.features?.[0]?.name || `Feature: ${hydrated.name}`;
                    const featDesc =
                        ce.featureDescription ||
                        ce.featureDesc ||
                        (Array.isArray(featEntry?.entries) ? featEntry.entries.join('\n\n') : featEntry?.text) ||
                        ce.features?.[0]?.description ||
                        ce.description ||
                        '';
                    hydrated.features =
                        Array.isArray(ce.features) && ce.features.length > 0
                            ? ce.features
                            : [
                                  {
                                      name: featName,
                                      description: featDesc
                                  }
                              ];
                    hydrated.description = featDesc;
                    const rawEquipment = ce.startingEquipment || ce.equipment || '';
                    hydrated.equipment =
                        typeof rawEquipment === 'string'
                            ? rawEquipment
                            : Array.isArray(rawEquipment)
                              ? rawEquipment
                                    .map((e) => e?.special || e?.item || (typeof e === 'string' ? e : ''))
                                    .filter(Boolean)
                                    .join(', ')
                              : '';
                    hydrated.equipmentData = ce.equipmentData || parseEquipmentTextToData(rawEquipment);
                }

                items.push(hydrated);
            }
        }

        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.json(items);
    }
);

compendiumRouter.get('/api/compendium/:type/:source/:id', (req, res) => {
    const { type, source, id } = req.params;
    if (!isValidCompendiumParam(type) || !isValidCompendiumParam(source)) {
        return res.status(400).json({ error: 'Invalid type or source parameter' });
    }
    const partition = getCompendiumPartition(type, source);
    if (!partition) {
        return res.status(404).json({ error: `Compendium partition '${type}-${source}' not found` });
    }

    const cleanId = id.toLowerCase();
    const entry = partition.find((item) => item.id?.toLowerCase() === cleanId || item.name?.toLowerCase() === cleanId);

    if (!entry) {
        return res.status(404).json({ error: `Entry '${id}' not found in '${type}-${source}'` });
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(entry);
});

// --- Handouts Handlers ---
const handoutPartitionCache = new Map();
let rawHandoutsCatalogData = null;

function getRawHandoutsCatalog() {
    if (rawHandoutsCatalogData) return rawHandoutsCatalogData;
    const catPath = path.join(VTT_DATA_DIR, 'handouts-catalog.json');
    if (fs.existsSync(catPath)) {
        try {
            rawHandoutsCatalogData = JSON.parse(fs.readFileSync(catPath, 'utf8'));
            return rawHandoutsCatalogData;
        } catch (e) {
            console.error('Error loading handouts catalog:', e);
        }
    }
    return [];
}

function getHandoutPartition(source) {
    if (!isValidCompendiumParam(source)) return null;
    const srcKey = (source || '').toLowerCase();
    if (handoutPartitionCache.has(srcKey)) {
        return handoutPartitionCache.get(srcKey);
    }
    const partPath = path.join(VTT_DATA_DIR, 'handouts-normalized', `handouts-${srcKey}.json`);
    if (path.resolve(partPath).startsWith(path.resolve(VTT_DATA_DIR)) && fs.existsSync(partPath)) {
        try {
            const data = JSON.parse(fs.readFileSync(partPath, 'utf8'));
            handoutPartitionCache.set(srcKey, data);
            return data;
        } catch (err) {
            console.error(`Failed to load handout partition for ${srcKey}:`, err);
        }
    }
    return null;
}

function loadCustomAdventureSources() {
    const advDir = path.join(DATA_DIR, 'sources', 'adventures');
    if (!fs.existsSync(advDir)) return [];
    const cfg = loadSourcesConfig() || {};
    const metaList = Array.isArray(cfg.customSources) ? cfg.customSources : [];
    const out = [];
    for (const file of fs.readdirSync(advDir)) {
        if (!file.endsWith('.json')) continue;
        try {
            const raw = JSON.parse(fs.readFileSync(path.join(advDir, file), 'utf8'));
            const meta = metaList.find((m) => m.category === 'adventures' && m.fileName === file) || {};
            const code = String(
                meta.id || meta.code || raw?.adventure?.[0]?.id || file.replace(/\.json$/i, '')
            ).toUpperCase();
            out.push({
                code,
                fileName: file,
                name: meta.name || raw?.adventure?.[0]?.name || code,
                author: meta.author || '',
                imageBaseUrl: meta.imageBaseUrl || '',
                stripImgPrefix: Boolean(meta.stripImgPrefix),
                data: raw
            });
        } catch (_) {}
    }
    return out;
}

compendiumRouter.get(
    ['/api/handouts/catalog', '/data/handouts-catalog.json', '/vtt/data/handouts-catalog.json'],
    (req, res) => {
        const catalog = [...getRawHandoutsCatalog()];
        const existingIds = new Set(catalog.map((c) => String(c.id || c.source || '').toUpperCase()));
        for (const adv of loadCustomAdventureSources()) {
            if (existingIds.has(adv.code)) continue;
            const { catalogEntry } = extractHandoutsFromAdventure(adv.data, adv.code, {
                name: adv.name,
                author: adv.author
            });
            if (catalogEntry && catalogEntry.handoutCount > 0) {
                catalog.push(catalogEntry);
                existingIds.add(adv.code);
            }
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.json(catalog);
    }
);

compendiumRouter.get('/api/handouts/:source', (req, res) => {
    const { source } = req.params;
    if (!isValidCompendiumParam(source)) {
        return res.status(400).json({ error: 'Invalid source parameter' });
    }
    const partition = getHandoutPartition(source);
    if (partition) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.json(partition);
    }
    const srcLower = source.toLowerCase();
    const adv = loadCustomAdventureSources().find((a) => a.code.toLowerCase() === srcLower);
    if (adv) {
        const { handouts } = extractHandoutsFromAdventure(adv.data, adv.code, {
            name: adv.name,
            author: adv.author
        });
        if (adv.imageBaseUrl) {
            for (const h of handouts) {
                if (h.url && !/^(https?:|data:|blob:)/i.test(h.url)) {
                    const localAsset = path.join(ASSETS_DIR, h.url.replace(/^\/+/, ''));
                    if (!fs.existsSync(localAsset)) {
                        h.url = resolveRemoteImageUrl(h.url, adv.imageBaseUrl, adv.stripImgPrefix);
                    }
                }
            }
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.json(handouts);
    }
    return res.status(404).json({ error: `Handout source partition '${source}' not found` });
});

compendiumRouter.get(['/data/generated/gendata-maps.json', '/vtt/data/generated/gendata-maps.json'], (req, res) => {
    let baseMaps = {};
    const builtPath = path.join(VTT_DATA_DIR, 'generated', 'gendata-maps.json');
    if (fs.existsSync(builtPath)) {
        try {
            baseMaps = JSON.parse(fs.readFileSync(builtPath, 'utf8'));
        } catch (_) {}
    }
    for (const adv of loadCustomAdventureSources()) {
        const entry = extractMapCatalogFromAdventure(adv.data, adv.code, {
            name: adv.name,
            author: adv.author,
            imageBaseUrl: adv.imageBaseUrl,
            stripImgPrefix: adv.stripImgPrefix
        });
        if (entry && entry.id) {
            const targetLower = entry.id.toLowerCase();
            const existingKey = Object.keys(baseMaps).find((k) => k.toLowerCase() === targetLower);
            baseMaps[existingKey || entry.id] = existingKey ? { ...entry, id: existingKey } : entry;
        }
    }
    if (Object.keys(baseMaps).length === 0) {
        return res.status(404).json({ error: 'No map catalog available' });
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.json(baseMaps);
});

compendiumRouter.get(
    ['/data/adventure/adventure-:source.json', '/vtt/data/adventure/adventure-:source.json'],
    (req, res, next) => {
        const srcLower = String(req.params.source || '').toLowerCase();
        if (!isValidCompendiumParam(srcLower)) return next();
        const builtPath = path.join(VTT_DATA_DIR, 'adventure', `adventure-${srcLower}.json`);
        if (fs.existsSync(builtPath)) return next();
        const adv = loadCustomAdventureSources().find((a) => a.code.toLowerCase() === srcLower);
        if (!adv) return next();
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.json(normalizeAdventureDataPayload(adv.data));
    }
);

compendiumRouter.get(['/img/adventure/*', '/vtt/img/adventure/*'], (req, res, next) => {
    const rel = String(req.params[0] || '')
        .replace(/\\/g, '/')
        .replace(/^\/+/, '');
    if (!rel || rel.includes('..')) return next();
    const localAsset = path.resolve(ASSETS_DIR, 'img', 'adventure', rel);
    const allowedRoot = path.resolve(ASSETS_DIR, 'img', 'adventure');
    if (localAsset.startsWith(allowedRoot) && fs.existsSync(localAsset)) {
        return res.sendFile(localAsset);
    }
    return next();
});

compendiumRouter.get(
    ['/img/bestiary/tokens/*', '/vtt/img/bestiary/tokens/*', '/play/img/bestiary/tokens/*'],
    (req, res, next) => {
        const rel = String(req.params[0] || '')
            .replace(/\\/g, '/')
            .replace(/^\/+/, '');
        if (!rel || rel.includes('..')) return next();
        const localAsset = path.resolve(ASSETS_DIR, 'img', 'bestiary', 'tokens', rel);
        const allowedRoot = path.resolve(ASSETS_DIR, 'img', 'bestiary', 'tokens');
        if (localAsset.startsWith(allowedRoot) && fs.existsSync(localAsset)) {
            return res.sendFile(localAsset);
        }
        return next();
    }
);

// Endpoint to get disabled sources for campaign/global
compendiumRouter.get('/api/sources/disabled', (req, res) => {
    const campId = req.query.campaignId || extractSubdomain(req.headers.host);
    const disabledSet = getDisabledSourcesSet(campId);
    res.json({ disabledSources: Array.from(disabledSet) });
});

// --- Bestiary Caches & Handlers ---
let gzippedBestiaryCatalogBuf = null;
let bestiaryCatalogEtag = null;
let rawBestiaryCatalogData = null;
let rawBestiaryCatalogMtime = 0;
let gzippedBestiaryCatalogMtime = 0;

function getRawBestiaryCatalog() {
    const catPath = path.join(VTT_DATA_DIR, 'bestiary-catalog.json');
    if (fs.existsSync(catPath)) {
        try {
            const stat = fs.statSync(catPath);
            if (!rawBestiaryCatalogData || stat.mtimeMs !== rawBestiaryCatalogMtime) {
                rawBestiaryCatalogMtime = stat.mtimeMs;
                rawBestiaryCatalogData = JSON.parse(fs.readFileSync(catPath, 'utf8'));
            }
            return rawBestiaryCatalogData;
        } catch (e) {}
    }
    return [];
}

export function loadGzippedBestiaryCatalog() {
    try {
        const catPath = path.join(VTT_DATA_DIR, 'bestiary-catalog.json');
        if (fs.existsSync(catPath)) {
            const stat = fs.statSync(catPath);
            if (!gzippedBestiaryCatalogBuf || stat.mtimeMs !== gzippedBestiaryCatalogMtime) {
                gzippedBestiaryCatalogMtime = stat.mtimeMs;
                const raw = fs.readFileSync(catPath);
                gzippedBestiaryCatalogBuf = zlib.gzipSync(raw, { level: 9 });
                bestiaryCatalogEtag = `W/"${gzippedBestiaryCatalogBuf.length}-${stat.mtimeMs}"`;
            }
        }
    } catch (e) {
        console.error('Error loading gzipped bestiary catalog cache:', e);
    }
}
loadGzippedBestiaryCatalog();

compendiumRouter.get(
    [
        '/api/bestiary/catalog',
        '/data/bestiary-catalog.json',
        '/vtt/data/bestiary-catalog.json',
        '/5etools-src/data/bestiary-catalog.json'
    ],
    async (req, res) => {
        const campId = req.query.campaignId || extractSubdomain(req.headers.host);
        const disabledSet = getDisabledSourcesSet(campId);
        const customMonstersRaw = loadCustomEntities('bestiary');

        if (disabledSet.size === 0 && customMonstersRaw.length === 0) {
            loadGzippedBestiaryCatalog();
            if (!gzippedBestiaryCatalogBuf) return res.status(404).send('Bestiary catalog not found');
            if (bestiaryCatalogEtag && req.headers['if-none-match'] === bestiaryCatalogEtag) {
                return res.status(304).end();
            }
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Cache-Control', 'private, max-age=60, must-revalidate');
            res.setHeader('Vary', 'Accept-Encoding');
            res.setHeader('ETag', bestiaryCatalogEtag);
            return res.send(gzippedBestiaryCatalogBuf);
        }

        const cacheKey = `bestiary|${[...disabledSet].sort().join(',')}|${customMonstersRaw.length}`;
        const cached = filteredCatalogGzipCache.get(cacheKey);
        if (cached) {
            if (req.headers['if-none-match'] === cached.etag) return res.status(304).end();
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Content-Encoding', 'gzip');
            res.setHeader('Cache-Control', 'private, max-age=60, must-revalidate');
            res.setHeader('ETag', cached.etag);
            return res.send(cached.buf);
        }

        const raw = getRawBestiaryCatalog();
        const mergedByKey = new Map();
        for (const m of raw) {
            if (disabledSet.has(String(m.source || 'MM').toUpperCase())) continue;
            const key = `${String(m.name || '').toLowerCase()}|${String(m.source || 'MM').toLowerCase()}`;
            mergedByKey.set(key, m);
        }
        const customMonsters = await getNormalizedCustomBestiary(customMonstersRaw);
        for (const cm of customMonsters) {
            if (disabledSet.has(String(cm.source).toUpperCase())) continue;
            const key = `${String(cm.name || '').toLowerCase()}|${String(cm.source || 'MYBREW').toLowerCase()}`;
            mergedByKey.set(key, cm);
        }
        const filtered = Array.from(mergedByKey.values());

        gzipAsync(Buffer.from(JSON.stringify(filtered)))
            .then((buf) => {
                const etag = `"bestiary-f-${buf.length}-${customMonstersRaw.length}"`;
                setFilteredCache(cacheKey, { buf, etag });
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.setHeader('Content-Encoding', 'gzip');
                res.setHeader('Cache-Control', 'private, max-age=60, must-revalidate');
                res.setHeader('ETag', etag);
                res.send(buf);
            })
            .catch(() => res.status(500).send('Failed to compress bestiary catalog'));
    }
);

const creaturePartitionCache = new Map();
let normalizedCustomBestiaryCache = null;

async function lookupServerBaseMonster(name, source) {
    const targetName = String(name || '').toLowerCase();
    const targetSrc = String(source || 'MM').toLowerCase();
    if (!targetName) return null;
    const partPath = path.join(VTT_DATA_DIR, 'bestiary-normalized', `bestiary-${targetSrc}.json`);
    if (path.resolve(partPath).startsWith(path.resolve(VTT_DATA_DIR)) && fs.existsSync(partPath)) {
        try {
            let part = creaturePartitionCache.get(targetSrc);
            if (!part) {
                part = JSON.parse(fs.readFileSync(partPath, 'utf8'));
                creaturePartitionCache.set(targetSrc, part);
            }
            const found = Array.isArray(part)
                ? part.find((m) => String(m?.name || '').toLowerCase() === targetName)
                : null;
            if (found) return found;
        } catch (_) {}
    }
    const catalog = getRawBestiaryCatalog();
    return (
        catalog.find(
            (m) =>
                String(m?.name || '').toLowerCase() === targetName &&
                String(m?.source || '').toLowerCase() === targetSrc
        ) || null
    );
}

async function getNormalizedCustomBestiary(rawListOverride = null) {
    if (!rawListOverride && normalizedCustomBestiaryCache) {
        return normalizedCustomBestiaryCache;
    }
    const rawList = rawListOverride || loadCustomEntities('bestiary');
    if (!rawList.length) {
        if (!rawListOverride) normalizedCustomBestiaryCache = [];
        return [];
    }
    const normalized = await normalizeMonsterList(rawList, 'MYBREW', lookupServerBaseMonster);
    const cfg = loadSourcesConfig() || {};
    const customMeta = Array.isArray(cfg.customSources)
        ? cfg.customSources.filter((c) => c && c.category === 'bestiary' && c.imageBaseUrl)
        : [];
    if (customMeta.length > 0) {
        for (const m of normalized) {
            if (!m.tokenImg || /^(https?:|data:|blob:)/i.test(m.tokenImg)) continue;
            const localAsset = path.join(ASSETS_DIR, m.tokenImg.replace(/^\/+/, ''));
            if (fs.existsSync(localAsset)) continue;
            const srcUpper = String(m.source || '').toUpperCase();
            const meta = customMeta.find((c) => String(c.id || c.code || '').toUpperCase() === srcUpper);
            if (meta?.imageBaseUrl) {
                const remoteTok = resolveRemoteImageUrl(m.tokenImg, meta.imageBaseUrl, Boolean(meta.stripImgPrefix));
                m.tokenImg = remoteTok;
                m.tokenUrl = remoteTok;
            }
        }
    }
    if (!rawListOverride) normalizedCustomBestiaryCache = normalized;
    return normalized;
}

function getCreaturePartition(source) {
    if (!isValidCompendiumParam(source)) return null;
    const srcKey = (source || 'mm').toLowerCase();
    if (creaturePartitionCache.has(srcKey)) {
        return creaturePartitionCache.get(srcKey);
    }
    const partPath = path.join(VTT_DATA_DIR, 'bestiary-normalized', `bestiary-${srcKey}.json`);
    if (path.resolve(partPath).startsWith(path.resolve(VTT_DATA_DIR)) && fs.existsSync(partPath)) {
        try {
            const data = JSON.parse(fs.readFileSync(partPath, 'utf8'));
            creaturePartitionCache.set(srcKey, data);
            return data;
        } catch (err) {
            console.error(`Failed to load bestiary partition for ${srcKey}:`, err);
        }
    }
    const customPartPath = path.join(DATA_DIR, 'sources', 'bestiary', `${srcKey}.json`);
    if (path.resolve(customPartPath).startsWith(path.resolve(DATA_DIR)) && fs.existsSync(customPartPath)) {
        try {
            const parsed = JSON.parse(fs.readFileSync(customPartPath, 'utf8'));
            const list = extractEntityArray(parsed, 'bestiary');
            creaturePartitionCache.set(srcKey, list);
            return list;
        } catch (err) {
            console.error(`Failed to load custom bestiary partition for ${srcKey}:`, err);
        }
    }
    return null;
}

compendiumRouter.get('/api/creature/:source/:id', async (req, res) => {
    const { source, id } = req.params;
    if (!isValidCompendiumParam(source)) {
        return res.status(400).json({ error: 'Invalid source parameter' });
    }
    let partition = getCreaturePartition(source);
    const srcLower = source.toLowerCase();
    const customList = (await getNormalizedCustomBestiary()).filter(
        (m) => String(m.source || '').toLowerCase() === srcLower
    );
    if (customList.length > 0) {
        partition = partition ? [...customList, ...partition] : customList;
    }
    if (!partition) {
        return res.status(404).json({ error: `Bestiary source '${source}' not found` });
    }

    const cleanId = decodeURIComponent(id || '').toLowerCase();
    const normalizedSlug = cleanId.replace(/[^a-z0-9]/g, '_');
    const creature = partition.find((m) => {
        const mId = (m.id || '').toLowerCase();
        const mName = (m.name || '').toLowerCase();
        return (
            mId === cleanId ||
            mName === cleanId ||
            mName === cleanId.replace(/_/g, ' ') ||
            mId === `creature_${normalizedSlug}_${source.toLowerCase()}` ||
            mId === `creature_${cleanId}_${source.toLowerCase()}`
        );
    });

    if (!creature) {
        return res.status(404).json({ error: `Creature '${id}' not found in source '${source}'` });
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(creature);
});

// --- Tables Compendium Handlers ---
let rawTablesCatalogData = null;
let rawTablesFullList = null;
let tablesCatalogEtag = null;

function cleanCompendiumText(str) {
    if (str === null || str === undefined) return '';
    if (typeof str !== 'string') {
        if (typeof str === 'number' || typeof str === 'boolean') return String(str);
        if (typeof str === 'object') {
            if (str.entry) return cleanCompendiumText(str.entry);
            if (str.exact) return String(str.exact);
            if (str.min !== undefined && str.max !== undefined) return `${str.min}–${str.max}`;
            if (str.roll) return cleanCompendiumText(str.roll);
            return '';
        }
    }
    return str.replace(/\{@([a-zA-Z0-9_-]+)\s+([^}]+)\}/g, (m, tag, body) => {
        const parts = body.split('|');
        if (tag === 'card') return parts[0] || '';
        if (parts.length >= 3 && parts[2] && parts[2].length > 4 && !/^[A-Z0-9_-]+$/.test(parts[2])) return parts[2];
        return parts[0] || '';
    });
}

function loadTablesData() {
    if (rawTablesCatalogData && rawTablesFullList) return;
    try {
        const tablesPath = path.join(VTT_DATA_DIR, 'generated', 'gendata-tables.json');
        if (!fs.existsSync(tablesPath)) {
            rawTablesCatalogData = [];
            rawTablesFullList = [];
            return;
        }
        const stat = fs.statSync(tablesPath);
        const raw = JSON.parse(fs.readFileSync(tablesPath, 'utf8'));
        const rawList = Array.isArray(raw?.table) ? raw.table : [];

        // Ensure official Flesh Warping (Demon Ichor) table is indexed
        const hasFleshWarping = rawList.some((t) => (t.name || '').toLowerCase().includes('flesh warping'));
        if (!hasFleshWarping) {
            rawList.push({
                name: 'Flesh Warping (Demon Ichor)',
                source: 'BGDIA',
                dice: '1d100',
                chapter: { name: 'Avernus - Demon Ichor Hazard' },
                colLabels: ['{@dice d100}', 'Effect'],
                rows: [
                    [
                        '01-05',
                        "The color of the target's hair, eyes, and skin becomes blue, red, yellow, or patterned."
                    ],
                    ['06-10', "The target's eyes push out of its head at the end of stalks."],
                    ['11-15', "The target's hands grow claws, which can be used as daggers."],
                    [
                        '16-20',
                        "One of the target's legs grows longer than the other, reducing its walking speed by 10 feet."
                    ],
                    [
                        '21-25',
                        "The target's eyes become beacons, filling a 15-foot cone with dim light when they are open."
                    ],
                    [
                        '26-30',
                        "A pair of wings, either feathered or leathery, sprout from the target's back, granting it a flying speed of 30 feet."
                    ],
                    ['31-35', "The target's ears tear free from its head and scurry away; the target is deafened."],
                    ['36-40', "Two of the target's teeth turn into tusks."],
                    [
                        '41-45',
                        "The target's skin becomes scabby, granting it a +1 bonus to AC but reducing its Charisma by 2 (to a minimum of 1)."
                    ],
                    [
                        '46-50',
                        "The target's arms and legs switch places, preventing the target from moving unless it crawls."
                    ],
                    [
                        '51-55',
                        "The target's arms become tentacles with fingers on the ends, increasing its reach by 5 feet."
                    ],
                    [
                        '56-60',
                        "The target's legs grow incredibly long and springy, increasing its walking speed by 10 feet."
                    ],
                    ['61-65', 'The target grows a whiplike tail, which it can use as a whip.'],
                    ['66-70', "The target's eyes turn black, and it gains darkvision out to a range of 120 feet."],
                    ['71-75', 'The target swells, tripling its weight.'],
                    ['76-80', 'The target becomes thin and skeletal, halving its weight.'],
                    ['81-85', "The target's head doubles in size."],
                    ['86-90', "The target's ears become wings, giving it a flying speed of 5 feet."],
                    [
                        '91-95',
                        "The target's body becomes unusually brittle, causing the target to have vulnerability to bludgeoning, piercing, and slashing damage."
                    ],
                    [
                        '96-00',
                        'The target grows another head, causing it to have advantage on saving throws against being charmed, frightened, or stunned.'
                    ]
                ]
            });
        }

        // Auto-index rollable tables from items.json (e.g. Robe of Useful Items, Bag of Tricks, Wand of Wonder)
        const itemsPath = path.join(VTT_DATA_DIR, 'items.json');
        if (fs.existsSync(itemsPath)) {
            try {
                const itemsData = JSON.parse(fs.readFileSync(itemsPath, 'utf8'));
                const itemList = Array.isArray(itemsData?.item) ? itemsData.item : [];
                for (const it of itemList) {
                    if (!it.entries || !Array.isArray(it.entries)) continue;
                    for (const entry of it.entries) {
                        if (
                            entry &&
                            typeof entry === 'object' &&
                            entry.type === 'table' &&
                            Array.isArray(entry.rows) &&
                            entry.rows.length > 0
                        ) {
                            const baseName = cleanCompendiumText(
                                entry.caption || entry.name || entry.data?.genTables?.tableName || `${it.name} Effects`
                            ).trim();
                            const finalTableName = baseName.toLowerCase().includes((it.name || '').toLowerCase())
                                ? baseName
                                : `${it.name} — ${baseName}`;

                            // Prevent duplicate entries if already in rawList
                            const alreadyExists = rawList.some(
                                (t) => (t.name || '').toLowerCase() === finalTableName.toLowerCase()
                            );
                            if (!alreadyExists) {
                                let diceFormula = '1d20';
                                if (Array.isArray(entry.colLabels) && entry.colLabels.length > 0) {
                                    const firstCol = cleanCompendiumText(entry.colLabels[0]).trim();
                                    if (/^d\d+/i.test(firstCol)) {
                                        diceFormula = `1${firstCol.toLowerCase()}`;
                                    } else if (/^\d+d\d+/i.test(firstCol)) {
                                        diceFormula = firstCol.toLowerCase();
                                    } else {
                                        diceFormula = `1d${entry.rows.length}`;
                                    }
                                } else {
                                    diceFormula = `1d${entry.rows.length}`;
                                }

                                rawList.push({
                                    name: finalTableName,
                                    source: (it.source || 'DMG').toUpperCase(),
                                    dice: diceFormula,
                                    chapter: { name: `Magic Items - ${it.name}` },
                                    colLabels: entry.colLabels || ['Roll', 'Effect'],
                                    rows: entry.rows
                                });
                            }
                        }
                    }
                }
            } catch (itemErr) {
                console.error('Error auto-indexing item tables:', itemErr);
            }
        }

        rawTablesFullList = rawList;

        rawTablesCatalogData = rawList.map((tbl, idx) => {
            let diceLabel = '1d20';
            if (Array.isArray(tbl.colLabels) && tbl.colLabels.length > 0) {
                const firstCol = cleanCompendiumText(tbl.colLabels[0]).trim();
                if (/^d\d+/i.test(firstCol) || /^\d+d\d+/i.test(firstCol)) {
                    diceLabel = firstCol;
                } else if (Array.isArray(tbl.rows) && tbl.rows.length > 0) {
                    diceLabel = `1d${tbl.rows.length}`;
                }
            } else if (Array.isArray(tbl.rows) && tbl.rows.length > 0) {
                diceLabel = `1d${tbl.rows.length}`;
            }

            return {
                id: `ctable_${idx}`,
                name: tbl.name || tbl.caption || `Table #${idx + 1}`,
                source: (tbl.source || 'PHB').toUpperCase(),
                dice: diceLabel,
                rowCount: Array.isArray(tbl.rows) ? tbl.rows.length : 0,
                chapter: tbl.chapter?.name || ''
            };
        });

        tablesCatalogEtag = `W/"${rawTablesCatalogData.length}-${stat.mtimeMs}"`;
    } catch (err) {
        console.error('Error loading compendium tables:', err);
        rawTablesCatalogData = [];
        rawTablesFullList = [];
    }
}

compendiumRouter.get(['/api/tables/catalog', '/data/tables-catalog.json'], (req, res) => {
    loadTablesData();
    const campId = req.query.campaignId || extractSubdomain(req.headers.host);
    const disabledSet = getDisabledSourcesSet(campId);

    let catalog = rawTablesCatalogData.filter((t) => !disabledSet.has(t.source));

    if (req.query.q) {
        const query = req.query.q.toLowerCase().trim();
        catalog = catalog.filter(
            (t) =>
                (t.name && t.name.toLowerCase().includes(query)) || (t.source && t.source.toLowerCase().includes(query))
        );
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (!req.query.q) {
        res.setHeader('Cache-Control', 'public, max-age=600');
        if (tablesCatalogEtag) res.setHeader('ETag', tablesCatalogEtag);
    } else {
        res.setHeader('Cache-Control', 'no-cache');
    }
    res.json(catalog);
});

compendiumRouter.get('/api/tables/:id', (req, res) => {
    loadTablesData();
    const id = req.params.id;
    const match = id.match(/^ctable_(\d+)$/);
    if (!match) {
        return res.status(400).json({ error: 'Invalid table ID format' });
    }

    const idx = parseInt(match[1], 10);
    const tbl = rawTablesFullList[idx];
    if (!tbl) {
        return res.status(404).json({ error: 'Table not found' });
    }

    const colLabels = Array.isArray(tbl.colLabels)
        ? tbl.colLabels.map((c) => cleanCompendiumText(c))
        : ['Roll', 'Result'];

    const rows = Array.isArray(tbl.rows)
        ? tbl.rows.map((row) => {
              if (Array.isArray(row)) {
                  return row.map((cell) => cleanCompendiumText(cell));
              }
              return [cleanCompendiumText(row)];
          })
        : [];

    let dice = '1d20';
    if (colLabels.length > 0 && (/^d\d+/i.test(colLabels[0]) || /^\d+d\d+/i.test(colLabels[0]))) {
        dice = colLabels[0];
    } else if (rows.length > 0) {
        dice = `1d${rows.length}`;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json({
        id: `ctable_${idx}`,
        name: tbl.name || tbl.caption || `Table #${idx + 1}`,
        source: (tbl.source || 'PHB').toUpperCase(),
        dice,
        colLabels,
        rows
    });
});

// --- Card Decks Compendium Handlers ---
let compendiumDecksCache = null;

function loadCompendiumDecksData() {
    if (compendiumDecksCache) return compendiumDecksCache;

    const decks = [];

    // 1. Curse of Strahd Tarokka Deck
    try {
        const cosPath = path.join(VTT_DATA_DIR, 'adventure', 'adventure-cos.json');
        if (fs.existsSync(cosPath)) {
            const adv = JSON.parse(fs.readFileSync(cosPath, 'utf8'));
            const appE = adv.data?.find((d) => (d.name || '').includes('Appendix E'));
            if (appE && Array.isArray(appE.entries)) {
                const highDeckSec = appE.entries.find((e) => e.name === 'High Deck');
                const commonDeckSec = appE.entries.find((e) => e.name === 'Common Deck');

                const cards = [];

                // Extract High Deck
                if (highDeckSec) {
                    const tableEntry = highDeckSec.entries?.find((e) => e.type === 'table');
                    if (tableEntry && Array.isArray(tableEntry.rows)) {
                        tableEntry.rows.forEach((row, idx) => {
                            const name = cleanCompendiumText(row[0]).trim();
                            const desc = cleanCompendiumText(row[1]).trim();
                            cards.push({
                                id: `card_tarokka_high_${idx + 1}`,
                                name,
                                suit: 'High Deck',
                                number: idx + 1,
                                description: desc
                            });
                        });
                    }
                }

                // Extract Common Deck Suits
                if (commonDeckSec && Array.isArray(commonDeckSec.entries)) {
                    commonDeckSec.entries.forEach((sec) => {
                        const suitName = sec.name; // Swords, Stars, Coins, Glyphs
                        const suitTable = sec.entries?.find((e) => e.type === 'table');
                        if (suitTable && Array.isArray(suitTable.rows)) {
                            suitTable.rows.forEach((row, rIdx) => {
                                const rank = cleanCompendiumText(row[0]).trim();
                                const name = cleanCompendiumText(row[1]).trim();
                                const desc = cleanCompendiumText(row[2]).trim();
                                cards.push({
                                    id: `card_tarokka_${(suitName || 'common').toLowerCase()}_${rIdx + 1}`,
                                    name: `${rank} (${name})`,
                                    cardTitle: name,
                                    rank,
                                    suit: suitName,
                                    number: rIdx + 1,
                                    description: desc
                                });
                            });
                        }
                    });
                }

                if (cards.length > 0) {
                    decks.push({
                        id: 'cdeck_tarokka',
                        name: 'Curse of Strahd Tarokka Deck',
                        source: 'COS',
                        cardCount: cards.length,
                        description:
                            'The ancient 54-card fortune-telling deck used by the Vistani in Barovia to divine fates and locations.',
                        theme: 'tarokka',
                        cards
                    });
                }
            }
        }
    } catch (err) {
        console.error('Error compiling Tarokka deck:', err);
    }

    // 2. Deck of Many Things
    decks.push({
        id: 'cdeck_many_things',
        name: 'Deck of Many Things',
        source: 'DMG',
        cardCount: 22,
        description:
            'A legendary wondrous artifact containing 22 cards of immense, reality-altering fortunes and cataclysms.',
        theme: 'many_things',
        cards: [
            {
                id: 'domt_sun',
                name: 'The Sun',
                suit: 'Fate',
                number: 1,
                description:
                    'You gain 50,000 XP, and a wondrous item (which the DM determines randomly) appears in your hands.'
            },
            {
                id: 'domt_moon',
                name: 'The Moon',
                suit: 'Fate',
                number: 2,
                description: 'You are granted the ability to cast the Wish spell 1d3 times.'
            },
            {
                id: 'domt_star',
                name: 'The Star',
                suit: 'Fate',
                number: 3,
                description: 'Increase one of your ability scores by 2. The score can exceed 20 but cannot exceed 24.'
            },
            {
                id: 'domt_comet',
                name: 'The Comet',
                suit: 'Fate',
                number: 4,
                description:
                    'If you single-handedly defeat the next hostile monster or group of monsters you encounter, you gain experience points enough to gain one level. Otherwise, this card has no effect.'
            },
            {
                id: 'domt_fates',
                name: 'The Fates',
                suit: 'Fate',
                number: 5,
                description:
                    "Reality's fabric unravels and spins anew, allowing you to avoid or erase one event as if it never happened. You can use this effect immediately or at any time before you die."
            },
            {
                id: 'domt_throne',
                name: 'The Throne',
                suit: 'Fate',
                number: 6,
                description:
                    'You gain proficiency in the Persuasion skill, and you double your proficiency bonus on checks made with that skill. In addition, you gain rightful ownership of a small keep somewhere in the world.'
            },
            {
                id: 'domt_key',
                name: 'The Key',
                suit: 'Fate',
                number: 7,
                description:
                    'A rare or rarer magic weapon with which you are proficient appears in your hands. The DM chooses the weapon.'
            },
            {
                id: 'domt_knight',
                name: 'The Knight',
                suit: 'Fate',
                number: 8,
                description:
                    'You gain the service of a 4th-level fighter follower who appears in an unoccupied space within 30 feet of you. The follower is of the same race as you and serves you loyally.'
            },
            {
                id: 'domt_gem',
                name: 'The Gem',
                suit: 'Fate',
                number: 9,
                description:
                    'Twenty-five gems worth 2,000 gp each, or fifty gems worth 1,000 gp each, appear at your feet.'
            },
            {
                id: 'domt_jester',
                name: 'The Jester',
                suit: 'Fate',
                number: 10,
                description: 'You gain 10,000 XP, or you can draw two additional cards.'
            },
            {
                id: 'domt_rogue',
                name: 'The Rogue',
                suit: 'Fate',
                number: 11,
                description:
                    "A nonplayer character of the DM's choice becomes secretly hostile toward you, plotting your ruin."
            },
            {
                id: 'domt_void',
                name: 'The Void',
                suit: 'Fate',
                number: 12,
                description:
                    "This black card spells disaster. Your soul is drawn from your body and contained in an object in a place of the DM's choice. Your body becomes incapacitated."
            },
            {
                id: 'domt_skull',
                name: 'The Skull',
                suit: 'Fate',
                number: 13,
                description:
                    'You summon an avatar of death—a ghostly humanoid skeleton clad in a tattered black robe and carrying a spectral scythe. It appears in an unoccupied space within 10 feet of you and attacks you, warning that no one may help you.'
            },
            {
                id: 'domt_ruin',
                name: 'The Ruin',
                suit: 'Fate',
                number: 14,
                description:
                    'All forms of wealth that you carry or own, other than magic items, are immediately lost. Portable property vanishes; businesses, buildings, and land you own are lost in a way that alters reality the least.'
            },
            {
                id: 'domt_euryale',
                name: 'The Euryale',
                suit: 'Fate',
                number: 15,
                description:
                    "The card's medusa-like face curses you. You take a -2 penalty on saving throws while cursed. Only a god or the magic of The Fates card can end this curse."
            },
            {
                id: 'domt_flames',
                name: 'The Flames',
                suit: 'Fate',
                number: 16,
                description:
                    'A powerful fiend becomes your sworn enemy, seeking to torment and ruin you before killing you.'
            },
            {
                id: 'domt_donjon',
                name: 'The Donjon',
                suit: 'Fate',
                number: 17,
                description:
                    'You disappear and become entombed in a state of suspended animation in an extradimensional sphere. Everything you were wearing and carrying remains behind in the space you occupied.'
            },
            {
                id: 'domt_talon',
                name: 'The Talon',
                suit: 'Fate',
                number: 18,
                description:
                    'Every magic item you are wearing or carrying is instantly disintegrated. Artifacts in your possession vanish elsewhere.'
            },
            {
                id: 'domt_idiot',
                name: 'The Idiot',
                suit: 'Fate',
                number: 19,
                description:
                    'Permanently reduce your Intelligence by 1d4 + 1 (to a minimum score of 1). You can draw one additional card beyond your declared draws.'
            },
            {
                id: 'domt_vizier',
                name: 'The Vizier',
                suit: 'Fate',
                number: 20,
                description:
                    'At any one time you choose within one year of drawing this card, you can ask a question in meditation and mentally receive a truthful answer to that question.'
            },
            {
                id: 'domt_balance',
                name: 'The Balance',
                suit: 'Fate',
                number: 21,
                description:
                    'Your mind suffers a wrenching alteration, causing your alignment to change to its diametric opposite.'
            },
            {
                id: 'domt_fool',
                name: 'The Fool',
                suit: 'Fate',
                number: 22,
                description: 'You lose 10,000 XP, discard this card, and must draw one additional card from the deck.'
            }
        ]
    });

    // 3. Deck of Illusions
    decks.push({
        id: 'cdeck_illusions',
        name: 'Deck of Illusions',
        source: 'DMG',
        cardCount: 34,
        description:
            'A magical deck of cards made from parchment. When a card is drawn and thrown to the ground, an illusion of one or more creatures materializes.',
        theme: 'illusions',
        cards: [
            {
                id: 'doi_1',
                name: 'Red Dragon',
                suit: 'Ace of Hearts',
                description: 'Illusion of a terrifying Red Dragon roaring with spectral flame.'
            },
            {
                id: 'doi_2',
                name: 'Knight and Four Guards',
                suit: 'King of Hearts',
                description: 'Illusion of a heavily armored Knight accompanied by four armed guards.'
            },
            {
                id: 'doi_3',
                name: 'Succubus or Incubus',
                suit: 'Queen of Hearts',
                description: 'Illusion of an alluring Fiend with bat-like wings.'
            },
            {
                id: 'doi_4',
                name: 'Druid',
                suit: 'Jack of Hearts',
                description: 'Illusion of an elder Druid wielding a staff of gnarled oak.'
            },
            {
                id: 'doi_5',
                name: 'Cloud Giant',
                suit: '10 of Hearts',
                description: 'Illusion of a towering Cloud Giant shrouded in mist.'
            },
            {
                id: 'doi_6',
                name: 'Ettin',
                suit: '9 of Hearts',
                description: 'Illusion of a bickering, two-headed Ettin wielding massive clubs.'
            },
            {
                id: 'doi_7',
                name: 'Bugbear',
                suit: '8 of Hearts',
                description: 'Illusion of a stealthy Bugbear stalker ready to pounce.'
            },
            {
                id: 'doi_8',
                name: 'Goblin',
                suit: '2 of Hearts',
                description: 'Illusion of a snickering Goblin raider with a rusty shortbow.'
            },
            {
                id: 'doi_9',
                name: 'Beholder',
                suit: 'Ace of Diamonds',
                description: 'Illusion of a floating Beholder with ten writhing eye stalks.'
            },
            {
                id: 'doi_10',
                name: 'Archmage and Apprentice',
                suit: 'King of Diamonds',
                description: 'Illusion of an Archmage in starry robes followed by an eager Apprentice.'
            },
            {
                id: 'doi_11',
                name: 'Night Hag',
                suit: 'Queen of Diamonds',
                description: 'Illusion of a cackling Night Hag carrying a soul bag.'
            },
            {
                id: 'doi_12',
                name: 'Assassin',
                suit: 'Jack of Diamonds',
                description: 'Illusion of a cloaked Assassin coated in venomous daggers.'
            },
            {
                id: 'doi_13',
                name: 'Fire Giant',
                suit: '10 of Diamonds',
                description: 'Illusion of an imposing Fire Giant in forged plate mail.'
            },
            {
                id: 'doi_14',
                name: 'Ogre Mage (Oni)',
                suit: '9 of Diamonds',
                description: 'Illusion of a horned Oni floating above the ground with a massive naginata.'
            },
            {
                id: 'doi_15',
                name: 'Gnoll',
                suit: '8 of Diamonds',
                description: 'Illusion of a bloodthirsty hyena-headed Gnoll warrior.'
            },
            {
                id: 'doi_16',
                name: 'Kobold',
                suit: '2 of Diamonds',
                description: 'Illusion of a scuttling reptilian Kobold holding a sling.'
            },
            {
                id: 'doi_17',
                name: 'Lich',
                suit: 'Ace of Spades',
                description: 'Illusion of a withered undead Lich crowned with dark sorcery.'
            },
            {
                id: 'doi_18',
                name: 'Priest and Two Acolytes',
                suit: 'King of Spades',
                description: 'Illusion of a high Priest chanting prayers with two kneeling Acolytes.'
            },
            {
                id: 'doi_19',
                name: 'Medusa',
                suit: 'Queen of Spades',
                description: 'Illusion of a serpentine Medusa with eyes of petrifying glare.'
            },
            {
                id: 'doi_20',
                name: 'Veteran',
                suit: 'Jack of Spades',
                description: 'Illusion of a battle-scarred Veteran warrior.'
            },
            {
                id: 'doi_21',
                name: 'Frost Giant',
                suit: '10 of Spades',
                description: 'Illusion of a Frost Giant barbarian carrying a greataxe of glacial ice.'
            },
            {
                id: 'doi_22',
                name: 'Troll',
                suit: '9 of Spades',
                description: 'Illusion of a regenerating, mossy Troll.'
            },
            {
                id: 'doi_23',
                name: 'Hobgoblin',
                suit: '8 of Spades',
                description: 'Illusion of a disciplined Hobgoblin captain.'
            },
            { id: 'doi_24', name: 'Goblin', suit: '2 of Spades', description: 'Illusion of a nervous Goblin sentry.' },
            {
                id: 'doi_25',
                name: 'Iron Golem',
                suit: 'Ace of Clubs',
                description: 'Illusion of an impenetrable Iron Golem emanating heated fumes.'
            },
            {
                id: 'doi_26',
                name: 'Bandit Captain and Three Bandits',
                suit: 'King of Clubs',
                description: 'Illusion of a swashbuckling Bandit Captain and three scoundrels.'
            },
            {
                id: 'doi_27',
                name: 'Erinyes',
                suit: 'Queen of Clubs',
                description: 'Illusion of a winged fiendish Erinyes with an infernal bow.'
            },
            {
                id: 'doi_28',
                name: 'Berserker',
                suit: 'Jack of Clubs',
                description: 'Illusion of a frenzied tribal Berserker.'
            },
            {
                id: 'doi_29',
                name: 'Hill Giant',
                suit: '10 of Clubs',
                description: 'Illusion of a gluttonous Hill Giant clubbing the dirt.'
            },
            {
                id: 'doi_30',
                name: 'Ogre',
                suit: '9 of Clubs',
                description: 'Illusion of a lumbering Ogre in animal hides.'
            },
            { id: 'doi_31', name: 'Orc', suit: '8 of Clubs', description: 'Illusion of a war-painted Orc warrior.' },
            {
                id: 'doi_32',
                name: 'Kobold',
                suit: '2 of Clubs',
                description: 'Illusion of a terrified Kobold cowering behind a buckler.'
            },
            {
                id: 'doi_33',
                name: 'The Character (You)',
                suit: 'Joker 1',
                description: 'An illusory exact double of the character who drew this card.'
            },
            {
                id: 'doi_34',
                name: 'The Character (You)',
                suit: 'Joker 2',
                description: 'An illusory exact double of the character who drew this card.'
            }
        ]
    });

    compendiumDecksCache = decks;
    return compendiumDecksCache;
}

compendiumRouter.get('/api/decks/catalog', (req, res) => {
    const decks = loadCompendiumDecksData();
    const campId = req.query.campaignId || extractSubdomain(req.headers.host);
    const disabledSet = getDisabledSourcesSet(campId);

    const catalog = decks
        .filter((d) => {
            const srcUpper = (d.source || '').toUpperCase();
            if (srcUpper && disabledSet.has(srcUpper)) return false;
            if (req.query.source) return d.source.toLowerCase() === req.query.source.toLowerCase();
            return true;
        })
        .map((d) => ({
            id: d.id,
            name: d.name,
            source: d.source,
            cardCount: d.cardCount,
            description: d.description,
            theme: d.theme
        }));

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.json(catalog);
});

compendiumRouter.get('/api/decks/:id', (req, res) => {
    const decks = loadCompendiumDecksData();
    const id = req.params.id;
    const deck = decks.find((d) => d.id === id);
    if (!deck) {
        return res.status(404).json({ error: 'Deck not found' });
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(deck);
});

// Invalidate all compendium caches (called on source reload)
export function invalidateCompendiumCaches() {
    rawSpellsCatalogData = null;
    rawItemsCatalogData = null;
    rawBestiaryCatalogData = null;
    rawHandoutsCatalogData = null;
    rawTablesCatalogData = null;
    rawTablesFullList = null;
    compendiumDecksCache = null;
    gzippedSpellsCatalogBuf = null;
    gzippedItemsCatalogBuf = null;
    gzippedBestiaryCatalogBuf = null;
    spellPartitionCache.clear();
    spellPartitionHits = 0;
    spellPartitionMisses = 0;
    spellPartitionEvictions = 0;
    itemPartitionCache.clear();
    creaturePartitionCache.clear();
    normalizedCustomBestiaryCache = null;
    compendiumPartitionCache.clear();
    handoutPartitionCache.clear();
    loadGzippedSpellsCatalog();
    loadGzippedItemsCatalog();
    loadGzippedBestiaryCatalog();
}

onDatabaseDirectoryChanged(() => {
    invalidateCompendiumCaches();
});
