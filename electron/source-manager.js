import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { safeFetchPublicUrl } from '../server/url-safety.js';
import { atomicWriteFileSync, isValidAssetPath, validateZipArchiveEntries } from '../utils.js';
import {
    detect5etoolsSourceCode,
    extractReferencedImagePaths,
    probeWorkingImageBase,
    resolveRemoteImageUrl
} from '../vtt/js/shared/fiveetools-normalizer.js';

const VALID_SOURCE_CATEGORY_SET = new Set([
    'bestiary',
    'spells',
    'items',
    'classes',
    'races',
    'feats',
    'backgrounds',
    'adventures',
    'tables'
]);

function assertSafeSourceCategory(category) {
    const cat = String(category || '').trim();
    if (!VALID_SOURCE_CATEGORY_SET.has(cat)) {
        throw new Error(`Invalid source category: ${cat}`);
    }
    return cat;
}

/**
 * Category Definitions for DnDForged Databases
 */
export const SOURCE_CATEGORIES = [
    { id: 'bestiary', name: 'Bestiary', icon: '🐉', description: 'Monsters, NPCs & Creatures' },
    { id: 'spells', name: 'Spells', icon: '✨', description: 'Arcane, Divine & Primal Magic' },
    { id: 'items', name: 'Items & Equipment', icon: '⚔️', description: 'Weapons, Armor & Magic Items' },
    { id: 'classes', name: 'Classes & Subclasses', icon: '🛡️', description: 'Core Classes, Subclasses & Kits' },
    { id: 'races', name: 'Races & Lineages', icon: '🧝', description: 'Player Species, Lineages & Heritages' },
    { id: 'feats', name: 'Feats & Traits', icon: '📜', description: 'Feats, Boons & Supernatural Gifts' },
    { id: 'backgrounds', name: 'Backgrounds', icon: '🎭', description: 'Origins, Backgrounds & Characteristics' },
    { id: 'adventures', name: 'Adventures & Lore', icon: '📖', description: 'Published Modules, Guides & Rulesets' },
    { id: 'tables', name: 'Rollable Tables', icon: '🎲', description: 'Random Tables, Hazards & Effects' }
];

export function flatten5eEntries(entries) {
    if (!entries) return '';
    if (typeof entries === 'string') return entries;
    if (typeof entries === 'number') return String(entries);
    if (Array.isArray(entries)) {
        return entries.map(flatten5eEntries).filter(Boolean).join('\n\n');
    }
    if (typeof entries === 'object') {
        if (entries.type === 'list' && Array.isArray(entries.items)) {
            return entries.items.map((i) => `• ${flatten5eEntries(i)}`).join('\n');
        }
        if (entries.type === 'table' && Array.isArray(entries.rows)) {
            const header = Array.isArray(entries.colLabels) ? entries.colLabels.join(' | ') + '\n' : '';
            const rows = entries.rows
                .map((r) => (Array.isArray(r) ? r.map(flatten5eEntries).join(' | ') : flatten5eEntries(r)))
                .join('\n');
            return (entries.caption ? `**${entries.caption}**\n` : '') + header + rows;
        }
        if (entries.entries) {
            const title = entries.name ? `**${entries.name}.** ` : '';
            return title + flatten5eEntries(entries.entries);
        }
        if (entries.text) return entries.text;
        if (entries.descriptionHtml) return entries.descriptionHtml.replace(/<[^>]*>/g, '');
        return JSON.stringify(entries);
    }
    return String(entries);
}

export class SourceManager {
    constructor(options = {}) {
        this.rootDir = options.rootDir || process.cwd();
        const vttData = path.join(this.rootDir, 'vtt', 'data');
        const legacyData = path.join(this.rootDir, '5etools-src', 'data');
        this.dataDir = options.dataDir || (fs.existsSync(vttData) ? vttData : legacyData);
        this.campaignDataDir = options.campaignDataDir || path.join(this.rootDir, '.dndforged-data');
        this.fetchPublicUrl =
            typeof options.fetchPublicUrl === 'function'
                ? options.fetchPublicUrl
                : (u) => safeFetchPublicUrl(u, { requireAllowedMediaDomain: false, maxRedirects: 3 });
        this.configFilePath = path.join(this.campaignDataDir, 'sources-config.json');
        this.bookTitlesCache = null;
        this.cachedBuiltinCategories = null;
        this.partneredSourcesCache = null;
        this.config = {
            disabledSources: {
                global: [],
                campaigns: {}
            },
            campaignOverrides: {},
            customSources: [],
            uiState: {
                lastPreset: '2024-ruleset',
                lastScope: '',
                includePartnered: true,
                includeUA: true
            }
        };
        this.ensureDirs();
        this.loadConfig();
    }

    setCampaignDataDir(newDir) {
        this.campaignDataDir = newDir;
        this.configFilePath = path.join(this.campaignDataDir, 'sources-config.json');
        this.cachedBuiltinCategories = null;
        this.partneredSourcesCache = null;
        this.ensureDirs();
        this.loadConfig();
    }

    ensureDirs() {
        try {
            if (!fs.existsSync(this.campaignDataDir)) {
                fs.mkdirSync(this.campaignDataDir, { recursive: true });
            }
            const sourcesBaseDir = path.join(this.campaignDataDir, 'sources');
            if (!fs.existsSync(sourcesBaseDir)) {
                fs.mkdirSync(sourcesBaseDir, { recursive: true });
            }
            for (const cat of SOURCE_CATEGORIES) {
                const catDir = path.join(sourcesBaseDir, cat.id);
                if (!fs.existsSync(catDir)) {
                    fs.mkdirSync(catDir, { recursive: true });
                }
            }
        } catch (e) {
            console.error('[SourceManager] Failed to ensure sources directory structure:', e);
        }
    }

    loadConfig() {
        try {
            if (fs.existsSync(this.configFilePath)) {
                const parsed = JSON.parse(fs.readFileSync(this.configFilePath, 'utf8'));
                this.config = {
                    disabledSources: {
                        global: Array.isArray(parsed.disabledSources?.global) ? parsed.disabledSources.global : [],
                        campaigns:
                            parsed.disabledSources?.campaigns && typeof parsed.disabledSources.campaigns === 'object'
                                ? parsed.disabledSources.campaigns
                                : {}
                    },
                    campaignOverrides:
                        parsed.campaignOverrides && typeof parsed.campaignOverrides === 'object'
                            ? parsed.campaignOverrides
                            : {},
                    customSources: Array.isArray(parsed.customSources) ? parsed.customSources : [],
                    uiState: {
                        lastPreset: parsed.uiState?.lastPreset || '2024-ruleset',
                        lastScope: parsed.uiState?.lastScope || '',
                        includePartnered: parsed.uiState?.includePartnered !== false,
                        includeUA: parsed.uiState?.includeUA !== false
                    }
                };
            } else {
                this.saveConfig();
            }
        } catch (err) {
            console.error('[SourceManager] Error loading sources-config.json:', err);
        }
    }

    saveConfig() {
        try {
            atomicWriteFileSync(this.configFilePath, JSON.stringify(this.config, null, 2));
        } catch (err) {
            console.error('[SourceManager] Error saving sources-config.json:', err);
        }
    }

    saveUiState(uiState = {}) {
        if (!this.config.uiState) {
            this.config.uiState = {};
        }
        this.config.uiState = {
            ...this.config.uiState,
            ...uiState
        };
        this.saveConfig();
        return { success: true, uiState: this.config.uiState };
    }

    getPartneredSourcesSet() {
        if (this.partneredSourcesCache) return this.partneredSourcesCache;
        const set = new Set([
            '24GRIFFONSSADDLEBAG1',
            'BOOKOFEBONTIDES',
            'BOUNDBYBLOOD',
            'CROOKEDMOON24',
            'CTHULHUTORCHLIGHT',
            'DNDBEYONDDROPS',
            'DODKSEARCHSMUGGLERSSECRETS',
            'DUNGEONSDRAKKENHEIM',
            'EXPLORINGEBERRON24',
            'FLEEMORTALS',
            'FOEQUICKSTONE',
            'GRIFFONSSADDLEBAG2',
            'GRIMHOLLOWCG24',
            'GRIMHOLLOWLAIRSETHARIS',
            'GRIMHOLLOWPG24',
            'HELIANASGUIDETOMONSTERHUNTING',
            'HUMBLEWOODCAMPAIGNSETTING',
            'HUMBLEWOODTALES',
            'ILLRIGGERREVISED',
            'MALADYOFMINARRH',
            'MONSTERSOFDRAKKENHEIM',
            'NORTHLANDSSAGAS',
            'NORTHLANDSWORLDBOOK',
            'ONESHOTWONDERSHOLIDAYPACK',
            'PUGILIST2024',
            'TALDOREICAMPAIGNSETTINGREBORN',
            'TALESFROMTHESHADOWS',
            'TLOTRR',
            'TOB1-2023',
            'VALDAPLAYERPACK2',
            'WHEREEVILLIVES',
            'VALDAGUNSLINGER',
            'VALDASPIREOFSECRETS',
            'STEINHARDTGUIDE',
            'ONESHOTWONDERSFOREST',
            'DOD',
            'KP',
            'MCDM',
            'TGS',
            'VSOS'
        ]);

        try {
            const pDir = path.join(this.dataDir, 'partnered');
            if (fs.existsSync(pDir)) {
                const files = fs.readdirSync(pDir);
                for (const f of files) {
                    if (!f.endsWith('.json')) continue;
                    const base = f.replace(/\.json$/i, '').toUpperCase();
                    const cleanCode = base.replace(/[^A-Z0-9]/g, '');
                    set.add(cleanCode);
                    try {
                        const raw = fs.readFileSync(path.join(pDir, f), 'utf8');
                        const data = JSON.parse(raw);
                        if (data._meta?.sources && Array.isArray(data._meta.sources)) {
                            for (const s of data._meta.sources) {
                                if (s.json) set.add(String(s.json).toUpperCase());
                                if (s.abbreviation) set.add(String(s.abbreviation).toUpperCase());
                            }
                        }
                    } catch (e) {}
                }
            }
        } catch (e) {}

        this.partneredSourcesCache = set;
        return set;
    }

    isPartneredSource(code, hint = '') {
        if (!code) return false;
        const clean = String(code).trim().toUpperCase();
        const set = this.getPartneredSourcesSet();
        if (set.has(clean)) return true;
        const stripSpecial = clean.replace(/[^A-Z0-9]/g, '');
        if (set.has(stripSpecial)) return true;
        for (const item of set) {
            if (stripSpecial.includes(item) || item.includes(stripSpecial)) {
                if (stripSpecial.length >= 4 && item.length >= 4) return true;
            }
        }
        return false;
    }

    isUASource(code) {
        if (!code) return false;
        const clean = String(code).trim().toUpperCase();
        return clean.startsWith('UA') || clean.startsWith('XUA');
    }

    is2024Source(code, meta = {}) {
        if (!code) return false;
        const clean = String(code).trim().toUpperCase();

        const REVISION_2024_CODES = new Set([
            'XPHB',
            'XMM',
            'XDMG',
            'XSCREEN',
            'XSAC',
            'XSCREENRHW',
            'RHW',
            'AU',
            'AUD',
            'ABH',
            'FRAIF',
            'FRHOF',
            'NF',
            'LFL',
            'EFA',
            'CABOMP',
            'UTHTLH',
            'SCOEE',
            'HBTD',
            'BQGT',
            'HOTB',
            'WTTHC',
            'FFOTR',
            'BQDD'
        ]);

        if (REVISION_2024_CODES.has(clean)) return true;
        if (clean.startsWith('XUA')) return true;
        if (clean.startsWith('UA') && /202[4-9]/.test(clean)) return true;
        if (clean.includes('2024') || clean.includes('2025') || clean.includes('2026')) return true;

        if (meta.published) {
            const pub = String(meta.published).trim();
            if (pub >= '2024-09-01') return true;
        }
        if (meta.edition === 'one' || meta.edition === '2024') return true;

        return false;
    }

    getBookTitlesMap() {
        if (this.bookTitlesCache) return this.bookTitlesCache;
        const titles = new Map();

        // Standard known acronyms map
        const knownDefaults = {
            PHB: "Player's Handbook (2014)",
            XPHB: "Player's Handbook (2024)",
            MM: 'Monster Manual (2014)',
            XMM: 'Monster Manual (2024)',
            DMG: "Dungeon Master's Guide (2014)",
            XDMG: "Dungeon Master's Guide (2024)",
            RHW: 'Ravenloft: The Horrors Within (2024)',
            XSCREENRHW: "Dungeon Master's Screen: Ravenloft (2024)",
            AU: 'Arcana Unleashed (2024)',
            AUD: 'Arcana Unleashed: Deadfall (2024)',
            ABH: "Astarion's Book of Hungers (2024)",
            FRHOF: 'Forgotten Realms: Heroes of Faerûn (2024)',
            LFL: 'Lorwyn: First Light (2024)',
            EFA: 'Eberron: Forge of the Artificer (2024)',
            CABOMP: 'Crochet: A Book of Many Patterns (2024)',
            XGE: "Xanathar's Guide to Everything",
            TCE: "Tasha's Cauldron of Everything",
            FTD: "Fizban's Treasury of Dragons",
            MPMM: 'Mordenkainen Presents: Monsters of the Multiverse',
            MTF: "Mordenkainen's Tome of Foes",
            VGM: "Volo's Guide to Monsters",
            SCAG: "Sword Coast Adventurer's Guide",
            EGW: "Explorer's Guide to Wildemount",
            ERLW: 'Eberron: Rising from the Last War',
            VRGR: "Van Richten's Guide to Ravenloft",
            BGG: 'Bigby Presents: Glory of the Giants',
            BMT: 'The Book of Many Things',
            GGR: "Guildmasters' Guide to Ravnica",
            MOT: 'Mythic Odysseys of Theros',
            SCC: 'Strixhaven: A Curriculum of Chaos',
            AAG: "Astral Adventurer's Guide",
            BAM: "Boo's Astral Menagerie",
            COS: 'Curse of Strahd',
            TOA: 'Tomb of Annihilation',
            WDH: 'Waterdeep: Dragon Heist',
            WDMM: 'Waterdeep: Dungeon of the Mad Mage',
            IDROTF: 'Icewind Dale: Rime of the Frostmaiden',
            BGDIA: "Baldur's Gate: Descent Into Avernus",
            DSOTDQ: 'Dragonlance: Shadow of the Dragon Queen',
            PAbtSO: 'Phandelver and Below: The Shattered Obelisk',
            CRCOTN: 'Critical Role: Call of the Netherdeep',
            FRAIF: 'Forgotten Realms: Adventures in Faerûn',
            NF: 'Nightfall',
            DoD: 'Dungeons of Drakkenheim',
            KP: 'Kobold Press',
            MCDM: 'MCDM Productions',
            TGS: "The Griffon's Saddlebag",
            VSOS: "Valda's Spire of Secrets"
        };

        for (const [k, v] of Object.entries(knownDefaults)) {
            titles.set(k.toUpperCase(), v);
        }

        try {
            const booksPath = path.join(this.dataDir, 'books.json');
            if (fs.existsSync(booksPath)) {
                const booksData = JSON.parse(fs.readFileSync(booksPath, 'utf8'));
                if (Array.isArray(booksData.book)) {
                    for (const b of booksData.book) {
                        if (b.id && b.name) titles.set(String(b.id).toUpperCase(), b.name);
                        if (b.source && b.name) titles.set(String(b.source).toUpperCase(), b.name);
                    }
                }
            }
        } catch (e) {}

        try {
            const advPath = path.join(this.dataDir, 'adventures.json');
            if (fs.existsSync(advPath)) {
                const advData = JSON.parse(fs.readFileSync(advPath, 'utf8'));
                if (Array.isArray(advData.adventure)) {
                    for (const a of advData.adventure) {
                        if (a.id && a.name) titles.set(String(a.id).toUpperCase(), a.name);
                        if (a.source && a.name) titles.set(String(a.source).toUpperCase(), a.name);
                    }
                }
            }
        } catch (e) {}

        this.bookTitlesCache = titles;
        return titles;
    }

    formatTitle(sourceCode) {
        if (!sourceCode) return 'Unknown Source';
        const clean = String(sourceCode).trim().toUpperCase();
        const map = this.getBookTitlesMap();
        if (map.has(clean)) return map.get(clean);

        return clean
            .split(/[-_]+/)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join(' ');
    }

    getAllSources(campaignId = null) {
        const titlesMap = this.getBookTitlesMap();
        const globalDisabled = this.config.disabledSources.global || [];
        const globalDisabledSet = new Set(globalDisabled.map((s) => String(s).toUpperCase()));

        const campaignIdClean = campaignId ? String(campaignId).trim() : null;
        const campaignOverrides = (campaignIdClean && this.config.campaignOverrides?.[campaignIdClean]) || {};
        const campaignDisabledList =
            (campaignIdClean && this.config.disabledSources.campaigns?.[campaignIdClean]) || [];
        const campaignDisabledSet = new Set(campaignDisabledList.map((s) => String(s).toUpperCase()));

        // Cache built-in sources on first scan for instant subsequent renders
        if (!this.cachedBuiltinCategories) {
            this.cachedBuiltinCategories = new Map();
            for (const cat of SOURCE_CATEGORIES) {
                const bMap = new Map();
                this.scanBuiltinCategory(cat.id, bMap, titlesMap);
                this.cachedBuiltinCategories.set(cat.id, Array.from(bMap.values()));
            }
        }

        const categoriesResult = [];
        let totalPartnered = 0;
        let enabledPartnered = 0;
        let totalUA = 0;
        let enabledUA = 0;

        const countedPartnered = new Set();
        const countedUA = new Set();
        let campaignOverrideCount = 0;
        const seenCampaignOverrides = new Set();

        for (const cat of SOURCE_CATEGORIES) {
            const sourcesMap = new Map();

            // 1. Fast load from cached built-in sources
            const cached = this.cachedBuiltinCategories.get(cat.id) || [];
            for (const src of cached) {
                sourcesMap.set(src.code, { ...src });
            }

            // 2. Scan Custom Sources in campaignDataDir
            this.scanCustomCategory(cat.id, sourcesMap);

            // Convert map to array and assign enabled flag & scope inheritance
            const list = Array.from(sourcesMap.values()).map((src) => {
                const upperCode = src.code.toUpperCase();
                const globalEnabled = !globalDisabledSet.has(upperCode);
                let enabled = globalEnabled;
                let isOverridden = false;

                if (campaignIdClean) {
                    if (campaignOverrides[upperCode] !== undefined) {
                        enabled = Boolean(campaignOverrides[upperCode]);
                        isOverridden = enabled !== globalEnabled;
                    } else if (campaignDisabledSet.has(upperCode)) {
                        enabled = false;
                        isOverridden = globalEnabled !== false;
                    }
                    if (isOverridden && !seenCampaignOverrides.has(upperCode)) {
                        seenCampaignOverrides.add(upperCode);
                        campaignOverrideCount++;
                    }
                }

                if (src.isPartnered && !countedPartnered.has(upperCode)) {
                    countedPartnered.add(upperCode);
                    totalPartnered++;
                    if (enabled) enabledPartnered++;
                }
                if (src.isUA && !countedUA.has(upperCode)) {
                    countedUA.add(upperCode);
                    totalUA++;
                    if (enabled) enabledUA++;
                }

                return {
                    ...src,
                    enabled,
                    globalEnabled,
                    isOverridden,
                    scopeState: isOverridden ? 'overridden' : 'inherited'
                };
            });

            list.sort((a, b) => {
                if (a.isCustom !== b.isCustom) return a.isCustom ? 1 : -1;
                return (a.name || '').localeCompare(b.name || '');
            });

            const enabledCount = list.filter((s) => s.enabled).length;

            categoriesResult.push({
                id: cat.id,
                name: cat.name,
                icon: cat.icon,
                description: cat.description,
                totalCount: list.length,
                enabledCount,
                sources: list
            });
        }

        return {
            success: true,
            categories: categoriesResult,
            globalDisabled,
            campaignDisabled: campaignDisabledList,
            campaignOverrideCount,
            isCampaignScoped: Boolean(campaignIdClean),
            activeCampaignId: campaignIdClean,
            partneredStats: { total: totalPartnered, enabled: enabledPartnered },
            uaStats: { total: totalUA, enabled: enabledUA },
            uiState: this.config.uiState || {
                lastPreset: '2024-ruleset',
                lastScope: '',
                includePartnered: true,
                includeUA: true
            }
        };
    }

    scanBuiltinCategory(categoryId, sourcesMap, titlesMap) {
        try {
            if (categoryId === 'adventures') {
                this.scanAdventuresAndBooks(sourcesMap, titlesMap);
                return;
            }
            if (categoryId === 'tables') {
                this.scanBuiltinTables(sourcesMap, titlesMap);
                return;
            }

            const scanConfigs = [];
            if (categoryId === 'feats') {
                scanConfigs.push({ dir: 'feats-normalized', prefix: 'feats-' });
                scanConfigs.push({ dir: 'optionalfeatures-normalized', prefix: 'optionalfeatures-' });
            } else {
                const dirMap = {
                    bestiary: 'bestiary-normalized',
                    spells: 'spells-normalized',
                    items: 'items-normalized',
                    classes: 'classes-normalized',
                    races: 'races-normalized',
                    backgrounds: 'backgrounds-normalized'
                };
                const folderName = dirMap[categoryId] || `${categoryId}-normalized`;
                scanConfigs.push({ dir: folderName, prefix: `${categoryId}-` });
            }

            for (const cfg of scanConfigs) {
                const dirPath = path.join(this.dataDir, cfg.dir);
                if (!fs.existsSync(dirPath)) continue;

                const files = fs.readdirSync(dirPath);
                for (const file of files) {
                    if (!file.endsWith('.json') || !file.startsWith(cfg.prefix)) continue;
                    const srcCode = file.slice(cfg.prefix.length, -5).toUpperCase();
                    const filePath = path.join(dirPath, file);
                    let entryCount = 0;
                    let fileSize = 0;

                    try {
                        const stats = fs.statSync(filePath);
                        fileSize = stats.size;
                        const content = fs.readFileSync(filePath, 'utf8');
                        const json = JSON.parse(content);
                        if (Array.isArray(json)) {
                            entryCount = json.length;
                        } else if (typeof json === 'object') {
                            const arrayProp = Object.values(json).find((v) => Array.isArray(v));
                            if (arrayProp) entryCount = arrayProp.length;
                        }
                    } catch (e) {}

                    const name = titlesMap.get(srcCode) || this.formatTitle(srcCode);
                    const isUA = this.isUASource(srcCode);
                    const isPartnered = this.isPartneredSource(srcCode, file);
                    const is2024 = this.is2024Source(srcCode, { category: categoryId });
                    const edition = is2024 ? '2024' : '2014';

                    if (sourcesMap.has(srcCode)) {
                        const existing = sourcesMap.get(srcCode);
                        existing.entryCount += entryCount;
                        existing.fileSize += fileSize;
                        existing.description = `Core database partition containing ${existing.entryCount} ${categoryId} records (${edition} Ruleset).`;
                    } else {
                        sourcesMap.set(srcCode, {
                            id: `${categoryId}-${srcCode.toLowerCase()}`,
                            code: srcCode,
                            name,
                            category: categoryId,
                            edition,
                            isPartnered,
                            isUA,
                            isCustom: false,
                            entryCount,
                            fileSize,
                            filePath,
                            fileName: file,
                            author: isPartnered
                                ? 'Partnered Publisher'
                                : isUA
                                  ? 'WotC Unearthed Arcana'
                                  : 'Official / Published',
                            version: is2024 ? '2024' : '2014',
                            description: `Core database partition containing ${entryCount} ${categoryId} records (${edition} Ruleset).`
                        });
                    }
                }
            }
        } catch (err) {
            console.error(`[SourceManager] Error scanning built-in category ${categoryId}:`, err);
        }
    }

    scanAdventuresAndBooks(sourcesMap, titlesMap) {
        try {
            const booksFile = path.join(this.dataDir, 'books.json');
            if (fs.existsSync(booksFile)) {
                const data = JSON.parse(fs.readFileSync(booksFile, 'utf8'));
                if (Array.isArray(data.book)) {
                    for (const b of data.book) {
                        const code = (b.id || b.source || '').toUpperCase();
                        if (!code || sourcesMap.has(code)) continue;
                        const isUA = this.isUASource(code);
                        const isPartnered = this.isPartneredSource(code, b.name);
                        const is2024 = this.is2024Source(code, { published: b.published, name: b.name });
                        const edition = is2024 ? '2024' : '2014';

                        sourcesMap.set(code, {
                            id: `adventures-${code.toLowerCase()}`,
                            code,
                            name: b.name || titlesMap.get(code) || code,
                            category: 'adventures',
                            edition,
                            isPartnered,
                            isUA,
                            isCustom: false,
                            entryCount: b.contents?.length || 1,
                            fileSize: 0,
                            filePath: booksFile,
                            fileName: 'books.json',
                            author: b.author || 'Wizards RPG Team',
                            version: b.published || (is2024 ? '2024' : '2014'),
                            description: `Sourcebook contents and reference rules (${edition} Ruleset).`
                        });
                    }
                }
            }
        } catch (e) {}

        try {
            const advFile = path.join(this.dataDir, 'adventures.json');
            if (fs.existsSync(advFile)) {
                const data = JSON.parse(fs.readFileSync(advFile, 'utf8'));
                if (Array.isArray(data.adventure)) {
                    for (const a of data.adventure) {
                        const code = (a.id || a.source || '').toUpperCase();
                        if (!code || sourcesMap.has(code)) continue;
                        const isUA = this.isUASource(code);
                        const isPartnered = this.isPartneredSource(code, a.name);
                        const is2024 = this.is2024Source(code, { published: a.published, name: a.name });
                        const edition = is2024 ? '2024' : '2014';

                        sourcesMap.set(code, {
                            id: `adventures-${code.toLowerCase()}`,
                            code,
                            name: a.name || titlesMap.get(code) || code,
                            category: 'adventures',
                            edition,
                            isPartnered,
                            isUA,
                            isCustom: false,
                            entryCount: a.contents?.length || 1,
                            fileSize: 0,
                            filePath: advFile,
                            fileName: 'adventures.json',
                            author: a.author || 'Wizards of the Coast',
                            version: a.published || (is2024 ? '2024' : 'Published'),
                            description: `Campaign adventure module with chapters and maps (${edition} Ruleset).`
                        });
                    }
                }
            }
        } catch (e) {}
    }

    scanBuiltinTables(sourcesMap, titlesMap) {
        try {
            const candidatePaths = [
                path.join(this.dataDir, 'generated', 'gendata-tables.json'),
                path.join(this.rootDir, 'vtt', 'data', 'generated', 'gendata-tables.json'),
                path.join(this.rootDir, '5etools-src', 'data', 'tables.json')
            ];
            let tablesPath = candidatePaths.find((p) => fs.existsSync(p));
            if (!tablesPath) return;

            const stats = fs.statSync(tablesPath);
            const totalSize = stats.size;
            const content = fs.readFileSync(tablesPath, 'utf8');
            const json = JSON.parse(content);
            const rawList = Array.isArray(json?.table) ? json.table : Array.isArray(json) ? json : [];

            if (rawList.length === 0) return;

            // Group tables by source code
            const bySource = new Map();
            for (const t of rawList) {
                const srcCode = (t.source || 'DMG').trim().toUpperCase();
                if (!bySource.has(srcCode)) {
                    bySource.set(srcCode, []);
                }
                bySource.get(srcCode).push(t);
            }

            for (const [srcCode, tables] of bySource.entries()) {
                const name = titlesMap.get(srcCode) || this.formatTitle(srcCode);
                const isUA = this.isUASource(srcCode);
                const isPartnered = this.isPartneredSource(srcCode);
                const is2024 = this.is2024Source(srcCode, { category: 'tables' });
                const edition = is2024 ? '2024' : '2014';
                const count = tables.length;
                const estimatedSize = Math.round((totalSize / rawList.length) * count);

                sourcesMap.set(srcCode, {
                    id: `tables-${srcCode.toLowerCase()}`,
                    code: srcCode,
                    name,
                    category: 'tables',
                    entryCount: count,
                    fileSize: estimatedSize,
                    isCustom: false,
                    isPartnered,
                    isUA,
                    is2024,
                    edition,
                    filePath: tablesPath,
                    fileName: path.basename(tablesPath),
                    author: isPartnered
                        ? 'Partnered Publisher'
                        : isUA
                          ? 'WotC Unearthed Arcana'
                          : 'Official / Published',
                    version: is2024 ? '2024' : '2014',
                    description: `Core database partition containing ${count} rollable tables (${edition} Ruleset).`
                });
            }
        } catch (err) {
            console.error('[SourceManager] Error scanning built-in tables:', err);
        }
    }

    scanCustomCategory(categoryId, sourcesMap) {
        try {
            const customDir = path.join(this.campaignDataDir, 'sources', categoryId);
            if (!fs.existsSync(customDir)) return;

            const files = fs.readdirSync(customDir);
            for (const file of files) {
                if (!file.endsWith('.json')) continue;
                const filePath = path.join(customDir, file);
                let srcCode = file.replace(/\.json$/i, '').toUpperCase();
                let name = this.formatTitle(srcCode);
                let author = 'Custom Homebrew';
                let version = '1.0';
                let description = 'User-created custom database';
                let entryCount = 0;
                let fileSize = 0;
                let sourceUrl = null;
                let importedAt = null;
                let license = 'Not specified';
                let licenseUrl = '';
                let attribution = '';

                try {
                    const stats = fs.statSync(filePath);
                    fileSize = stats.size;
                    const raw = fs.readFileSync(filePath, 'utf8');
                    const json = JSON.parse(raw);

                    if (json._meta?.sources?.[0]?.json) srcCode = String(json._meta.sources[0].json).toUpperCase();
                    else if (json.source) srcCode = String(json.source).toUpperCase();
                    if (json.name) name = json.name;
                    if (json.author) author = json.author;
                    if (json.version) version = json.version;
                    if (json.description) description = json.description;

                    if (json._meta?.provenance) {
                        const p = json._meta.provenance;
                        if (p.sourceUrl) sourceUrl = p.sourceUrl;
                        if (p.importedAt) importedAt = p.importedAt;
                        if (p.license) license = p.license;
                        if (p.licenseUrl) licenseUrl = p.licenseUrl;
                        if (p.attribution) attribution = p.attribution;
                    } else if (json._meta?.sources?.[0]) {
                        const s0 = json._meta.sources[0];
                        if (s0.license) license = s0.license;
                        if (s0.licenseUrl) licenseUrl = s0.licenseUrl;
                        if (s0.attribution) attribution = s0.attribution;
                        if (s0.url && !sourceUrl) sourceUrl = s0.url;
                    } else if (json.license) {
                        license = json.license;
                    }

                    if (Array.isArray(json)) {
                        entryCount = json.length;
                    } else if (typeof json === 'object') {
                        const primaryKey =
                            categoryId === 'bestiary' ? 'monsters' : categoryId === 'tables' ? 'table' : categoryId;
                        if (Array.isArray(json[primaryKey])) {
                            entryCount = json[primaryKey].length;
                        } else if (categoryId === 'tables' && Array.isArray(json.tables)) {
                            entryCount = json.tables.length;
                        } else {
                            const arrayProp = Object.values(json).find((v) => Array.isArray(v));
                            if (arrayProp) entryCount = arrayProp.length;
                        }
                    }
                } catch (e) {}

                const configMeta = (this.config.customSources || []).find(
                    (c) => c.fileName === file && c.category === categoryId
                );
                if (configMeta) {
                    if (configMeta.code) srcCode = configMeta.code.toUpperCase();
                    else if (configMeta.id && !configMeta.id.startsWith('custom_'))
                        srcCode = configMeta.id.toUpperCase();
                    if (configMeta.name) name = configMeta.name;
                    if (configMeta.author) author = configMeta.author;
                    if (configMeta.version) version = configMeta.version;
                    if (configMeta.description) description = configMeta.description;
                    if (configMeta.sourceUrl) sourceUrl = configMeta.sourceUrl;
                    if (configMeta.importedAt) importedAt = configMeta.importedAt;
                    if (configMeta.license) license = configMeta.license;
                    if (configMeta.licenseUrl !== undefined) licenseUrl = configMeta.licenseUrl;
                    if (configMeta.attribution !== undefined) attribution = configMeta.attribution;
                }

                const isUA = this.isUASource(srcCode);
                const isPartnered = this.isPartneredSource(srcCode, name);
                const is2024 = this.is2024Source(srcCode, { version, name });
                const edition = is2024 ? '2024' : '2014';

                sourcesMap.set(srcCode, {
                    id: `custom-${categoryId}-${srcCode.toLowerCase()}`,
                    code: srcCode,
                    name,
                    category: categoryId,
                    edition,
                    isPartnered,
                    isUA,
                    isCustom: true,
                    entryCount,
                    fileSize,
                    filePath,
                    fileName: file,
                    author,
                    version,
                    description,
                    sourceUrl,
                    importedAt,
                    license: license || 'Not specified',
                    licenseUrl: licenseUrl || '',
                    attribution: attribution || ''
                });
            }
        } catch (err) {
            console.error(`[SourceManager] Error scanning custom category ${categoryId}:`, err);
        }
    }

    toggleSource(sourceCode, enabled, campaignId = null) {
        const code = String(sourceCode).trim().toUpperCase();
        if (campaignId) {
            if (!this.config.campaignOverrides) this.config.campaignOverrides = {};
            if (!this.config.campaignOverrides[campaignId]) this.config.campaignOverrides[campaignId] = {};
            this.config.campaignOverrides[campaignId][code] = Boolean(enabled);

            if (!this.config.disabledSources.campaigns) {
                this.config.disabledSources.campaigns = {};
            }
            if (!this.config.disabledSources.campaigns[campaignId]) {
                this.config.disabledSources.campaigns[campaignId] = [];
            }
            const list = this.config.disabledSources.campaigns[campaignId];
            const idx = list.indexOf(code);
            if (enabled && idx !== -1) {
                list.splice(idx, 1);
            } else if (!enabled && idx === -1) {
                list.push(code);
            }
        } else {
            if (!Array.isArray(this.config.disabledSources.global)) {
                this.config.disabledSources.global = [];
            }
            const list = this.config.disabledSources.global;
            const idx = list.indexOf(code);
            if (enabled && idx !== -1) {
                list.splice(idx, 1);
            } else if (!enabled && idx === -1) {
                list.push(code);
            }
        }

        this.saveConfig();
        return { success: true, code, enabled, campaignId };
    }

    /**
     * Reset campaign source overrides to match global defaults
     */
    resetCampaignSources(campaignId) {
        if (!campaignId) return { success: false, error: 'No campaign ID provided' };
        if (this.config.campaignOverrides?.[campaignId]) {
            delete this.config.campaignOverrides[campaignId];
        }
        if (this.config.disabledSources.campaigns?.[campaignId]) {
            delete this.config.disabledSources.campaigns[campaignId];
        }
        this.saveConfig();
        return { success: true, campaignId };
    }

    /**
     * Bulk toggle an entire list of sources
     */
    batchToggle(sourceCodes, enabled, campaignId = null) {
        const codes = (sourceCodes || []).map((c) => String(c).trim().toUpperCase());
        for (const code of codes) {
            if (campaignId) {
                if (!this.config.campaignOverrides) this.config.campaignOverrides = {};
                if (!this.config.campaignOverrides[campaignId]) this.config.campaignOverrides[campaignId] = {};
                this.config.campaignOverrides[campaignId][code] = Boolean(enabled);

                if (!this.config.disabledSources.campaigns) this.config.disabledSources.campaigns = {};
                if (!this.config.disabledSources.campaigns[campaignId])
                    this.config.disabledSources.campaigns[campaignId] = [];
                const list = this.config.disabledSources.campaigns[campaignId];
                const idx = list.indexOf(code);
                if (enabled && idx !== -1) list.splice(idx, 1);
                else if (!enabled && idx === -1) list.push(code);
            } else {
                if (!Array.isArray(this.config.disabledSources.global)) this.config.disabledSources.global = [];
                const list = this.config.disabledSources.global;
                const idx = list.indexOf(code);
                if (enabled && idx !== -1) list.splice(idx, 1);
                else if (!enabled && idx === -1) list.push(code);
            }
        }
        this.saveConfig();
        return { success: true, count: codes.length, enabled, campaignId };
    }

    /**
     * Toggle all Partnered Content sources on or off
     */
    togglePartnered(enabled, campaignId = null) {
        const all = this.getAllSources(campaignId);
        const partneredCodes = new Set();
        for (const cat of all.categories) {
            for (const s of cat.sources) {
                if (s.isPartnered) {
                    partneredCodes.add(s.code.toUpperCase());
                }
            }
        }
        const codes = Array.from(partneredCodes);
        this.batchToggle(codes, enabled, campaignId);
        if (!this.config.uiState) this.config.uiState = {};
        this.config.uiState.includePartnered = enabled;
        this.saveConfig();
        return { success: true, count: codes.length, enabled, campaignId };
    }

    /**
     * Toggle all Unearthed Arcana (UA) sources on or off
     */
    toggleUA(enabled, campaignId = null) {
        const all = this.getAllSources(campaignId);
        const uaCodes = new Set();
        for (const cat of all.categories) {
            for (const s of cat.sources) {
                if (s.isUA) {
                    uaCodes.add(s.code.toUpperCase());
                }
            }
        }
        const codes = Array.from(uaCodes);
        this.batchToggle(codes, enabled, campaignId);
        if (!this.config.uiState) this.config.uiState = {};
        this.config.uiState.includeUA = enabled;
        this.saveConfig();
        return { success: true, count: codes.length, enabled, campaignId };
    }

    /**
     * Apply a preset ruleset configuration
     */
    applyPreset(presetKey, campaignId = null) {
        const key = (presetKey || '').toLowerCase().trim();
        const all = this.getAllSources(campaignId);
        const allCodes = new Set();
        for (const cat of all.categories) {
            for (const s of cat.sources) {
                allCodes.add(s.code.toUpperCase());
            }
        }

        const REVISION_2024_CODES = new Set([
            'XPHB',
            'XMM',
            'XDMG',
            'XSCREEN',
            'XSAC',
            'XSCREENRHW',
            'RHW',
            'AU',
            'AUD',
            'ABH',
            'FRAIF',
            'FRHOF',
            'NF',
            'LFL',
            'EFA',
            'CABOMP',
            'UTHTLH',
            'SCOEE',
            'HBTD',
            'BQGT',
            'HOTB',
            'WTTHC',
            'FFOTR',
            'BQDD'
        ]);
        const LEGACY_2014_CODES = new Set(['PHB', 'MM', 'DMG', 'VGM', 'MTF']);
        const CORE_CODES = new Set(['PHB', 'XPHB', 'MM', 'XMM', 'DMG', 'XDMG']);

        let toDisable = [];

        switch (key) {
            case '2024-ruleset':
                toDisable = Array.from(LEGACY_2014_CODES);
                break;

            case '2014-classic': {
                const dSet = new Set(Array.from(REVISION_2024_CODES));
                for (const cat of all.categories) {
                    for (const s of cat.sources) {
                        if (s.edition === '2024' || this.is2024Source(s.code, s)) {
                            dSet.add(s.code.toUpperCase());
                        }
                    }
                }
                toDisable = Array.from(dSet);
                break;
            }

            case 'core-only':
                toDisable = Array.from(allCodes).filter((c) => !CORE_CODES.has(c));
                break;

            case 'all-official':
                toDisable = [];
                for (const cat of all.categories) {
                    for (const s of cat.sources) {
                        if (s.isCustom || s.isUA || s.isPartnered) {
                            toDisable.push(s.code.toUpperCase());
                        }
                    }
                }
                break;

            case 'everything':
                toDisable = [];
                break;

            case 'disable-all':
                toDisable = Array.from(allCodes);
                break;

            default:
                return { success: false, error: `Unknown preset '${presetKey}'` };
        }

        if (campaignId) {
            if (!this.config.disabledSources.campaigns) {
                this.config.disabledSources.campaigns = {};
            }
            this.config.disabledSources.campaigns[campaignId] = toDisable;
        } else {
            this.config.disabledSources.global = toDisable;
        }

        if (!this.config.uiState) this.config.uiState = {};
        this.config.uiState.lastPreset = key;

        this.saveConfig();
        return { success: true, preset: key, disabledCount: toDisable.length, campaignId };
    }

    getSourceDetails(category, sourceCode) {
        const code = String(sourceCode).trim().toUpperCase();
        const all = this.getAllSources();
        const cat = all.categories.find((c) => c.id === category);
        if (!cat) return { success: false, error: `Category '${category}' not found.` };

        const src = cat.sources.find((s) => s.code === code);
        if (!src) return { success: false, error: `Source '${code}' not found in category '${category}'.` };

        let rawJson = '';
        try {
            if (fs.existsSync(src.filePath)) {
                rawJson = fs.readFileSync(src.filePath, 'utf8');
            }
        } catch (e) {
            return { success: false, error: `Failed to read source file: ${e.message}` };
        }

        return {
            success: true,
            source: src,
            rawJson
        };
    }

    saveSourceDetails({
        category,
        code,
        name,
        author,
        version,
        description,
        rawJson,
        license,
        licenseUrl,
        attribution,
        imageBaseUrl
    }) {
        const cleanCode = String(code).trim().toUpperCase();
        const details = this.getSourceDetails(category, cleanCode);
        if (!details.success) return details;

        const src = details.source;

        // Protection check: built-in official compendium sources are read-only
        if (!src.isCustom) {
            return {
                success: false,
                error: 'Built-in official compendium sources are read-only and cannot be modified.'
            };
        }

        let parsedData = null;
        if (rawJson !== undefined) {
            try {
                parsedData = JSON.parse(rawJson);
            } catch (err) {
                return { success: false, error: `Invalid JSON syntax: ${err.message}` };
            }
        }

        // Dual metadata synchronization: keep internal _meta.sources and _meta.provenance in sync with metadata changes
        if (parsedData && typeof parsedData === 'object' && !Array.isArray(parsedData)) {
            if (!parsedData._meta) {
                parsedData._meta = {};
            }
            if (!parsedData._meta.provenance) {
                parsedData._meta.provenance = {};
            }
            if (!Array.isArray(parsedData._meta.sources)) {
                parsedData._meta.sources = [];
            }

            let srcMeta = parsedData._meta.sources.find(
                (s) =>
                    s &&
                    (String(s.json || '').toUpperCase() === cleanCode ||
                        String(s.json || '').toUpperCase() === String(code).toUpperCase())
            );

            if (!srcMeta) {
                if (parsedData._meta.sources.length > 0 && typeof parsedData._meta.sources[0] === 'object') {
                    srcMeta = parsedData._meta.sources[0];
                } else {
                    srcMeta = { json: cleanCode };
                    parsedData._meta.sources.push(srcMeta);
                }
            }

            srcMeta.json = cleanCode;
            if (name !== undefined && name !== '') srcMeta.full = name;
            if (!srcMeta.abbreviation && name) srcMeta.abbreviation = cleanCode;
            if (author !== undefined && author !== '') srcMeta.authors = [author];
            if (version !== undefined && version !== '') srcMeta.version = version;

            if (license !== undefined) {
                const cleanLicense = license.trim() || 'Not specified';
                srcMeta.license = cleanLicense;
                parsedData._meta.provenance.license = cleanLicense;
            }
            if (licenseUrl !== undefined) {
                const cleanLicUrl = licenseUrl.trim();
                srcMeta.licenseUrl = cleanLicUrl;
                parsedData._meta.provenance.licenseUrl = cleanLicUrl;
            }
            if (attribution !== undefined) {
                const cleanAttr = attribution.trim();
                srcMeta.attribution = cleanAttr;
                parsedData._meta.provenance.attribution = cleanAttr;
            }
        }

        try {
            if (rawJson !== undefined) {
                fs.writeFileSync(src.filePath, JSON.stringify(parsedData, null, 2), 'utf8');
            }
        } catch (err) {
            return { success: false, error: `Failed to write file to disk: ${err.message}` };
        }

        if (src.isCustom) {
            let meta = this.config.customSources.find((c) => c.fileName === src.fileName && c.category === category);
            if (!meta) {
                meta = {
                    id: cleanCode,
                    fileName: src.fileName,
                    category
                };
                this.config.customSources.push(meta);
            }
            if (name) meta.name = name;
            if (author) meta.author = author;
            if (version) meta.version = version;
            if (description) meta.description = description;
            if (license !== undefined) meta.license = license.trim() || 'Not specified';
            if (licenseUrl !== undefined) meta.licenseUrl = licenseUrl.trim();
            if (attribution !== undefined) meta.attribution = attribution.trim();
            if (imageBaseUrl !== undefined) {
                const nextBase = imageBaseUrl.trim();
                if (nextBase !== String(meta.imageBaseUrl || '')) {
                    meta.stripImgPrefix = false;
                }
                meta.imageBaseUrl = nextBase;
            }
            this.saveConfig();
        }

        return { success: true, code: cleanCode, category };
    }

    addDatabaseFile({ category, filePath }) {
        if (!fs.existsSync(filePath)) {
            return { success: false, error: 'Selected file does not exist.' };
        }

        let rawContent = '';
        let parsed = null;
        try {
            rawContent = fs.readFileSync(filePath, 'utf8');
            parsed = JSON.parse(rawContent);
        } catch (e) {
            return { success: false, error: `Failed to parse JSON: ${e.message}` };
        }

        let srcCode = parsed.source || parsed.id;
        if (!srcCode) {
            const base = path.basename(filePath, '.json');
            srcCode = base.replace(/[^a-zA-Z0-9_-]/g, '_').toUpperCase();
        } else {
            srcCode = String(srcCode).toUpperCase();
        }

        const safeCategory = assertSafeSourceCategory(category);
        const srcName = parsed.name || this.formatTitle(srcCode);
        const destFileName = path.basename(`${srcCode.toLowerCase()}.json`);
        const targetDir = path.join(this.campaignDataDir, 'sources', safeCategory);
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }
        const destPath = path.resolve(targetDir, destFileName);
        if (!isValidAssetPath(destPath, targetDir)) {
            return { success: false, error: 'Invalid destination path.' };
        }

        try {
            fs.writeFileSync(destPath, JSON.stringify(parsed, null, 2), 'utf8');
        } catch (e) {
            return { success: false, error: `Failed to write database file: ${e.message}` };
        }

        let meta = this.config.customSources.find((c) => c.fileName === destFileName && c.category === safeCategory);
        if (!meta) {
            meta = {
                id: srcCode,
                name: srcName,
                category,
                fileName: destFileName,
                author: parsed.author || 'Imported',
                version: parsed.version || '1.0',
                description: parsed.description || 'Imported custom database file.',
                license:
                    parsed._meta?.sources?.[0]?.license ||
                    parsed._meta?.provenance?.license ||
                    parsed.license ||
                    'Not specified',
                licenseUrl: parsed._meta?.sources?.[0]?.licenseUrl || parsed._meta?.provenance?.licenseUrl || '',
                attribution: parsed._meta?.sources?.[0]?.attribution || parsed._meta?.provenance?.attribution || ''
            };
            this.config.customSources.push(meta);
        } else {
            meta.name = srcName;
        }

        const globalList = this.config.disabledSources.global || [];
        const idx = globalList.indexOf(srcCode);
        if (idx !== -1) globalList.splice(idx, 1);

        this.saveConfig();

        return {
            success: true,
            source: {
                code: srcCode,
                name: srcName,
                category,
                filePath: destPath,
                fileName: destFileName
            }
        };
    }

    createCustomSource({ category, code, name, author, description }) {
        const safeCategory = assertSafeSourceCategory(category);
        const cleanCode = (code || '')
            .trim()
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .toUpperCase();
        if (!cleanCode) return { success: false, error: 'Source code is required.' };

        const cleanName = (name || cleanCode).trim();
        const cleanAuthor = (author || 'Homebrew Creator').trim();
        const cleanDesc = (description || '').trim();

        const targetDir = path.join(this.campaignDataDir, 'sources', safeCategory);
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }

        const fileName = path.basename(`${cleanCode.toLowerCase()}.json`);
        const filePath = path.resolve(targetDir, fileName);
        if (!isValidAssetPath(filePath, targetDir)) {
            return { success: false, error: 'Invalid destination path.' };
        }

        let scaffold = {
            source: cleanCode,
            name: cleanName,
            author: cleanAuthor,
            version: '1.0.0',
            description: cleanDesc
        };

        switch (category) {
            case 'bestiary':
                scaffold.monsters = [
                    {
                        id: `creature_${cleanCode.toLowerCase()}_sample_beast`,
                        name: 'Sample Homebrew Creature',
                        source: cleanCode,
                        size: 'Medium',
                        type: 'monstrosity',
                        alignment: 'unaligned',
                        ac: [{ ac: 14, from: ['natural armor'] }],
                        hp: { average: 45, formula: '6d8 + 18' },
                        speed: { walk: 30 },
                        str: 16,
                        dex: 14,
                        con: 16,
                        int: 6,
                        wis: 12,
                        cha: 8,
                        cr: '2',
                        crNumeric: 2,
                        passive: 11,
                        trait: [
                            {
                                name: 'Keen Senses',
                                entries: ['The creature has advantage on Wisdom (Perception) checks.']
                            }
                        ],
                        action: [
                            {
                                name: 'Multiattack',
                                entries: ['The creature makes two melee attacks.']
                            },
                            {
                                name: 'Claw',
                                entries: [
                                    'Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage.'
                                ]
                            }
                        ]
                    }
                ];
                break;

            case 'spells':
                scaffold.spells = [
                    {
                        id: `spell_${cleanCode.toLowerCase()}_sample_spell`,
                        name: 'Sample Homebrew Spell',
                        source: cleanCode,
                        level: 1,
                        school: 'Evocation',
                        time: [{ number: 1, unit: 'action' }],
                        range: { type: 'point', distance: { type: 'feet', amount: 60 } },
                        components: { v: true, s: true },
                        duration: [{ type: 'instant' }],
                        entries: [
                            'A burst of vibrant mystical energy flares at a point you choose. Each creature within 5 feet must make a Dexterity saving throw, taking 2d6 radiant damage on a failed save.'
                        ]
                    }
                ];
                break;

            case 'items':
                scaffold.items = [
                    {
                        id: `item_${cleanCode.toLowerCase()}_sample_blade`,
                        name: 'Sample Homebrew Weapon',
                        source: cleanCode,
                        type: 'M',
                        rarity: 'uncommon',
                        weight: 3,
                        entries: ['A finely balanced weapon imbued with ancient smithing techniques.']
                    }
                ];
                break;

            case 'tables':
                scaffold.table = [
                    {
                        id: `table_${cleanCode.toLowerCase()}_sample_table`,
                        name: 'Sample Roll Table',
                        source: cleanCode,
                        dice: '1d100',
                        caption: 'Sample Table Outcomes',
                        colLabels: ['d100', 'Effect'],
                        rows: [
                            ['01-50', 'First sample outcome occurs with subtle planar resonance.'],
                            ['51-100', 'Second sample outcome manifests with surging arcane power.']
                        ]
                    }
                ];
                break;

            default:
                scaffold[category] = [];
                break;
        }

        try {
            fs.writeFileSync(filePath, JSON.stringify(scaffold, null, 2), 'utf8');
        } catch (err) {
            return { success: false, error: `Failed to create file: ${err.message}` };
        }

        let meta = this.config.customSources.find((c) => c.fileName === fileName && c.category === category);
        if (!meta) {
            meta = {
                id: cleanCode,
                name: cleanName,
                category,
                fileName,
                author: cleanAuthor,
                version: '1.0.0',
                description: cleanDesc,
                license: 'Not specified',
                licenseUrl: '',
                attribution: ''
            };
            this.config.customSources.push(meta);
        }
        this.saveConfig();

        return {
            success: true,
            source: {
                code: cleanCode,
                name: cleanName,
                category,
                filePath,
                fileName
            }
        };
    }

    deleteCustomSource(category, sourceCode) {
        const cleanCode = String(sourceCode).trim().toUpperCase();
        const all = this.getAllSources();
        const cat = all.categories.find((c) => c.id === category);
        if (!cat) return { success: false, error: `Category '${category}' not found.` };

        const src = cat.sources.find((s) => s.code === cleanCode);
        if (!src) return { success: false, error: `Source '${cleanCode}' not found.` };

        if (!src.isCustom) {
            return {
                success: false,
                error: 'Built-in official sourcebooks cannot be deleted. You can toggle them Off.'
            };
        }

        try {
            if (fs.existsSync(src.filePath)) {
                fs.unlinkSync(src.filePath);
            }
        } catch (e) {
            return { success: false, error: `Failed to remove file: ${e.message}` };
        }

        this.config.customSources = (this.config.customSources || []).filter(
            (c) => !(c.fileName === src.fileName && c.category === category)
        );

        if (this.config.disabledSources.global) {
            this.config.disabledSources.global = this.config.disabledSources.global.filter(
                (c) => c.toUpperCase() !== cleanCode
            );
        }
        this.saveConfig();

        return { success: true, code: cleanCode, category };
    }

    getVttDataDir() {
        if (this.dataDir && fs.existsSync(this.dataDir)) return this.dataDir;
        const candidates = [
            path.join(this.rootDir, 'vtt', 'data'),
            path.join(process.cwd(), 'vtt', 'data'),
            path.join(this.rootDir, 'resources', 'app', 'vtt', 'data')
        ];
        for (const cand of candidates) {
            if (cand && fs.existsSync(cand)) return cand;
        }
        return this.dataDir;
    }

    searchCompendium(categoryOrParams, query = '', limit = 50) {
        let category = categoryOrParams;
        let rawQuery = query;
        let maxLimit = limit;

        if (typeof categoryOrParams === 'object' && categoryOrParams !== null) {
            category = categoryOrParams.category;
            rawQuery = categoryOrParams.query || '';
            maxLimit = categoryOrParams.limit || 50;
        }

        const cleanQuery = (rawQuery || '').toLowerCase().trim();
        if (!this.catalogCache) this.catalogCache = {};

        const catalogFileMap = {
            bestiary: 'bestiary-catalog.json',
            spells: 'spells-catalog.json',
            items: 'items-catalog.json',
            classes: 'classes-catalog.json',
            races: 'races-catalog.json',
            feats: 'feats-catalog.json',
            backgrounds: 'backgrounds-catalog.json',
            adventures: 'adventures.json',
            tables: path.join('generated', 'gendata-tables.json')
        };

        const targetCategories = !category || category === 'all' ? Object.keys(catalogFileMap) : [category];

        const vttDataDir = this.getVttDataDir();
        const matches = [];

        for (const cat of targetCategories) {
            let list = this.catalogCache[cat];
            if (!list) {
                try {
                    const targetFile = catalogFileMap[cat] || 'bestiary-catalog.json';
                    const fullPath = path.join(vttDataDir, targetFile);
                    if (fs.existsSync(fullPath)) {
                        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
                        list = Array.isArray(parsed)
                            ? parsed
                            : parsed.items || parsed[cat] || Object.values(parsed).find((v) => Array.isArray(v)) || [];
                        this.catalogCache[cat] = list;
                    } else {
                        list = [];
                    }
                } catch (err) {
                    console.error(`[SourceManager] Error loading catalog for search (${cat}):`, err);
                    list = [];
                }
            }

            // If category is feats, merge in optionalfeatures-catalog.json so invocations, metamagic, maneuvers, fighting styles appear!
            if (cat === 'feats') {
                if (!this.catalogCache['optionalfeatures']) {
                    try {
                        const optPath = path.join(vttDataDir, 'optionalfeatures-catalog.json');
                        if (fs.existsSync(optPath)) {
                            const parsedOpt = JSON.parse(fs.readFileSync(optPath, 'utf8'));
                            this.catalogCache['optionalfeatures'] = Array.isArray(parsedOpt)
                                ? parsedOpt
                                : parsedOpt.items || [];
                        } else {
                            this.catalogCache['optionalfeatures'] = [];
                        }
                    } catch (_) {
                        this.catalogCache['optionalfeatures'] = [];
                    }
                }
                if (this.catalogCache['optionalfeatures']?.length > 0) {
                    list = [
                        ...(list || []),
                        ...this.catalogCache['optionalfeatures'].map((o) => ({ ...o, isOptionalFeature: true }))
                    ];
                }
            }

            // Also incorporate custom sources for this category
            const customEntries = [];
            try {
                const customCatDir = path.join(this.campaignDataDir, 'sources', cat);
                if (fs.existsSync(customCatDir)) {
                    const files = fs.readdirSync(customCatDir).filter((f) => f.endsWith('.json'));
                    for (const file of files) {
                        try {
                            const content = JSON.parse(fs.readFileSync(path.join(customCatDir, file), 'utf8'));
                            const items = Array.isArray(content)
                                ? content
                                : content[cat] ||
                                  content.monster ||
                                  content.monsters ||
                                  content.spell ||
                                  content.spells ||
                                  content.item ||
                                  content.items ||
                                  Object.values(content).find((v) => Array.isArray(v)) ||
                                  [];
                            if (Array.isArray(items)) {
                                for (const it of items) {
                                    customEntries.push({
                                        ...it,
                                        isCustom: true,
                                        source: it.source || file.replace('.json', '').toUpperCase()
                                    });
                                }
                            }
                        } catch (_) {}
                    }
                }
            } catch (_) {}

            const combinedList = [...(list || []), ...customEntries];

            for (const item of combinedList) {
                const name = item.name || item.id || '';
                const source = item.source || '';
                if (
                    !cleanQuery ||
                    name.toLowerCase().includes(cleanQuery) ||
                    source.toLowerCase().includes(cleanQuery)
                ) {
                    let summary = '';
                    if (cat === 'bestiary')
                        summary = `CR ${item.cr ?? '—'} • ${item.size || ''} ${item.type || ''}`.trim();
                    else if (cat === 'spells')
                        summary =
                            `${item.level === 0 ? 'Cantrip' : 'Level ' + item.level} • ${item.school || ''}`.trim();
                    else if (cat === 'items') summary = `${item.rarity || 'Mundane'} • ${item.type || 'Item'}`.trim();
                    else if (cat === 'classes')
                        summary = item.isSubclass
                            ? `${item.className || 'Class'} Subclass`
                            : `Hit Die ${item.hitDie || 'd8'}`;
                    else if (cat === 'races') summary = `Speed ${item.speed?.walk || item.speed || 30} ft`;
                    else if (cat === 'feats')
                        summary = item.isOptionalFeature
                            ? `${item.featureTypeName || 'Optional Feature'} • ${item.prerequisite || 'General'}`
                            : `Feat • ${item.prerequisite || 'General'}`;
                    else if (cat === 'backgrounds') summary = 'Background';
                    else if (cat === 'tables') summary = `${item.dice || 'd100'} • Table`;
                    else summary = source;

                    matches.push({
                        id: item.id || `${name}_${source}`,
                        name,
                        source,
                        category: cat,
                        summary,
                        cr: item.cr,
                        level: item.level,
                        rarity: item.rarity,
                        isCustom: !!item.isCustom,
                        isSubclass: !!item.isSubclass,
                        className: item.className,
                        classSource: item.classSource,
                        item
                    });
                    if (matches.length >= maxLimit) break;
                }

                // If this is a class with subclasses, also surface each subclass in search results!
                if (cat === 'classes' && Array.isArray(item.subclasses)) {
                    for (const sc of item.subclasses) {
                        const scName = sc.name || sc.shortName || '';
                        const scSource = sc.source || item.source || '';
                        if (
                            !cleanQuery ||
                            scName.toLowerCase().includes(cleanQuery) ||
                            scSource.toLowerCase().includes(cleanQuery) ||
                            (name && name.toLowerCase().includes(cleanQuery))
                        ) {
                            matches.push({
                                id: sc.id || `subclass_${scName}_${scSource}`,
                                name: scName,
                                source: scSource,
                                category: 'classes',
                                summary: `${item.name} Subclass`,
                                isSubclass: true,
                                className: item.name,
                                classSource: item.source,
                                isCustom: !!item.isCustom,
                                item: { ...sc, className: item.name, classSource: item.source, isSubclass: true }
                            });
                            if (matches.length >= maxLimit) break;
                        }
                    }
                }
            }
            if (matches.length >= maxLimit) break;
        }

        return { success: true, results: matches };
    }

    getEntityFullData(categoryOrParams, name = '', source = '') {
        let category = categoryOrParams;
        let rawName = name;
        let rawSource = source;

        if (typeof categoryOrParams === 'object' && categoryOrParams !== null) {
            category = categoryOrParams.category;
            rawName = categoryOrParams.name || '';
            rawSource = categoryOrParams.source || '';
        }

        const cleanName = (rawName || '').toLowerCase().trim();
        const cleanSource = (rawSource || '').toLowerCase().trim();
        if (cleanSource && !/^[a-z0-9._-]+$/i.test(cleanSource)) {
            return { success: false, error: 'Invalid source identifier' };
        }
        const safeCategory = this.assertSafeSourceCategory ? category : category;
        if (!/^[a-z0-9_-]+$/i.test(String(safeCategory || ''))) {
            return { success: false, error: 'Invalid category identifier' };
        }
        const vttDataDir = this.getVttDataDir();

        try {
            const normalizedDirMap = {
                bestiary: 'bestiary-normalized',
                spells: 'spells-normalized',
                items: 'items-normalized',
                classes: 'classes-normalized',
                races: 'races-normalized',
                feats: 'feats-normalized',
                backgrounds: 'backgrounds-normalized'
            };

            const folderName = normalizedDirMap[category];
            if (folderName) {
                // 1. Try exact partition file
                if (cleanSource) {
                    const partitionPath = path.join(vttDataDir, folderName, `${category}-${cleanSource}.json`);
                    if (fs.existsSync(partitionPath)) {
                        const content = JSON.parse(fs.readFileSync(partitionPath, 'utf8'));
                        const arr = Array.isArray(content)
                            ? content
                            : content[category] ||
                              content.monster ||
                              content.monsters ||
                              content.spell ||
                              content.spells ||
                              content.item ||
                              content.items ||
                              Object.values(content).find((v) => Array.isArray(v)) ||
                              [];
                        const match = arr.find((e) => (e.name || '').toLowerCase().trim() === cleanName);
                        if (match) return { success: true, data: match, entity: match };

                        // If category is classes, check if it's a subclass inside this partition
                        if (category === 'classes') {
                            for (const cls of arr) {
                                if (Array.isArray(cls.subclasses)) {
                                    const subMatch = cls.subclasses.find(
                                        (sc) =>
                                            (sc.name || '').toLowerCase().trim() === cleanName ||
                                            (sc.shortName || '').toLowerCase().trim() === cleanName ||
                                            (sc.id || '').toLowerCase().trim() === cleanName
                                    );
                                    if (subMatch) {
                                        const wrapped = {
                                            ...subMatch,
                                            className: cls.name,
                                            classSource: cls.source,
                                            isSubclass: true
                                        };
                                        return { success: true, data: wrapped, entity: wrapped };
                                    }
                                }
                            }
                        }
                    }
                }

                // 2. Fallback: Search all partitions in folderName
                const catDir = path.join(vttDataDir, folderName);
                if (fs.existsSync(catDir)) {
                    const files = fs.readdirSync(catDir).filter((f) => f.endsWith('.json'));
                    for (const f of files) {
                        try {
                            const content = JSON.parse(fs.readFileSync(path.join(catDir, f), 'utf8'));
                            const arr = Array.isArray(content)
                                ? content
                                : content[category] ||
                                  content.monster ||
                                  content.monsters ||
                                  content.spell ||
                                  content.spells ||
                                  content.item ||
                                  content.items ||
                                  Object.values(content).find((v) => Array.isArray(v)) ||
                                  [];
                            const match = arr.find(
                                (e) =>
                                    (e.name || '').toLowerCase().trim() === cleanName &&
                                    (!cleanSource || (e.source || '').toLowerCase().trim() === cleanSource)
                            );
                            if (match) return { success: true, data: match, entity: match };

                            // If classes, check subclasses in all partitions
                            if (category === 'classes') {
                                for (const cls of arr) {
                                    if (Array.isArray(cls.subclasses)) {
                                        const subMatch = cls.subclasses.find(
                                            (sc) =>
                                                ((sc.name || '').toLowerCase().trim() === cleanName ||
                                                    (sc.shortName || '').toLowerCase().trim() === cleanName ||
                                                    (sc.id || '').toLowerCase().trim() === cleanName) &&
                                                (!cleanSource ||
                                                    (sc.source || cls.source || '').toLowerCase().trim() ===
                                                        cleanSource)
                                        );
                                        if (subMatch) {
                                            const wrapped = {
                                                ...subMatch,
                                                className: cls.name,
                                                classSource: cls.source,
                                                isSubclass: true
                                            };
                                            return { success: true, data: wrapped, entity: wrapped };
                                        }
                                    }
                                }
                            }
                        } catch (_) {}
                    }
                }
            }

            // 3. For Feats: check optionalfeatures-normalized/
            if (category === 'feats') {
                const optDir = path.join(vttDataDir, 'optionalfeatures-normalized');
                if (fs.existsSync(optDir)) {
                    if (cleanSource) {
                        const optPart = path.join(optDir, `optionalfeatures-${cleanSource}.json`);
                        if (fs.existsSync(optPart)) {
                            try {
                                const content = JSON.parse(fs.readFileSync(optPart, 'utf8'));
                                const arr = Array.isArray(content)
                                    ? content
                                    : Object.values(content).find((v) => Array.isArray(v)) || [];
                                const match = arr.find((e) => (e.name || '').toLowerCase().trim() === cleanName);
                                if (match)
                                    return {
                                        success: true,
                                        data: { ...match, isOptionalFeature: true },
                                        entity: { ...match, isOptionalFeature: true }
                                    };
                            } catch (_) {}
                        }
                    }

                    const optFiles = fs.readdirSync(optDir).filter((f) => f.endsWith('.json'));
                    for (const ofile of optFiles) {
                        try {
                            const content = JSON.parse(fs.readFileSync(path.join(optDir, ofile), 'utf8'));
                            const arr = Array.isArray(content)
                                ? content
                                : Object.values(content).find((v) => Array.isArray(v)) || [];
                            const match = arr.find(
                                (e) =>
                                    (e.name || '').toLowerCase().trim() === cleanName &&
                                    (!cleanSource || (e.source || '').toLowerCase().trim() === cleanSource)
                            );
                            if (match)
                                return {
                                    success: true,
                                    data: { ...match, isOptionalFeature: true },
                                    entity: { ...match, isOptionalFeature: true }
                                };
                        } catch (_) {}
                    }
                }
            }

            // 3b. Check tables
            if (category === 'tables') {
                const tableFiles = [
                    path.join(vttDataDir, 'generated', 'gendata-tables.json'),
                    path.join(this.rootDir, 'vtt', 'data', 'generated', 'gendata-tables.json'),
                    path.join(this.rootDir, '5etools-src', 'data', 'tables.json')
                ];
                for (const tf of tableFiles) {
                    if (fs.existsSync(tf)) {
                        try {
                            const parsed = JSON.parse(fs.readFileSync(tf, 'utf8'));
                            const arr = Array.isArray(parsed?.table)
                                ? parsed.table
                                : Array.isArray(parsed)
                                  ? parsed
                                  : [];
                            const match = arr.find(
                                (e) =>
                                    (e.name || '').toLowerCase().trim() === cleanName &&
                                    (!cleanSource || (e.source || '').toLowerCase().trim() === cleanSource)
                            );
                            if (match) return { success: true, data: match, entity: match };
                        } catch (_) {}
                    }
                }
            }

            // 4. Check custom sources
            const customCatDir = path.join(this.campaignDataDir, 'sources', category);
            if (fs.existsSync(customCatDir)) {
                const customFiles = fs.readdirSync(customCatDir).filter((f) => f.endsWith('.json'));
                for (const cf of customFiles) {
                    try {
                        const content = JSON.parse(fs.readFileSync(path.join(customCatDir, cf), 'utf8'));
                        const arr = Array.isArray(content)
                            ? content
                            : content[category] ||
                              content.monster ||
                              content.monsters ||
                              content.spell ||
                              content.spells ||
                              content.item ||
                              content.items ||
                              Object.values(content).find((v) => Array.isArray(v)) ||
                              [];
                        const match = arr.find((e) => (e.name || '').toLowerCase().trim() === cleanName);
                        if (match) return { success: true, data: match, entity: match };
                    } catch (_) {}
                }
            }

            // 5. Fallback to catalog caches
            if (this.catalogCache && this.catalogCache[category]) {
                const match = this.catalogCache[category].find(
                    (e) =>
                        (e.name || '').toLowerCase().trim() === cleanName &&
                        (!cleanSource || (e.source || '').toLowerCase().trim() === cleanSource)
                );
                if (match) return { success: true, data: match, entity: match };
            }
            if (category === 'feats' && this.catalogCache && this.catalogCache['optionalfeatures']) {
                const match = this.catalogCache['optionalfeatures'].find(
                    (e) =>
                        (e.name || '').toLowerCase().trim() === cleanName &&
                        (!cleanSource || (e.source || '').toLowerCase().trim() === cleanSource)
                );
                if (match)
                    return {
                        success: true,
                        data: { ...match, isOptionalFeature: true },
                        entity: { ...match, isOptionalFeature: true }
                    };
            }
        } catch (e) {
            console.error(`[SourceManager] Error retrieving full entity data:`, e);
        }

        return { success: false, error: 'Entity data not found' };
    }

    exportSource(category, code, targetPath) {
        const details = this.getSourceDetails(category, code);
        if (!details || !details.success) {
            return { success: false, error: details?.error || 'Source not found.' };
        }

        try {
            fs.writeFileSync(targetPath, details.rawJson, 'utf8');
            return { success: true, path: targetPath, filePath: targetPath };
        } catch (err) {
            return { success: false, error: `Failed to export: ${err.message}` };
        }
    }

    saveAssetImage(tempFilePath) {
        try {
            const assetsDir = path.join(this.campaignDataDir, 'assets', 'tokens');
            if (!fs.existsSync(assetsDir)) {
                fs.mkdirSync(assetsDir, { recursive: true });
            }

            const ext = path.extname(tempFilePath) || '.png';
            const destName = `token-${Date.now()}-${Math.random().toString(36).slice(2, 7)}${ext}`;
            const destPath = path.join(assetsDir, destName);
            fs.copyFileSync(tempFilePath, destPath);

            return {
                success: true,
                webPath: `/assets/tokens/${destName}`,
                localPath: destPath
            };
        } catch (err) {
            return { success: false, error: `Failed to save asset: ${err.message}` };
        }
    }

    searchAllCompendium(query, options = {}) {
        const cleanQuery = (query || '').toLowerCase().trim();
        if (!cleanQuery) return { success: true, results: [] };

        const limit = options.limit || 40;
        const requestedCategory = options.category || null;
        const categoriesToSearch = requestedCategory
            ? [requestedCategory]
            : ['bestiary', 'spells', 'items', 'classes', 'races', 'feats', 'backgrounds', 'adventures', 'tables'];

        const matches = [];

        for (const cat of categoriesToSearch) {
            const searchRes = this.searchCompendium(cat, cleanQuery, 20);
            if (searchRes && searchRes.results) {
                for (const item of searchRes.results) {
                    matches.push({
                        id: item.id,
                        name: item.name,
                        source: item.source,
                        category: cat,
                        summary: item.summary,
                        details: item.summary
                    });
                    if (matches.length >= limit) break;
                }
            }
            if (matches.length >= limit) break;
        }

        return { success: true, results: matches };
    }

    getFormattedStatblock(category, name, source) {
        const fullRes = this.getEntityFullData(category, name, source);
        let entity = fullRes?.entity;

        // If not found in partition, fallback to catalogCache
        if (!entity && this.catalogCache && this.catalogCache[category]) {
            const cleanName = (name || '').toLowerCase().trim();
            const cleanSource = (source || '').toLowerCase().trim();
            entity = this.catalogCache[category].find(
                (e) =>
                    (e.name || '').toLowerCase().trim() === cleanName &&
                    (!cleanSource || (e.source || '').toLowerCase().trim() === cleanSource)
            );
        }

        if (!entity) {
            return { success: false, error: fullRes?.error || 'Entity not found' };
        }

        let statblock = { ...entity };
        if (category === 'bestiary') {
            const primaryAc =
                entity.primaryAc !== undefined
                    ? entity.primaryAc
                    : Array.isArray(entity.ac)
                      ? typeof entity.ac[0] === 'object'
                          ? entity.ac[0]?.value
                          : entity.ac[0]
                      : entity.ac;

            const acCondition = entity.acCondition || (Array.isArray(entity.ac) && entity.ac[0]?.condition) || '';

            const hpAvg =
                entity.hp && typeof entity.hp === 'object'
                    ? entity.hp.average || entity.hpAvg || 10
                    : typeof entity.hp === 'number'
                      ? entity.hp
                      : entity.hpAvg || 10;

            const hpFormula =
                entity.hp && typeof entity.hp === 'object' && entity.hp.formula
                    ? entity.hp.formula
                    : entity.hpFormula || '';

            const speedWalk =
                entity.speed && typeof entity.speed === 'object' ? entity.speed.walk || 30 : entity.speedWalk || 30;
            const speedFly =
                entity.speed && typeof entity.speed === 'object' ? entity.speed.fly || 0 : entity.speedFly || 0;
            const speedSwim =
                entity.speed && typeof entity.speed === 'object' ? entity.speed.swim || 0 : entity.speedSwim || 0;
            const speedClimb =
                entity.speed && typeof entity.speed === 'object' ? entity.speed.climb || 0 : entity.speedClimb || 0;
            const speedBurrow =
                entity.speed && typeof entity.speed === 'object' ? entity.speed.burrow || 0 : entity.speedBurrow || 0;

            const formatCardItems = (arr) => {
                if (!Array.isArray(arr)) return [];
                return arr.map((item) => ({
                    name: item.name || 'Action',
                    text: flatten5eEntries(item.entries || item.text || item.descriptionHtml || item)
                }));
            };

            statblock = {
                ...entity,
                name: entity.name || name,
                source: entity.source || source,
                ac: primaryAc || 10,
                acCondition,
                hpAvg,
                hpFormula,
                speedWalk,
                speedFly,
                speedSwim,
                speedClimb,
                speedBurrow,
                str: entity.str || entity.abilities?.str?.score || 10,
                dex: entity.dex || entity.abilities?.dex?.score || 10,
                con: entity.con || entity.abilities?.con?.score || 10,
                int: entity.int || entity.abilities?.int?.score || 10,
                wis: entity.wis || entity.abilities?.wis?.score || 10,
                cha: entity.cha || entity.abilities?.cha?.score || 10,
                senses: Array.isArray(entity.senses)
                    ? entity.senses.join(', ')
                    : entity.senses?.sensesString || entity.senses || '',
                languages: Array.isArray(entity.languages) ? entity.languages.join(', ') : entity.languages || '',
                traits: formatCardItems(entity.traits || entity.trait),
                actions: formatCardItems(entity.actions || entity.action),
                reactions: formatCardItems(entity.reactions || entity.reaction),
                legendaryActions: formatCardItems(
                    entity.legendaryActions?.entries || entity.legendaryActions || entity.legendary
                )
            };
        }

        return {
            success: true,
            category,
            name: statblock.name || name,
            source: statblock.source || source,
            statblock,
            entity: statblock
        };
    }

    inspectImportFiles(inputPaths = []) {
        const tempDir = path.join(this.campaignDataDir, 'scratch', 'import-temp');
        if (!fs.existsSync(tempDir)) {
            fs.mkdirSync(tempDir, { recursive: true });
        }

        const jsonFiles = [];

        const collectJsonFiles = (targetPath) => {
            try {
                if (!fs.existsSync(targetPath)) return;
                const stat = fs.statSync(targetPath);
                if (stat.isDirectory()) {
                    const entries = fs.readdirSync(targetPath);
                    for (const entry of entries) {
                        collectJsonFiles(path.join(targetPath, entry));
                    }
                } else if (stat.isFile()) {
                    const ext = path.extname(targetPath).toLowerCase();
                    if (ext === '.json') {
                        jsonFiles.push(targetPath);
                    } else if (ext === '.zip') {
                        const extractDir = path.join(
                            tempDir,
                            `zip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
                        );
                        fs.mkdirSync(extractDir, { recursive: true });
                        try {
                            const tarBin = process.platform === 'win32' ? 'tar.exe' : 'tar';
                            validateZipArchiveEntries(targetPath, tarBin);
                            execFileSync(tarBin, ['-xf', targetPath, '-C', extractDir], { stdio: 'ignore' });
                            collectJsonFiles(extractDir);
                        } catch (err) {
                            console.warn('[SourceManager] Failed to extract zip with tar:', err);
                        }
                    }
                }
            } catch (err) {
                console.warn(`[SourceManager] Error inspecting path: ${targetPath}`, err);
            }
        };

        for (const p of inputPaths) {
            collectJsonFiles(p);
        }

        const inspected = [];

        for (const filePath of jsonFiles) {
            try {
                const contentStr = fs.readFileSync(filePath, 'utf8');
                const parsed = JSON.parse(contentStr);

                const fileName = path.basename(filePath);
                let category = 'bestiary';
                let detectedSource = 'HOMEBREW';
                let entryCount = 0;

                // Detect content category
                if (parsed.monster || (Array.isArray(parsed) && parsed[0]?.cr !== undefined)) {
                    category = 'bestiary';
                    entryCount = parsed.monster ? parsed.monster.length : parsed.length;
                } else if (parsed.spell || (Array.isArray(parsed) && parsed[0]?.school !== undefined)) {
                    category = 'spells';
                    entryCount = parsed.spell ? parsed.spell.length : parsed.length;
                } else if (
                    parsed.item ||
                    parsed.baseitem ||
                    (Array.isArray(parsed) && (parsed[0]?.rarity !== undefined || parsed[0]?.reqAttune !== undefined))
                ) {
                    category = 'items';
                    entryCount = parsed.item ? parsed.item.length : parsed.length;
                } else if (
                    parsed.table ||
                    parsed.tables ||
                    (Array.isArray(parsed) &&
                        (parsed[0]?.rows !== undefined ||
                            parsed[0]?.colLabels !== undefined ||
                            parsed[0]?.dice !== undefined))
                ) {
                    category = 'tables';
                    entryCount = parsed.table
                        ? parsed.table.length
                        : parsed.tables
                          ? parsed.tables.length
                          : parsed.length;
                } else if (parsed.class || parsed.subclass || (Array.isArray(parsed) && parsed[0]?.hd !== undefined)) {
                    category = 'classes';
                    entryCount = parsed.class
                        ? parsed.class.length
                        : parsed.subclass
                          ? parsed.subclass.length
                          : parsed.length;
                } else if (parsed.race || (Array.isArray(parsed) && parsed[0]?.raceName !== undefined)) {
                    category = 'races';
                    entryCount = parsed.race ? parsed.race.length : parsed.length;
                } else if (parsed.feat || (Array.isArray(parsed) && parsed[0]?.prerequisite !== undefined)) {
                    category = 'feats';
                    entryCount = parsed.feat ? parsed.feat.length : parsed.length;
                } else if (
                    parsed.background ||
                    (Array.isArray(parsed) && parsed[0]?.skillProficiencies !== undefined)
                ) {
                    category = 'backgrounds';
                    entryCount = parsed.background ? parsed.background.length : parsed.length;
                } else if (
                    parsed.adventure ||
                    parsed.data ||
                    (Array.isArray(parsed) && parsed[0]?.story !== undefined)
                ) {
                    category = 'adventures';
                    entryCount = parsed.adventure
                        ? parsed.adventure.length
                        : parsed.data
                          ? parsed.data.length
                          : parsed.length;
                } else {
                    const lower = fileName.toLowerCase();
                    if (lower.includes('bestiary') || lower.includes('monster')) category = 'bestiary';
                    else if (lower.includes('spell')) category = 'spells';
                    else if (lower.includes('item')) category = 'items';
                    else if (lower.includes('class')) category = 'classes';
                    else if (lower.includes('race')) category = 'races';
                    else if (lower.includes('feat')) category = 'feats';
                    else if (lower.includes('background')) category = 'backgrounds';
                    else if (lower.includes('adventure') || lower.includes('book')) category = 'adventures';
                    else if (lower.includes('table') || lower.includes('hazard') || lower.includes('deck'))
                        category = 'tables';

                    if (Array.isArray(parsed)) entryCount = parsed.length;
                    else if (typeof parsed === 'object' && parsed !== null) {
                        const arr = Object.values(parsed).find((v) => Array.isArray(v));
                        entryCount = arr ? arr.length : 1;
                    }
                }

                // Detect source code
                if (parsed._meta?.sources?.[0]?.json) {
                    detectedSource = parsed._meta.sources[0].json.toUpperCase();
                } else {
                    const firstItem = Array.isArray(parsed)
                        ? parsed[0]
                        : Object.values(parsed).find((v) => Array.isArray(v))?.[0];
                    if (firstItem?.source) {
                        detectedSource = String(firstItem.source).toUpperCase();
                    } else {
                        detectedSource =
                            fileName
                                .replace(/\.json$/i, '')
                                .toUpperCase()
                                .replace(/[^A-Z0-9_-]/g, '')
                                .slice(0, 12) || 'CUSTOM';
                    }
                }

                const targetDir = path.join(this.campaignDataDir, 'sources', category);
                const targetFile = path.join(targetDir, fileName);
                const hasConflict = fs.existsSync(targetFile);

                inspected.push({
                    filePath,
                    originalPath: filePath,
                    fileName,
                    category,
                    detectedCategory: category,
                    sourceCode: detectedSource,
                    detectedSource,
                    entryCount,
                    hasConflict
                });
            } catch (err) {
                console.warn(`[SourceManager] Could not parse JSON file: ${filePath}`, err);
            }
        }

        return {
            success: true,
            candidates: inspected,
            files: inspected
        };
    }

    bulkImportSources(candidates = [], conflictDecisions = {}, importMetadata = null) {
        let imported = 0;
        let skipped = 0;
        const results = [];

        for (const item of candidates) {
            try {
                const cat = assertSafeSourceCategory(item.category || item.detectedCategory || 'bestiary');
                const targetDir = path.join(this.campaignDataDir, 'sources', cat);
                if (!fs.existsSync(targetDir)) {
                    fs.mkdirSync(targetDir, { recursive: true });
                }

                const rawBaseName = path.basename(String(item.fileName || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
                if (!rawBaseName || rawBaseName === '.' || rawBaseName === '..') {
                    results.push({ fileName: item.fileName, status: 'error', error: 'Invalid file name' });
                    continue;
                }
                let finalFileName = rawBaseName;
                let destPath = path.resolve(targetDir, finalFileName);
                if (!isValidAssetPath(destPath, targetDir)) {
                    results.push({ fileName: item.fileName, status: 'error', error: 'Invalid destination path' });
                    continue;
                }
                const srcPath = item.filePath || item.originalPath;

                if (!srcPath || !fs.existsSync(srcPath)) {
                    results.push({ fileName: item.fileName, status: 'error', error: 'Source file does not exist' });
                    continue;
                }

                if (fs.existsSync(destPath)) {
                    const decision =
                        conflictDecisions[srcPath] ||
                        conflictDecisions[item.fileName] ||
                        conflictDecisions[item.originalPath] ||
                        'overwrite';
                    if (decision === 'skip') {
                        skipped++;
                        results.push({ fileName: item.fileName, status: 'skipped' });
                        continue;
                    } else if (decision === 'rename') {
                        const ext = path.extname(item.fileName);
                        const base = path.basename(item.fileName, ext).replace(/[^a-z0-9._-]/gi, '_') || 'source';
                        let counter = 1;
                        while (fs.existsSync(destPath)) {
                            finalFileName = `${base}_copy${counter > 1 ? counter : ''}${ext}`;
                            destPath = path.join(targetDir, finalFileName);
                            counter++;
                        }
                    }
                }

                if (!isValidAssetPath(destPath, targetDir)) {
                    throw new Error(`Invalid destination path for ${item.fileName}`);
                }
                fs.copyFileSync(srcPath, destPath);

                const code = (item.sourceCode || item.detectedSource || 'CUSTOM').toUpperCase();
                const prov = item.importMetadata || importMetadata || {};
                const sourceUrl = prov.sourceUrl || null;
                const importedAt = prov.importedAt || new Date().toISOString();
                const license = prov.license || 'Not specified';
                const licenseUrl = prov.licenseUrl || '';
                const attribution = prov.attribution || '';

                const existingCustom = this.config.customSources.find(
                    (s) => s.category === cat && s.code === code && s.fileName === finalFileName
                );
                if (!existingCustom) {
                    this.config.customSources.push({
                        id: `custom_${cat}_${code.toLowerCase()}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                        category: cat,
                        code,
                        name: prov.sourceName || (item.sourceName ? item.sourceName : `${code} Compendium`),
                        author: prov.author || 'Imported',
                        version: prov.version || '1.0.0',
                        description:
                            prov.description ||
                            (sourceUrl
                                ? `Imported from ${sourceUrl} on ${new Date().toLocaleDateString()}`
                                : `Bulk imported on ${new Date().toLocaleDateString()}`),
                        fileName: finalFileName,
                        filePath: destPath,
                        isCustom: true,
                        sourceUrl,
                        importedAt,
                        license,
                        licenseUrl,
                        attribution,
                        ...(prov.imageBaseUrl ? { imageBaseUrl: prov.imageBaseUrl } : {}),
                        ...(prov.stripImgPrefix ? { stripImgPrefix: true } : {}),
                        createdAt: new Date().toISOString()
                    });
                } else {
                    if (sourceUrl) existingCustom.sourceUrl = sourceUrl;
                    if (importedAt) existingCustom.importedAt = importedAt;
                    if (license) existingCustom.license = license;
                    if (licenseUrl !== undefined) existingCustom.licenseUrl = licenseUrl;
                    if (attribution !== undefined) existingCustom.attribution = attribution;
                    if (prov.imageBaseUrl) existingCustom.imageBaseUrl = prov.imageBaseUrl;
                    if (prov.stripImgPrefix !== undefined) existingCustom.stripImgPrefix = Boolean(prov.stripImgPrefix);
                    if (prov.sourceName) existingCustom.name = prov.sourceName;
                }

                // Dual persistence: sync provenance & license directly into file's _meta
                try {
                    if (fs.existsSync(destPath)) {
                        const fileContent = JSON.parse(fs.readFileSync(destPath, 'utf8'));
                        if (fileContent && typeof fileContent === 'object' && !Array.isArray(fileContent)) {
                            if (!fileContent._meta) fileContent._meta = {};
                            fileContent._meta.provenance = {
                                sourceUrl,
                                importedAt,
                                license,
                                licenseUrl,
                                attribution
                            };
                            if (Array.isArray(fileContent._meta.sources) && fileContent._meta.sources[0]) {
                                const s0 = fileContent._meta.sources[0];
                                s0.license = license;
                                s0.licenseUrl = licenseUrl;
                                s0.attribution = attribution;
                                if (sourceUrl && !s0.url) s0.url = sourceUrl;
                                if (prov.sourceName && !s0.full) s0.full = prov.sourceName;
                            }
                            fs.writeFileSync(destPath, JSON.stringify(fileContent, null, 2), 'utf8');
                        }
                    }
                } catch (syncErr) {
                    console.warn('[SourceManager] Could not synchronize provenance to file:', syncErr);
                }

                imported++;
                results.push({ fileName: item.fileName, finalFileName, category: cat, status: 'imported' });
            } catch (err) {
                console.error(`[SourceManager] Failed to import file ${item.fileName}:`, err);
                results.push({ fileName: item.fileName, status: 'error', error: err.message });
            }
        }

        this.saveConfig();
        this.cachedBuiltinCategories = null;

        return {
            success: true,
            importedCount: imported,
            skippedCount: skipped,
            results
        };
    }

    /**
     * Directly import homebrew from a 5eTools or GitHub JSON URL
     */
    async importFromUrl(url, optionalMetadata = {}) {
        if (!url || typeof url !== 'string') {
            return { success: false, error: 'Invalid URL provided.' };
        }
        const cleanUrl = url.trim();
        if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
            return { success: false, error: 'URL must begin with http:// or https://' };
        }

        const scratchDir = path.join(this.campaignDataDir, 'scratch', 'url-imports');
        if (!fs.existsSync(scratchDir)) {
            fs.mkdirSync(scratchDir, { recursive: true });
        }

        try {
            const { response: res } = await this.fetchPublicUrl(cleanUrl);
            if (!res.ok) {
                return {
                    success: false,
                    error: `Failed to download file from URL (HTTP ${res.status}: ${res.statusText})`
                };
            }
            const text = await res.text();
            let json = null;
            try {
                json = JSON.parse(text);
            } catch (e) {
                return { success: false, error: 'The URL did not return valid JSON content.' };
            }

            let detectedLicense = 'Not specified';
            let detectedLicenseUrl = '';
            let detectedAttribution = '';
            let detectedSourceName = '';

            if (json && typeof json === 'object') {
                const s0 = json._meta?.sources?.[0];
                if (s0) {
                    if (typeof s0.full === 'string' && s0.full.trim()) detectedSourceName = s0.full.trim();
                    if (typeof s0.license === 'string' && s0.license.trim()) detectedLicense = s0.license.trim();
                    if (typeof s0.licenseUrl === 'string' && s0.licenseUrl.trim())
                        detectedLicenseUrl = s0.licenseUrl.trim();
                    if (typeof s0.attribution === 'string' && s0.attribution.trim())
                        detectedAttribution = s0.attribution.trim();
                    if (!detectedLicenseUrl && typeof s0.url === 'string' && s0.url.toLowerCase().includes('license')) {
                        detectedLicenseUrl = s0.url.trim();
                    }
                }
                if (json._meta?.license && typeof json._meta.license === 'string' && json._meta.license.trim()) {
                    detectedLicense = json._meta.license.trim();
                } else if (json.license && typeof json.license === 'string' && json.license.trim()) {
                    detectedLicense = json.license.trim();
                }
                if (json._meta?.provenance && typeof json._meta.provenance === 'object') {
                    const prov = json._meta.provenance;
                    if (typeof prov.license === 'string' && prov.license.trim()) detectedLicense = prov.license.trim();
                    if (typeof prov.licenseUrl === 'string' && prov.licenseUrl.trim())
                        detectedLicenseUrl = prov.licenseUrl.trim();
                    if (typeof prov.attribution === 'string' && prov.attribution.trim())
                        detectedAttribution = prov.attribution.trim();
                    if (typeof prov.sourceName === 'string' && prov.sourceName.trim())
                        detectedSourceName = prov.sourceName.trim();
                }
            }

            const sourceName =
                (optionalMetadata.sourceName && optionalMetadata.sourceName.trim()) || detectedSourceName;
            const license =
                (optionalMetadata.license && optionalMetadata.license.trim()) || detectedLicense || 'Not specified';
            const licenseUrl =
                (optionalMetadata.licenseUrl && optionalMetadata.licenseUrl.trim()) || detectedLicenseUrl;
            const attribution =
                (optionalMetadata.attribution && optionalMetadata.attribution.trim()) || detectedAttribution;
            const importedAt = new Date().toISOString();

            const detectedCode = detect5etoolsSourceCode(json, '');
            const refPaths = extractReferencedImagePaths(json, detectedCode);
            let resolvedImageInfo = null;
            if (refPaths.length > 0) {
                resolvedImageInfo = await probeWorkingImageBase(cleanUrl, refPaths, async (u, opts) => {
                    try {
                        const { response: r } = await this.fetchPublicUrl(u, opts);
                        return r;
                    } catch (_) {
                        return null;
                    }
                });
            }

            const shouldLocalize = Boolean(
                optionalMetadata.localizeImages && resolvedImageInfo?.imageBaseUrl && refPaths.length > 0
            );
            if (shouldLocalize) {
                const assetsRoot = path.resolve(this.campaignDataDir, 'assets');
                const concurrency = 6;
                const onComplete = optionalMetadata.onLocalizedComplete;
                const imgBase = resolvedImageInfo.imageBaseUrl;
                const stripPrefix = Boolean(resolvedImageInfo.stripImgPrefix);
                void (async () => {
                    let nextIdx = 0;
                    let downloaded = 0;
                    const worker = async () => {
                        while (nextIdx < refPaths.length) {
                            const relPath = refPaths[nextIdx++];
                            const dest = path.resolve(assetsRoot, relPath.replace(/^\/+/, ''));
                            if (!dest.startsWith(assetsRoot + path.sep)) continue;
                            try {
                                const remoteUrl = resolveRemoteImageUrl(relPath, imgBase, stripPrefix);
                                const { response: imgRes } = await this.fetchPublicUrl(remoteUrl);
                                if (imgRes && imgRes.ok) {
                                    const buf = Buffer.from(await imgRes.arrayBuffer());
                                    fs.mkdirSync(path.dirname(dest), { recursive: true });
                                    fs.writeFileSync(dest, buf);
                                    downloaded++;
                                }
                            } catch (_) {}
                        }
                    };
                    await Promise.all(Array.from({ length: Math.min(concurrency, refPaths.length) }, () => worker()));
                    if (typeof onComplete === 'function') {
                        try {
                            await onComplete(downloaded);
                        } catch (_) {}
                    }
                })();
            }

            const importMetadata = {
                sourceUrl: cleanUrl,
                importedAt,
                sourceName,
                license,
                licenseUrl,
                attribution,
                ...(resolvedImageInfo?.imageBaseUrl ? { imageBaseUrl: resolvedImageInfo.imageBaseUrl } : {}),
                ...(resolvedImageInfo?.stripImgPrefix ? { stripImgPrefix: true } : {})
            };

            let parsedPathName = 'imported_compendium.json';
            try {
                const u = new URL(cleanUrl);
                parsedPathName = path.basename(u.pathname) || 'imported_compendium.json';
            } catch (_) {}

            if (!parsedPathName.endsWith('.json')) parsedPathName += '.json';
            const uniqueSubdir = path.join(scratchDir, `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
            fs.mkdirSync(uniqueSubdir, { recursive: true });
            const tempFilePath = path.join(uniqueSubdir, parsedPathName);
            fs.writeFileSync(tempFilePath, JSON.stringify(json, null, 2), 'utf8');

            const inspected = this.inspectImportFiles([tempFilePath]);
            if (!inspected.success || !inspected.candidates || inspected.candidates.length === 0) {
                try {
                    fs.rmSync(uniqueSubdir, { recursive: true, force: true });
                } catch (_) {}
                return {
                    success: false,
                    error: 'No recognizable 5eTools sourcebook entities found in downloaded JSON.'
                };
            }

            for (const candidate of inspected.candidates) {
                candidate.importMetadata = importMetadata;
            }

            const importRes = this.bulkImportSources(
                inspected.candidates,
                { [tempFilePath]: 'overwrite' },
                importMetadata
            );
            try {
                fs.rmSync(uniqueSubdir, { recursive: true, force: true });
            } catch (_) {}

            return {
                success: true,
                url: cleanUrl,
                fileName: parsedPathName,
                importedCount: importRes.importedCount,
                candidates: inspected.candidates,
                results: importRes.results,
                provenance: importMetadata,
                imageBaseUrl: resolvedImageInfo?.imageBaseUrl || '',
                localizationQueued: shouldLocalize,
                queuedImagesCount: shouldLocalize ? refPaths.length : 0
            };
        } catch (err) {
            return { success: false, error: `Error importing from URL: ${err.message}` };
        }
    }
}
