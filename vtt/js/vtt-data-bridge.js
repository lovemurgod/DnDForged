// DnDForged 5etools Data Bridge
import {
    getTokenDropConfig,
    saveTokenDropConfig,
    evaluateMonsterHp,
    resolveDuplicateTokenName,
    resolveDispositionColor,
    DEFAULT_TOKEN_DROP_CONFIG
} from './canvas/tokens/vtt-canvas-token-drop-config.js';
import { openCreatureSelectorModal } from './modals/creature-selector-modal.js';
import { resolveMonsterTokenUrl, escapeHtml, getSafeVttUrl } from './vtt-utils.js';

export function initVttDataBridge(vtt) {
    const listContainer = document.getElementById('library-monster-list');
    const searchInput = document.getElementById('library-search');
    const viewport = document.getElementById('vtt-canvas-viewport');

    let monsters = [];
    let currentSortCol = 'name';
    let currentSortDir = 'asc';
    let currentlyFilteredMonsters = [];
    let renderedCount = 0;
    const CHUNK_SIZE = 100;
    let advancedFilters = {
        crMin: -1,
        crMax: 999,
        source: [],
        type: [],
        size: [],
        environment: [],
        alignment: [],
        resistances: [],
        immunities: [],
        vulnerabilities: [],
        damageTypes: [],
        saveTypes: [],
        senses: [],
        languages: [],
        movementTypes: []
    };
    let filterLogics = {
        resistances: 'OR',
        immunities: 'OR',
        vulnerabilities: 'OR',
        damageTypes: 'OR',
        saveTypes: 'OR',
        senses: 'OR',
        languages: 'OR',
        movementTypes: 'OR'
    };

    // In-memory bounded LRU cache for full creature statblocks
    const MAX_CREATURE_CACHE = 500;
    const creatureCache = new Map();
    function setCreatureCacheEntry(k, val) {
        if (creatureCache.has(k)) creatureCache.delete(k);
        while (creatureCache.size >= MAX_CREATURE_CACHE) {
            const oldest = creatureCache.keys().next().value;
            if (oldest === undefined) break;
            creatureCache.delete(oldest);
        }
        creatureCache.set(k, val);
    }

    async function fetchFullCreature(source, idOrName) {
        if (!source || !idOrName) return null;
        const srcLower = source.toLowerCase();
        const key = `${srcLower}|${idOrName.toLowerCase()}`;
        if (creatureCache.has(key)) return creatureCache.get(key);

        try {
            const res = await fetch(`/api/creature/${encodeURIComponent(source)}/${encodeURIComponent(idOrName)}`);
            if (res.ok) {
                const data = await res.json();
                setCreatureCacheEntry(key, data);
                if (data.id) setCreatureCacheEntry(`${srcLower}|${data.id.toLowerCase()}`, data);
                if (data.name) setCreatureCacheEntry(`${srcLower}|${data.name.toLowerCase()}`, data);
                return data;
            }
        } catch (err) {
            console.warn(`[vtt-data-bridge] /api/creature failed for ${idOrName}, trying partition fallback:`, err);
        }

        // Resilient static partition fallback
        try {
            let partRes = await fetch(`/data/bestiary-normalized/bestiary-${srcLower}.json`);
            if (!partRes.ok) partRes = await fetch(`data/bestiary-normalized/bestiary-${srcLower}.json`);
            if (partRes.ok) {
                const partition = await partRes.json();
                const clean = idOrName.toLowerCase();
                let found = null;
                if (Array.isArray(partition)) {
                    for (const m of partition) {
                        if (m.id) setCreatureCacheEntry(`${srcLower}|${m.id.toLowerCase()}`, m);
                        if (m.name) setCreatureCacheEntry(`${srcLower}|${m.name.toLowerCase()}`, m);
                        if (
                            !found &&
                            (m.id?.toLowerCase() === clean ||
                                m.name?.toLowerCase() === clean ||
                                m.id?.toLowerCase() === `creature_${clean.replace(/ /g, '_')}_${srcLower}`)
                        ) {
                            found = m;
                        }
                    }
                }
                if (found) {
                    setCreatureCacheEntry(key, found);
                    return found;
                }
            }
        } catch (err) {
            console.warn(`[vtt-data-bridge] Failed partition fallback for ${idOrName}:`, err);
        }

        return null;
    }
    window.fetchFullCreature = fetchFullCreature;

    // Map importer cache
    let mapCatalog = null;

    // Load normalized D&D 5e Bestiary Catalog (deferred to idle or first Bestiary tab open)
    let _bestiaryInFlight = null;
    let _bestiaryLoadedCampId = null;
    initSidebarResizer();

    async function loadBestiaryData(explicitCampId = null, force = false) {
        try {
            const campId =
                explicitCampId ||
                window.VTT?.campaignId ||
                window.VTT?.campaignState?.id ||
                new URLSearchParams(window.location.search).get('campaignId') ||
                new URLSearchParams(window.location.search).get('campaign') ||
                '';

            if (!force) {
                if (_bestiaryInFlight && _bestiaryLoadedCampId === campId) {
                    return await _bestiaryInFlight;
                }
                if (Array.isArray(monsters) && monsters.length > 0 && _bestiaryLoadedCampId === campId) {
                    return monsters;
                }
            }

            _bestiaryLoadedCampId = campId;
            listContainer.innerHTML =
                '<div class="text-muted p-3"><i class="fa-solid fa-spinner fa-spin"></i> Loading normalized bestiary catalog...</div>';

            const qs = campId ? `?campaignId=${encodeURIComponent(campId)}` : '';

            const origin =
                typeof window !== 'undefined' && /^https?:/i.test(window.location?.origin || '')
                    ? window.location.origin
                    : '';

            _bestiaryInFlight = (async () => {
                let catalogRes = await fetch(`${origin}/api/bestiary/catalog${qs}`);
                if (!catalogRes.ok) {
                    catalogRes = await fetch(`${origin}/data/bestiary-catalog.json${qs}`);
                }
                if (!catalogRes.ok) throw new Error('Could not load bestiary catalog');
                return await catalogRes.json();
            })();

            monsters = await _bestiaryInFlight;
            _bestiaryInFlight = null;
            window.VTT = window.VTT || {};
            window.VTT.bestiaryCatalog = monsters;
            populateFiltersUI();
            setupFilterListeners();
            applyMonsterFilters();
        } catch (e) {
            _bestiaryInFlight = null;
            console.error('Error fetching normalized bestiary data:', e);
            listContainer.innerHTML =
                '<div class="text-danger p-3"><i class="fa-solid fa-triangle-exclamation"></i> Error accessing bestiary library.</div>';
        }
    }
    window.loadBestiaryData = loadBestiaryData;

    function sortMonsters(list) {
        return list.slice().sort((a, b) => {
            let res = 0;
            if (currentSortCol === 'name') {
                res = (a.name || '').localeCompare(b.name || '');
            } else if (currentSortCol === 'crNumeric') {
                const crA = a.crNumeric !== undefined ? a.crNumeric : parseFloat(a.cr) || 0;
                const crB = b.crNumeric !== undefined ? b.crNumeric : parseFloat(b.cr) || 0;
                res = crA - crB;
                if (res === 0) res = (a.name || '').localeCompare(b.name || '');
            } else if (currentSortCol === 'type') {
                const typeA = a.type || a.subtype || '';
                const typeB = b.type || b.subtype || '';
                res = typeA.localeCompare(typeB);
                if (res === 0) res = (a.name || '').localeCompare(b.name || '');
            } else if (currentSortCol === 'source') {
                const srcA = a.source || '';
                const srcB = b.source || '';
                res = srcA.localeCompare(srcB);
                if (res === 0) res = (a.name || '').localeCompare(b.name || '');
            }
            return currentSortDir === 'asc' ? res : -res;
        });
    }

    function updateSortHeaderIcons() {
        const tableHeader = document.getElementById('bestiary-table-header');
        if (!tableHeader) return;
        tableHeader.querySelectorAll('.bestiary-th-sort').forEach((th) => {
            const col = th.dataset.sort;
            const icon = th.querySelector('.sort-icon');
            if (col === currentSortCol) {
                th.classList.add('sorted');
                if (icon) {
                    if (col === 'name') {
                        icon.className =
                            currentSortDir === 'asc'
                                ? 'fa-solid fa-arrow-down-a-z sort-icon'
                                : 'fa-solid fa-arrow-up-z-a sort-icon';
                    } else if (col === 'crNumeric') {
                        icon.className =
                            currentSortDir === 'asc'
                                ? 'fa-solid fa-arrow-down-1-9 sort-icon'
                                : 'fa-solid fa-arrow-up-9-1 sort-icon';
                    } else {
                        icon.className =
                            currentSortDir === 'asc'
                                ? 'fa-solid fa-arrow-down-short-wide sort-icon'
                                : 'fa-solid fa-arrow-up-wide-short sort-icon';
                    }
                }
            } else {
                th.classList.remove('sorted');
                if (icon) {
                    icon.className = 'fa-solid fa-sort sort-icon';
                }
            }
        });
    }

    let filterListenersBound = false;
    function setupFilterListeners() {
        if (filterListenersBound) return;
        filterListenersBound = true;
        const tableHeader = document.getElementById('bestiary-table-header');
        if (tableHeader) {
            tableHeader.querySelectorAll('.bestiary-th-sort').forEach((th) => {
                th.addEventListener('click', () => {
                    const col = th.dataset.sort;
                    if (currentSortCol === col) {
                        currentSortDir = currentSortDir === 'asc' ? 'desc' : 'asc';
                    } else {
                        currentSortCol = col;
                        currentSortDir = col === 'crNumeric' ? 'desc' : 'asc';
                    }
                    updateSortHeaderIcons();
                    applyMonsterFilters();
                });
            });
        }

        if (listContainer) {
            listContainer.addEventListener('scroll', () => {
                if (renderedCount >= currentlyFilteredMonsters.length) return;
                const { scrollTop, scrollHeight, clientHeight } = listContainer;
                if (scrollTop + clientHeight >= scrollHeight - 350) {
                    appendMonsterBatch();
                }
            });
        }

        // Live search filter & clear button (debounced 150ms for smooth typing)
        let searchDebounceTimer = null;
        const searchClear = document.getElementById('library-search-clear');
        if (searchInput) {
            searchInput.addEventListener('input', () => {
                if (searchClear) searchClear.style.display = searchInput.value ? 'block' : 'none';
                if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
                searchDebounceTimer = setTimeout(() => {
                    applyMonsterFilters();
                }, 150);
            });
        }
        if (searchClear && searchInput) {
            searchClear.addEventListener('click', () => {
                searchInput.value = '';
                searchClear.style.display = 'none';
                applyMonsterFilters();
                searchInput.focus();
            });
        }

        // Modal triggers
        const btnFilter = document.getElementById('btn-bestiary-filter');
        const modalFilter = document.getElementById('modal-bestiary-filter');
        const btnCloseFilter = document.getElementById('btn-close-bestiary-filter');
        const btnApplyFilter = document.getElementById('btn-apply-filters');
        const btnClearFilter = document.getElementById('btn-clear-filters');

        if (btnFilter && modalFilter) {
            btnFilter.addEventListener('click', () => {
                modalFilter.classList.remove('vtt-hidden');
            });
        }
        if (btnCloseFilter && modalFilter) {
            btnCloseFilter.addEventListener('click', () => {
                modalFilter.classList.add('vtt-hidden');
            });
        }
        if (btnApplyFilter && modalFilter) {
            btnApplyFilter.addEventListener('click', () => {
                modalFilter.classList.add('vtt-hidden');
                syncFiltersFromUI();
                applyMonsterFilters();
            });
        }
        if (btnClearFilter) {
            btnClearFilter.addEventListener('click', () => {
                document
                    .querySelectorAll('#modal-bestiary-filter input[type="checkbox"]')
                    .forEach((cb) => (cb.checked = false));
                const minEl = document.getElementById('filter-cr-min');
                const maxEl = document.getElementById('filter-cr-max');
                if (minEl) minEl.value = '';
                if (maxEl) maxEl.value = '';

                // Reset logic toggles to OR
                document.querySelectorAll('#modal-bestiary-filter .filter-logic-toggle').forEach((btn) => {
                    btn.dataset.logic = 'OR';
                    btn.textContent = 'OR';
                    btn.classList.add('btn-secondary');
                    btn.classList.remove('btn-primary');
                });
                Object.keys(filterLogics).forEach((k) => (filterLogics[k] = 'OR'));

                syncFiltersFromUI();
                applyMonsterFilters();
            });
        }

        // Logic toggles
        document.querySelectorAll('.filter-logic-toggle').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const current = btn.dataset.logic || 'OR';
                const next = current === 'OR' ? 'AND' : 'OR';
                btn.dataset.logic = next;
                btn.textContent = next;
                if (next === 'AND') {
                    btn.classList.add('btn-primary');
                    btn.classList.remove('btn-secondary');
                } else {
                    btn.classList.add('btn-secondary');
                    btn.classList.remove('btn-primary');
                }
            });
        });
    }

    function formatOptionLabel(opt, category) {
        if (!opt) return '';
        if (category === 'saveTypes') return String(opt).toUpperCase();
        if (category === 'cr') return String(opt);
        return String(opt).replace(/\b\w/g, (c) => c.toUpperCase());
    }

    function buildCheckboxList(containerId, optionsList, categoryName) {
        const container = document.getElementById(containerId);
        if (!container) return;
        container.innerHTML = '';
        optionsList.forEach((opt) => {
            if (!opt) return;
            const lbl = document.createElement('label');
            lbl.style.display = 'flex';
            lbl.style.gap = '8px';
            lbl.style.alignItems = 'center';
            lbl.style.cursor = 'pointer';
            lbl.style.fontSize = '0.8rem';

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.value = opt;
            cb.dataset.category = categoryName;

            lbl.appendChild(cb);
            lbl.appendChild(document.createTextNode(formatOptionLabel(opt, categoryName)));
            container.appendChild(lbl);
        });
    }

    function populateFiltersUI() {
        const crs = new Set();
        const sources = new Set();
        const types = new Set();
        const sizes = new Set();
        const envs = new Set();
        const aligns = new Set();
        const resists = new Set();
        const immunes = new Set();
        const vulns = new Set();
        const dmg = new Set();
        const saves = new Set();
        const senses = new Set();
        const langs = new Set();
        const moves = new Set();

        monsters.forEach((m) => {
            if (m.cr !== undefined) crs.add(typeof m.cr === 'object' ? String(m.cr.cr) : String(m.cr));
            if (m.source) sources.add(String(m.source));
            if (m.type) {
                const tStr = typeof m.type === 'object' ? m.type.type || '' : String(m.type);
                if (tStr) types.add(tStr);
            }
            if (m.subtype) types.add(String(m.subtype));
            if (m.size) {
                const sStr = Array.isArray(m.size) ? String(m.size[0] || '') : String(m.size);
                if (sStr) sizes.add(sStr);
            }
            if (m.alignment) {
                const aStr = Array.isArray(m.alignment)
                    ? m.alignment
                          .map((a) => (typeof a === 'string' ? a : ''))
                          .join(' ')
                          .trim()
                    : String(m.alignment);
                if (aStr) aligns.add(aStr);
            }
            if (Array.isArray(m.environment)) m.environment.forEach((e) => envs.add(e));
            if (Array.isArray(m.resistances)) m.resistances.forEach((e) => resists.add(e));
            if (Array.isArray(m.immunities)) m.immunities.forEach((e) => immunes.add(e));
            if (Array.isArray(m.vulnerabilities)) m.vulnerabilities.forEach((e) => vulns.add(e));
            if (Array.isArray(m.damageTypes)) m.damageTypes.forEach((e) => dmg.add(e));
            if (Array.isArray(m.saveTypes)) m.saveTypes.forEach((e) => saves.add(e));
            if (Array.isArray(m.senses)) m.senses.forEach((e) => senses.add(e));
            if (Array.isArray(m.languages)) m.languages.forEach((e) => langs.add(e));
            if (Array.isArray(m.movementTypes)) m.movementTypes.forEach((e) => moves.add(e));
        });

        // CR Dropdowns
        const crMinSel = document.getElementById('filter-cr-min');
        const crMaxSel = document.getElementById('filter-cr-max');
        const sortedCrs = Array.from(crs).sort((a, b) => {
            const na = a === '1/8' ? 0.125 : a === '1/4' ? 0.25 : a === '1/2' ? 0.5 : parseFloat(a);
            const nb = b === '1/8' ? 0.125 : b === '1/4' ? 0.25 : b === '1/2' ? 0.5 : parseFloat(b);
            return na - nb;
        });

        let crHtml = '<option value="">Any</option>';
        sortedCrs.forEach((c) => (crHtml += `<option value="${c}">${c}</option>`));
        if (crMinSel) crMinSel.innerHTML = crHtml;
        if (crMaxSel) crMaxSel.innerHTML = crHtml;

        buildCheckboxList('filter-source-container', Array.from(sources).sort(), 'source');
        buildCheckboxList('filter-type-container', Array.from(types).sort(), 'type');
        buildCheckboxList('filter-size-container', Array.from(sizes).sort(), 'size');
        buildCheckboxList('filter-env-container', Array.from(envs).sort(), 'environment');
        buildCheckboxList('filter-alignment-container', Array.from(aligns).sort(), 'alignment');
        buildCheckboxList('filter-resistances-container', Array.from(resists).sort(), 'resistances');
        buildCheckboxList('filter-immunities-container', Array.from(immunes).sort(), 'immunities');
        buildCheckboxList('filter-vulnerabilities-container', Array.from(vulns).sort(), 'vulnerabilities');
        buildCheckboxList('filter-damage-container', Array.from(dmg).sort(), 'damageTypes');
        buildCheckboxList('filter-saves-container', Array.from(saves).sort(), 'saveTypes');
        buildCheckboxList('filter-senses-container', Array.from(senses).sort(), 'senses');
        buildCheckboxList('filter-languages-container', Array.from(langs).sort(), 'languages');
        buildCheckboxList('filter-movement-container', Array.from(moves).sort(), 'movementTypes');
    }

    function syncFiltersFromUI() {
        const crMinStr = document.getElementById('filter-cr-min')?.value;
        const crMaxStr = document.getElementById('filter-cr-max')?.value;
        advancedFilters.crMin = crMinStr
            ? crMinStr === '1/8'
                ? 0.125
                : crMinStr === '1/4'
                  ? 0.25
                  : crMinStr === '1/2'
                    ? 0.5
                    : parseFloat(crMinStr)
            : -1;
        advancedFilters.crMax = crMaxStr
            ? crMaxStr === '1/8'
                ? 0.125
                : crMaxStr === '1/4'
                  ? 0.25
                  : crMaxStr === '1/2'
                    ? 0.5
                    : parseFloat(crMaxStr)
            : 999;

        const catToContainerId = {
            source: 'filter-source-container',
            type: 'filter-type-container',
            size: 'filter-size-container',
            environment: 'filter-env-container',
            alignment: 'filter-alignment-container',
            resistances: 'filter-resistances-container',
            immunities: 'filter-immunities-container',
            vulnerabilities: 'filter-vulnerabilities-container',
            damageTypes: 'filter-damage-container',
            saveTypes: 'filter-saves-container',
            senses: 'filter-senses-container',
            languages: 'filter-languages-container',
            movementTypes: 'filter-movement-container'
        };

        const cats = Object.keys(catToContainerId);
        let activeCount = 0;
        if (advancedFilters.crMin !== -1 || advancedFilters.crMax !== 999) activeCount++;

        cats.forEach((cat) => {
            advancedFilters[cat] = Array.from(document.querySelectorAll(`input[data-category="${cat}"]:checked`)).map(
                (cb) => cb.value
            );
            activeCount += advancedFilters[cat].length;

            // Sync Logic button if present
            const contId = catToContainerId[cat];
            const headerBtn =
                document.querySelector(`.filter-logic-toggle[data-category="${cat}"]`) ||
                document.getElementById(contId)?.parentElement?.querySelector('.filter-logic-toggle');
            if (headerBtn) {
                filterLogics[cat] = headerBtn.dataset.logic || 'OR';
            }
        });

        // Update badge and filter button appearance
        const filterBadge = document.getElementById('bestiary-filter-badge');
        const filterBtn = document.getElementById('btn-bestiary-filter');
        if (filterBadge) {
            if (activeCount > 0) {
                filterBadge.textContent = activeCount;
                filterBadge.style.display = 'inline-flex';
                if (filterBtn) {
                    filterBtn.classList.add('btn-primary');
                    filterBtn.classList.remove('btn-secondary');
                }
            } else {
                filterBadge.style.display = 'none';
                if (filterBtn) {
                    filterBtn.classList.remove('btn-primary');
                    filterBtn.classList.add('btn-secondary');
                }
            }
        }
    }

    function checkLogic(monsterArr, filterArr, logic) {
        if (!filterArr || filterArr.length === 0) return true;
        if (!monsterArr || monsterArr.length === 0) return false;
        const normMonster = monsterArr.map((x) => String(x).toLowerCase().trim());
        if (logic === 'AND') {
            return filterArr.every((f) => normMonster.includes(String(f).toLowerCase().trim()));
        } else {
            return filterArr.some((f) => normMonster.includes(String(f).toLowerCase().trim()));
        }
    }

    function applyMonsterFilters() {
        const query = searchInput ? searchInput.value.toLowerCase().trim() : '';
        const filtered = monsters.filter((m) => {
            const mTypeStr = typeof m.type === 'object' ? String(m.type?.type || '') : String(m.type || '');
            const mSubtypeStr = String(m.subtype || '');
            const mSizeStr = Array.isArray(m.size) ? String(m.size[0] || '') : String(m.size || '');
            const mAlignStr = Array.isArray(m.alignment)
                ? m.alignment
                      .map((a) => (typeof a === 'string' ? a : ''))
                      .join(' ')
                      .trim()
                : String(m.alignment || '');

            // Search Query
            if (query) {
                const nameMatch = m.name && String(m.name).toLowerCase().includes(query);
                const typeMatch = mTypeStr.toLowerCase().includes(query) || mSubtypeStr.toLowerCase().includes(query);
                const srcMatch = String(m.source || '')
                    .toLowerCase()
                    .includes(query);
                if (!nameMatch && !typeMatch && !srcMatch) return false;
            }

            // CR Min/Max
            const mCr = m.crNumeric !== undefined ? m.crNumeric : parseFloat(m.cr) || 0;
            if (advancedFilters.crMin !== -1 && mCr < advancedFilters.crMin) return false;
            if (advancedFilters.crMax !== 999 && mCr > advancedFilters.crMax) return false;

            // Simple OR matches for General metadata
            if (advancedFilters.source.length > 0 && !advancedFilters.source.includes(m.source)) return false;
            if (advancedFilters.size.length > 0 && !advancedFilters.size.includes(mSizeStr)) return false;
            if (advancedFilters.alignment.length > 0 && !advancedFilters.alignment.includes(mAlignStr)) return false;

            // Type/Subtype
            if (advancedFilters.type.length > 0) {
                const typeArr = [mTypeStr, mSubtypeStr].filter(Boolean);
                if (!advancedFilters.type.some((t) => typeArr.includes(t))) return false;
            }

            // Environment (Array)
            if (advancedFilters.environment.length > 0 && !checkLogic(m.environment, advancedFilters.environment, 'OR'))
                return false;

            // Arrays with Logic toggles
            if (!checkLogic(m.resistances, advancedFilters.resistances, filterLogics.resistances)) return false;
            if (!checkLogic(m.immunities, advancedFilters.immunities, filterLogics.immunities)) return false;
            if (!checkLogic(m.vulnerabilities, advancedFilters.vulnerabilities, filterLogics.vulnerabilities))
                return false;
            if (!checkLogic(m.damageTypes, advancedFilters.damageTypes, filterLogics.damageTypes)) return false;
            if (!checkLogic(m.saveTypes, advancedFilters.saveTypes, filterLogics.saveTypes)) return false;
            if (!checkLogic(m.senses, advancedFilters.senses, filterLogics.senses)) return false;
            if (!checkLogic(m.languages, advancedFilters.languages, filterLogics.languages)) return false;
            if (!checkLogic(m.movementTypes, advancedFilters.movementTypes, filterLogics.movementTypes)) return false;

            return true;
        });

        currentlyFilteredMonsters = sortMonsters(filtered);
        renderedCount = 0;
        listContainer.innerHTML = '';

        if (currentlyFilteredMonsters.length === 0) {
            listContainer.innerHTML = '<div class="text-muted p-3" style="text-align:center;">No monsters found.</div>';
            return;
        }

        appendMonsterBatch();
    }

    function appendMonsterBatch() {
        const nextBatch = currentlyFilteredMonsters.slice(renderedCount, renderedCount + CHUNK_SIZE);
        if (nextBatch.length === 0) return;

        // Remove old sentinel if present
        const oldSentinel = document.getElementById('bestiary-sentinel');
        if (oldSentinel) oldSentinel.remove();

        const fragment = document.createDocumentFragment();

        nextBatch.forEach((monster) => {
            const item = document.createElement('div');
            item.className = 'bestiary-table-row';
            item.draggable = true;

            // Format challenge rating (CR)
            let crStr = monster.cr ? (typeof monster.cr === 'object' ? monster.cr.cr : monster.cr) : '0';

            // Spellcaster indicator
            const spellBadge = monster.hasSpellcasting
                ? `<span title="${monster.casterLevel ? monster.casterLevel + 'th-level ' : ''}${monster.spellAbility ? monster.spellAbility.toUpperCase() + ' ' : ''}Spellcaster" style="color:var(--color-gold-base); margin-left:3px; font-size:0.75rem;"><i class="fa-solid fa-wand-magic-sparkles"></i></span>`
                : '';

            const editionClass = monster.edition === '2024' ? 'edition-2024' : '';
            const typeLabel = monster.type || monster.subtype || '—';

            // Calculate VTT attributes
            const hp = monster.hp || calculateMonsterHp(monster);
            const size = translateSizeCategory(monster.sizeCategory || monster.size);
            const imageUrl = monster.tokenImg || getMonsterImageUrl(monster);
            const safeThumbUrl = escapeHtml(getSafeVttUrl(imageUrl));
            const safeMonsterName = escapeHtml(monster.name);

            item.innerHTML = `
                <div class="bestiary-col-name" title="${safeMonsterName}">
                    <img src="${safeThumbUrl}" data-raw-src="${escapeHtml(imageUrl)}" alt="" loading="lazy" data-fallback-arcane="${safeMonsterName}" style="width: 24px; height: 24px; border-radius: 50%; border: 1px solid var(--color-gold-base); object-fit: cover; flex-shrink: 0;">
                    <span class="bestiary-col-name-text">${safeMonsterName}</span>
                    ${spellBadge}
                </div>
                <div class="bestiary-col-cr" title="CR ${escapeHtml(crStr)}">${escapeHtml(crStr)}</div>
                <div class="bestiary-col-type" title="${escapeHtml(typeLabel)}">${escapeHtml(typeLabel)}</div>
                <div class="bestiary-col-source" title="${escapeHtml(monster.source)} (${escapeHtml(monster.edition || '2014')})">
                    <span class="bestiary-source-pill ${editionClass}">${escapeHtml(monster.source)}</span>
                </div>
            `;

            // Mobile 1-tap spawn button
            const spawnBtn = document.createElement('button');
            spawnBtn.className = 'btn-mobile-spawn-token';
            spawnBtn.title = 'Spawn on Map';
            spawnBtn.innerHTML = '<i class="fa-solid fa-plus pointer-events-none"></i>';
            spawnBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (window.VTT?.mobileAdapter?.startTapToPlaceMode && window.VTT?.mobileAdapter?.isMobileViewport?.()) {
                    window.VTT.mobileAdapter.startTapToPlaceMode({
                        type: 'monster',
                        title: monster.name,
                        monster: monster
                    });
                } else {
                    spawnMonsterAtCenter(monster);
                }
            });
            item.appendChild(spawnBtn);

            // Drag start handler - packages token payload
            item.addEventListener('dragstart', (e) => {
                const payload = JSON.stringify({
                    type: 'bestiary',
                    id: monster.id,
                    name: monster.name,
                    source: monster.source,
                    edition: monster.edition,
                    hp: hp,
                    maxHp: hp,
                    size: size,
                    img: imageUrl,
                    monsterData: monster // Has catalog summary; hydrated with full data on drop
                });
                e.dataTransfer.setData('application/json', payload);
                e.dataTransfer.setData('text/plain', payload);
                e.dataTransfer.effectAllowed = 'copy';
            });

            // Clicking opens creature sheet (fetches full statblock if needed)
            item.addEventListener('click', async (e) => {
                if (e.target.closest('.btn-mobile-spawn-token')) return;
                let fullMonster = await fetchFullCreature(monster.source, monster.id);
                if (!fullMonster) fullMonster = monster;
                if (window.VTT?.sheetDock?.openSheet) {
                    window.VTT.sheetDock.openSheet({
                        type: 'creature',
                        monsterData: fullMonster,
                        tokenId: null,
                        name: fullMonster.name,
                        avatar: fullMonster.tokenUrl || fullMonster.img,
                        isGeneric: true
                    });
                } else if (window.VTT?.creatureSheet) {
                    window.VTT.creatureSheet.openSheet(fullMonster, null);
                }
            });

            fragment.appendChild(item);
        });

        listContainer.appendChild(fragment);
        renderedCount += nextBatch.length;

        // Add sentinel / progress footer
        if (renderedCount < currentlyFilteredMonsters.length) {
            const sentinel = document.createElement('div');
            sentinel.id = 'bestiary-sentinel';
            sentinel.className = 'bestiary-scroll-sentinel';
            sentinel.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> <span>Loaded ${renderedCount} of ${currentlyFilteredMonsters.length} (scroll for more)</span>`;
            listContainer.appendChild(sentinel);
        } else if (currentlyFilteredMonsters.length > CHUNK_SIZE) {
            const endNote = document.createElement('div');
            endNote.className = 'bestiary-scroll-sentinel';
            endNote.style.opacity = '0.5';
            endNote.innerHTML = `<i class="fa-solid fa-check"></i> <span>All ${currentlyFilteredMonsters.length} creatures loaded</span>`;
            listContainer.appendChild(endNote);
        }
    }

    function initSidebarResizer() {
        const resizer = document.getElementById('vtt-sidebar-resizer');
        const workspace = document.getElementById('vtt-workspace');
        if (!resizer || !workspace) return;

        const getMaxSidebarWidth = () =>
            Math.max(300, Math.min(700, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 360));

        // Restore saved width from localStorage
        const savedWidth = localStorage.getItem('forgedvtt_sidebar_width');
        if (savedWidth) {
            const widthNum = Math.max(300, Math.min(getMaxSidebarWidth(), parseInt(savedWidth)));
            document.documentElement.style.setProperty('--sidebar-width', `${widthNum}px`);
        }

        let isResizing = false;
        let startX = 0;
        let startWidth = 380;

        resizer.addEventListener('mousedown', (e) => {
            isResizing = true;
            startX = e.clientX;
            resizer.classList.add('is-resizing');
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';

            const currentComputed =
                parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-width')) || 380;
            startWidth = currentComputed;

            const onMouseMove = (moveEv) => {
                if (!isResizing) return;
                const dx = startX - moveEv.clientX; // dragging left increases width
                const newWidth = Math.max(300, Math.min(getMaxSidebarWidth(), startWidth + dx));
                document.documentElement.style.setProperty('--sidebar-width', `${newWidth}px`);
            };

            const onMouseUp = () => {
                if (!isResizing) return;
                isResizing = false;
                resizer.classList.remove('is-resizing');
                document.body.style.cursor = '';
                document.body.style.userSelect = '';
                window.removeEventListener('mousemove', onMouseMove);
                window.removeEventListener('mouseup', onMouseUp);

                const finalWidth =
                    parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sidebar-width')) || 380;
                localStorage.setItem('forgedvtt_sidebar_width', String(finalWidth));
                if (vtt?.canvasEngine && typeof vtt.canvasEngine.handleResize === 'function') {
                    vtt.canvasEngine.handleResize();
                }
            };

            window.addEventListener('mousemove', onMouseMove);
            window.addEventListener('mouseup', onMouseUp);
        });
    }

    // Translate 5etools sizes (S, M, L, H, G) to grid square sizes
    function translateSizeCategory(sizeLetter) {
        if (!sizeLetter) return 1;
        const raw = Array.isArray(sizeLetter) ? sizeLetter[0] : sizeLetter;
        const letter = String(raw).trim().charAt(0).toUpperCase();
        switch (letter) {
            case 'T':
                return 1; // Tiny
            case 'S':
                return 1; // Small
            case 'M':
                return 1; // Medium
            case 'L':
                return 2; // Large
            case 'H':
                return 3; // Huge
            case 'G':
                return 4; // Gargantuan
            default:
                return 1;
        }
    }

    function getCreatureDexScore(creature) {
        if (!creature) return 10;
        const dex = creature.dex !== undefined ? creature.dex : creature.monsterData?.dex;
        if (typeof dex === 'number') return dex;
        return 10;
    }

    function getCreatureDexModifier(creature) {
        const dex = getCreatureDexScore(creature);
        return Math.floor((dex - 10) / 2);
    }

    function maybeAutoRollInitiative(token, creatureData, dropConfig) {
        if (!dropConfig?.autoRollInitiative) return;
        const isCombatActive = Boolean(
            window.VTT?.chatEngine?.isCombatActive
                ? window.VTT.chatEngine.isCombatActive()
                : window.VTT?.campaignState?.initiative?.combatants?.length > 0 ||
                      (Array.isArray(window.VTT?.campaignState?.initiative) &&
                          window.VTT.campaignState.initiative.length > 0)
        );
        if (
            dropConfig.initiativeTrigger === 'always' ||
            (dropConfig.initiativeTrigger === 'combat_active' && isCombatActive)
        ) {
            const dexScore = getCreatureDexScore(creatureData || token.monsterData);
            const dexMod = Math.floor((dexScore - 10) / 2);
            const d20 = Math.floor(Math.random() * 20) + 1;
            const isTiebreaker = vtt?.campaignState?.settings?.initDexTiebreaker !== false;
            const tiebreaker = isTiebreaker ? Math.round(dexScore) / 100 : 0;
            const initScore = d20 + dexMod + tiebreaker;
            if (window.VTT?.chatEngine?.addToInitiative) {
                window.VTT.chatEngine.addToInitiative(token.name, initScore, token.id, token.img);
            }
        }
    }

    // Resolve HP from formula or static averages
    function calculateMonsterHp(monster) {
        if (monster.hp && monster.hp.average) return monster.hp.average;
        if (monster.hp && monster.hp.formula) {
            // Quick evaluate or default fallback
            return parseInt(monster.hp.formula.split('d')[0]) * 5 || 20;
        }
        return 20;
    }

    // Parse vision distance from creature senses.
    // Supports:
    // - Normalized bestiary: { passivePerception: 15, sensesString: 'darkvision 60 ft., blindsight 30 ft.' }
    // - Array of strings: ['darkvision 120 ft.', 'passive Perception 15']
    // - Comma-separated string: 'darkvision 60 ft., passive Perception 12'
    // - Object with sense keys: { darkvision: 60, blindsight: 30, truesight: 120, tremorsense: 60, devilSight: 120 }
    // Returns maximum special vision distance (e.g. 60, 120), or 5 ft baseline for normal vision creatures.
    function parseMonsterVision(monster) {
        if (!monster) return 5;
        let maxVision = 0;
        const sensesData = monster.senses || monster.sense;

        if (sensesData) {
            // Check direct numeric/string sense properties if object
            if (typeof sensesData === 'object' && !Array.isArray(sensesData)) {
                ['darkvision', 'blindsight', 'truesight', 'tremorsense', 'devilSight', 'devilsSight'].forEach((k) => {
                    if (sensesData[k] !== undefined && sensesData[k] !== null) {
                        const val = parseInt(sensesData[k], 10);
                        if (!isNaN(val) && val > maxVision) maxVision = val;
                    }
                });
            }

            // Gather all textual senses into an array of strings
            const textChunks = [];
            if (typeof sensesData === 'string') {
                textChunks.push(sensesData);
            } else if (Array.isArray(sensesData)) {
                sensesData.forEach((item) => {
                    if (typeof item === 'string') textChunks.push(item);
                    else if (typeof item === 'object' && item !== null) {
                        if (item.sensesString) textChunks.push(item.sensesString);
                        Object.values(item).forEach((v) => {
                            if (typeof v === 'string') textChunks.push(v);
                        });
                    }
                });
            } else if (typeof sensesData === 'object' && sensesData !== null) {
                if (sensesData.sensesString) textChunks.push(sensesData.sensesString);
                Object.values(sensesData).forEach((v) => {
                    if (typeof v === 'string') textChunks.push(v);
                });
            }

            // Parse any special vision ranges from text
            const senseRegex =
                /(?:darkvision|blindsight|truesight|tremorsense|devil(?:'s)?\s*sight)\s*(?:up\s+to\s+|to\s+a\s+range\s+of\s+|of\s+)?(\d+)/gi;
            textChunks.forEach((text) => {
                let match;
                while ((match = senseRegex.exec(text)) !== null) {
                    if (match[1]) {
                        const dist = parseInt(match[1], 10);
                        if (!isNaN(dist) && dist > maxVision) maxVision = dist;
                    }
                }
            });
        }

        // Check traits if monster object has trait array
        const traitsList = Array.isArray(monster.trait)
            ? monster.trait
            : Array.isArray(monster.traits)
              ? monster.traits
              : null;
        if (maxVision === 0 && traitsList) {
            const senseRegex =
                /(?:darkvision|blindsight|truesight|tremorsense|devil(?:'s)?\s*sight)\s*(?:up\s+to\s+|to\s+a\s+range\s+of\s+|of\s+)?(\d+)/gi;
            traitsList.forEach((t) => {
                const desc =
                    (t.name || '') +
                    ' ' +
                    (t.entries ? (Array.isArray(t.entries) ? t.entries.join(' ') : String(t.entries)) : t.text || '');
                let match;
                while ((match = senseRegex.exec(desc)) !== null) {
                    if (match[1]) {
                        const dist = parseInt(match[1], 10);
                        if (!isNaN(dist) && dist > maxVision) maxVision = dist;
                    }
                }
            });
        }

        return maxVision > 0 ? maxVision : 5;
    }
    window.parseMonsterVision = parseMonsterVision;

    // Parse image location matching local folder structure with offline generator fallback
    function getMonsterImageUrl(monster) {
        if (!monster)
            return window.VTT?.generateArcaneToken
                ? window.VTT.generateArcaneToken('Creature', 'monster')
                : 'favicon.svg';
        if (monster.tokenImg) return monster.tokenImg;
        if (monster.tokenUrl) return monster.tokenUrl;
        if (monster.imgUrl) return monster.imgUrl;
        if (typeof Renderer !== 'undefined' && Renderer.monster && Renderer.monster.getTokenUrl) {
            try {
                const rUrl = Renderer.monster.getTokenUrl(monster);
                if (rUrl) return rUrl;
            } catch (e) {}
        }
        if (monster.hasToken || monster.source || monster.name) {
            const resolved = resolveMonsterTokenUrl(monster);
            if (resolved) return resolved;
        }
        // Fallback to offline arcane token
        return window.VTT?.generateArcaneToken
            ? window.VTT.generateArcaneToken(monster.name, 'monster')
            : 'favicon.svg';
    }

    // Direct drag-and-drop landing handler on viewport canvas
    const handleDragOver = (e) => {
        e.preventDefault();
        if (e.dataTransfer) {
            e.dataTransfer.dropEffect = 'copy';
        }
    };

    const spawnDroppedAssetFile = (fileUrl, fileName, mouse, grid, canvasEngine) => {
        const isVid = fileUrl.toLowerCase().endsWith('.mp4') || fileUrl.toLowerCase().endsWith('.webm');
        const maxDim = grid.size * grid.scale;
        const spawnAssetToken = (pixelWidth, pixelHeight) => {
            const token = {
                id: `asset_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                name: fileName ? fileName.replace(/\.[^/.]+$/, '') : 'Asset',
                x: mouse.x - pixelWidth / 2,
                y: mouse.y - pixelHeight / 2,
                hp: 0,
                maxHp: 0,
                size: 1,
                img: fileUrl,
                isGif: typeof fileUrl === 'string' && fileUrl.split('?')[0].toLowerCase().endsWith('.gif'),
                isVideo: isVid,
                isAsset: true,
                pixelWidth: pixelWidth,
                pixelHeight: pixelHeight,
                isPlayer: false,
                layer: (() => {
                    const l = canvasEngine.getActiveLayer();
                    return l === 'map' || l === 'gm' ? l : 'token';
                })(),
                monsterData: null
            };
            const snap = snapToCoords(token.x, token.y, grid);
            token.x = snap.x;
            token.y = snap.y;
            canvasEngine.addToken(token);
        };

        if (isVid) {
            spawnAssetToken(maxDim, maxDim * (9 / 16));
        } else {
            const img = new Image();
            img.onload = () => {
                const nw = img.naturalWidth || maxDim;
                const nh = img.naturalHeight || maxDim;
                const scale = maxDim / Math.max(nw, nh);
                spawnAssetToken(nw * scale, nh * scale);
            };
            img.onerror = () => spawnAssetToken(maxDim, maxDim);
            img.src = fileUrl;
        }
    };

    const handleCanvasDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();

        try {
            const canvasEngine = vtt?.canvasEngine || window.VTT?.canvasEngine;
            if (!canvasEngine) return;
            const grid = canvasEngine.getGrid();
            const mouse = canvasEngine.getCanvasMouseCoords(e);

            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                for (const file of Array.from(e.dataTransfer.files)) {
                    const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|webp|svg|gif)$/i.test(file.name);
                    const isVid = file.type.startsWith('video/') || /\.(mp4|webm|ogg)$/i.test(file.name);
                    if (!isImg && !isVid) continue;

                    const formData = new FormData();
                    formData.append('file', file);
                    const authHeaders =
                        typeof window !== 'undefined' && typeof window.vttAuthHeaders === 'function'
                            ? window.vttAuthHeaders()
                            : window.VTT?.gmSessionToken
                              ? { 'x-gm-token': window.VTT.gmSessionToken }
                              : {};

                    fetch('/api/assets/upload', {
                        method: 'POST',
                        headers: authHeaders,
                        body: formData
                    })
                        .then((res) => (res.ok ? res.json() : null))
                        .then((result) => {
                            const finalUrl = (result && result.url) || null;
                            if (finalUrl) {
                                spawnDroppedAssetFile(finalUrl, file.name, mouse, grid, canvasEngine);
                            } else {
                                const reader = new FileReader();
                                reader.onload = (loadEv) => {
                                    spawnDroppedAssetFile(loadEv.target.result, file.name, mouse, grid, canvasEngine);
                                };
                                reader.readAsDataURL(file);
                            }
                        })
                        .catch(() => {
                            const reader = new FileReader();
                            reader.onload = (loadEv) => {
                                spawnDroppedAssetFile(loadEv.target.result, file.name, mouse, grid, canvasEngine);
                            };
                            reader.readAsDataURL(file);
                        });
                }
                return;
            }

            const rawData =
                e.dataTransfer.getData('application/json') ||
                e.dataTransfer.getData('text/plain') ||
                e.dataTransfer.getData('text');
            if (!rawData) return;
            let data;
            try {
                data = JSON.parse(rawData);
            } catch (err) {
                return;
            }

            if (data.type === 'bestiary') {
                const canvasEngine = window.VTT.canvasEngine;
                const grid = canvasEngine.getGrid();

                // Use the exposed coordinates resolver tool to get true canvas coordinate of drag
                const mouse = canvasEngine.getCanvasMouseCoords(e);

                const sizePx = data.size * grid.size * grid.scale;

                // Load Bestiary drop configuration
                const dropConfig = getTokenDropConfig('bestiary', vtt);

                // Resolve creature HP based on mode (average, max, roll)
                const hpEval = evaluateMonsterHp(data.monsterData || data, dropConfig.hpMode);
                const tokenHp = hpEval.hp;
                const tokenMaxHp = hpEval.maxHp;

                // Resolve creature vision: import senses or fallback to 5 ft baseline
                const resolvedSight = dropConfig.importSenses !== false ? parseMonsterVision(data.monsterData) : 5;

                // Resolve token name with auto-numbering if enabled
                const resolvedName = dropConfig.autoNumberDuplicates
                    ? resolveDuplicateTokenName(data.name, canvasEngine.getTokens ? canvasEngine.getTokens() : {})
                    : data.name;

                // Resolve disposition ring color
                const ringColor = resolveDispositionColor(dropConfig.dispositionRing, dropConfig.customRingColor);
                const monsterBorder = data.tokenBorder || data.monsterData?.tokenBorder || null;

                const token = {
                    id: `token_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                    name: resolvedName,
                    x: mouse.x - sizePx / 2, // Center dropped entity
                    y: mouse.y - sizePx / 2,
                    hp: tokenHp,
                    maxHp: tokenMaxHp,
                    size: data.size,
                    sightRange: resolvedSight,
                    img: data.img,
                    isPlayer: false,
                    layer: canvasEngine.getActiveLayer(),
                    hidden: !!dropConfig.defaultHidden,
                    ringColor: monsterBorder?.color || ringColor || null,
                    isBorderless: !(monsterBorder || ringColor),
                    border:
                        monsterBorder ||
                        (ringColor
                            ? {
                                  shape: dropConfig.borderShape || 'circle',
                                  style: dropConfig.borderStyle || 'solid',
                                  color: ringColor,
                                  width: dropConfig.borderWidth || 3
                              }
                            : null),
                    monsterData: data.monsterData || null // Full stat block
                };

                // Apply grid snapping alignment
                const snap = snapToCoords(token.x, token.y, grid);
                token.x = snap.x;
                token.y = snap.y;

                canvasEngine.addToken(token);

                // Announce HP roll in chat if enabled
                if (hpEval.rollDetails && dropConfig.showHpRollInChat && window.VTT?.socket) {
                    const formula = hpEval.rollDetails.formula || '';
                    const rollsStr = hpEval.rollDetails.rolls ? `[${hpEval.rollDetails.rolls.join(', ')}]` : '';
                    window.VTT.socket.emit('chat:msg', {
                        text: `🎲 **Rolled HP for ${token.name}**: \`${formula}\` ${rollsStr} = **${token.hp} HP**`,
                        whisperTo: 'GM'
                    });
                }

                // Auto-Roll Initiative if enabled
                maybeAutoRollInitiative(token, data.monsterData, dropConfig);

                // Asynchronously hydrate token.monsterData with full normalized creature if needed
                if (data.source && (data.id || data.name)) {
                    fetchFullCreature(data.source, data.id || data.name).then((fullMonster) => {
                        if (fullMonster) {
                            token.monsterData = fullMonster;
                            if (dropConfig.importSenses !== false) {
                                const fullSight = parseMonsterVision(fullMonster);
                                if (fullSight > token.sightRange) {
                                    token.sightRange = fullSight;
                                }
                            }
                            if (window.VTT?.socket) {
                                const curMapId =
                                    canvasEngine.getCurrentMapId?.() || canvasEngine.currentMap?.id || null;
                                window.VTT.socket.emit('token:update', { mapId: curMapId, token });
                            }
                            if (canvasEngine.renderAll) canvasEngine.renderAll();
                        }
                    });
                }

                // Log spawn message
                // window.VTT.socket.emit('chat:msg', {
                //     text: `GM spawned token: **${data.name}** (HP: ${data.hp}/${data.maxHp}, Size: ${data.size}x${data.size})`
                // });
            } else if (data.type === 'player') {
                const canvasEngine = window.VTT.canvasEngine;
                const grid = canvasEngine.getGrid();

                const mouse = canvasEngine.getCanvasMouseCoords(e);
                const sizePx = data.size * grid.size * grid.scale;

                let charRef = null;
                const charLookupId = data.characterId || data.sourceCharacterId;
                if (charLookupId && window.VTT?.campaignState?.characters) {
                    charRef = window.VTT.campaignState.characters[charLookupId];
                }

                let tokenImg = data.img;
                if (!tokenImg && charRef) {
                    if (charRef.tokenImages && charRef.tokenImages.length > 0 && charRef.activeTokenIndex !== -1) {
                        const idx = charRef.activeTokenIndex || 0;
                        if (idx >= 0 && idx < charRef.tokenImages.length && charRef.tokenImages[idx]?.url) {
                            tokenImg = charRef.tokenImages[idx].url;
                        } else {
                            tokenImg = charRef.tokenImages[0]?.url || 'favicon.svg';
                        }
                    } else if (charRef.monsterData) {
                        tokenImg = getMonsterImageUrl(charRef.monsterData);
                        if (tokenImg && tokenImg !== 'favicon.svg') {
                            charRef.tokenImages = [{ url: tokenImg, name: 'Default Token', isDefault: true }];
                            charRef.activeTokenIndex = 0;
                            if (vtt.socket) vtt.socket.emit('character:update', { character: charRef });
                        }
                    } else {
                        tokenImg = 'favicon.svg';
                    }
                }

                const isCompanion = !!(charRef?.isCompanion || data.isCompanion);
                const isCustomNpc = !!(charRef?.isCustomNpc || data.isCustomNpc);
                const isGeneric = !!(data.isGeneric || (charRef && charRef.isGeneric === true));
                const isPlayer = !isCompanion && !isCustomNpc && data.isPlayer !== false;

                const finalSize = charRef && charRef.tokenSize !== undefined ? charRef.tokenSize : data.size;

                // Determine drop configuration for Companions or Custom NPCs
                const sectionKey = isCompanion ? 'companion' : isCustomNpc ? 'customNpc' : null;
                const dropConfig = sectionKey ? getTokenDropConfig(sectionKey, vtt) : null;

                // Determine sight range with self-healing migration:
                // 1. If creature has monsterData, parse true senses (darkvision or 5 ft fallback)
                // 2. If charRef.tokenSight was set, respect custom overrides unless corrupted by legacy passive perception bug
                // 3. For player characters, extract from charRef.senses or fallback to 60 ft standard player sight
                let resolvedSight = 5;
                if (dropConfig && dropConfig.importSenses === false) {
                    resolvedSight = 5;
                } else if (charRef?.monsterData) {
                    const parsedMonsterSight = parseMonsterVision(charRef.monsterData);
                    if (charRef.tokenSight !== undefined && charRef.tokenSight !== null && charRef.tokenSight > 0) {
                        const rawPp = charRef.monsterData.passive || charRef.monsterData.senses?.passivePerception;
                        if (
                            rawPp &&
                            parseInt(charRef.tokenSight, 10) === parseInt(rawPp, 10) &&
                            parsedMonsterSight !== parseInt(rawPp, 10)
                        ) {
                            resolvedSight = parsedMonsterSight;
                            charRef.tokenSight = parsedMonsterSight;
                        } else {
                            resolvedSight = parseInt(charRef.tokenSight, 10);
                        }
                    } else {
                        resolvedSight = parsedMonsterSight;
                        charRef.tokenSight = parsedMonsterSight;
                    }
                } else if (
                    charRef &&
                    charRef.tokenSight !== undefined &&
                    charRef.tokenSight !== null &&
                    charRef.tokenSight > 0
                ) {
                    resolvedSight = parseInt(charRef.tokenSight, 10);
                } else if (data.sightRange !== undefined && data.sightRange !== null && data.sightRange > 0) {
                    resolvedSight = parseInt(data.sightRange, 10);
                } else if (charRef?.senses && typeof charRef.senses === 'object') {
                    const maxS = Math.max(
                        parseInt(charRef.senses.darkvision, 10) || 0,
                        parseInt(charRef.senses.devilSight, 10) || 0,
                        parseInt(charRef.senses.blindsight, 10) || 0,
                        parseInt(charRef.senses.truesight, 10) || 0
                    );
                    resolvedSight = maxS > 0 ? maxS : isPlayer ? 60 : 5;
                } else if (data.monsterData) {
                    resolvedSight = parseMonsterVision(data.monsterData);
                } else if (isPlayer) {
                    resolvedSight = 60;
                }

                let tokenHp = data.hp;
                let tokenMaxHp = data.maxHp;
                let tokenName = data.name;
                let isHidden = false;
                let ringColor = null;

                if (dropConfig) {
                    // Evaluate HP if non-average mode or if generic NPC
                    if (dropConfig.hpMode !== 'average' || isGeneric) {
                        const creatureForHp = charRef?.monsterData || data.monsterData || charRef || data;
                        const hpEval = evaluateMonsterHp(creatureForHp, dropConfig.hpMode);
                        tokenHp = hpEval.hp;
                        tokenMaxHp = hpEval.maxHp;

                        if (hpEval.rollDetails && dropConfig.showHpRollInChat && window.VTT?.socket) {
                            const formula = hpEval.rollDetails.formula || '';
                            const rollsStr = hpEval.rollDetails.rolls ? `[${hpEval.rollDetails.rolls.join(', ')}]` : '';
                            window.VTT.socket.emit('chat:msg', {
                                text: `🎲 **Rolled HP for ${tokenName}**: \`${formula}\` ${rollsStr} = **${tokenHp} HP**`,
                                whisperTo: 'GM'
                            });
                        }
                    }

                    // Auto-number duplicates
                    if (dropConfig.autoNumberDuplicates) {
                        tokenName = resolveDuplicateTokenName(
                            tokenName,
                            canvasEngine.getTokens ? canvasEngine.getTokens() : {}
                        );
                    }

                    // Hidden state
                    isHidden = !!dropConfig.defaultHidden;

                    // Ring color
                    ringColor = resolveDispositionColor(dropConfig.dispositionRing, dropConfig.customRingColor);
                }

                const token = {
                    id: `token_${isPlayer ? 'pc' : isCompanion ? 'comp' : 'npc'}_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                    name: tokenName,
                    x: mouse.x - sizePx / 2,
                    y: mouse.y - sizePx / 2,
                    hp: tokenHp,
                    maxHp: tokenMaxHp,
                    tempHp: data.tempHp || 0,
                    size: finalSize,
                    customWidth: charRef?.tokenCustomWidth || data.customWidth,
                    customHeight: charRef?.tokenCustomHeight || data.customHeight,
                    sightRange: resolvedSight,
                    img: tokenImg,
                    isPlayer: isPlayer,
                    isCompanion: isCompanion,
                    isCustomNpc: isCustomNpc,
                    isGeneric: isGeneric,
                    characterId: isGeneric ? null : data.characterId,
                    sourceCharacterId: isGeneric ? data.sourceCharacterId || data.characterId : null,
                    ownerUsername:
                        window.VTT?.role !== 'GM' && window.VTT?.username
                            ? window.VTT.username
                            : charRef?.ownerUsername || null,
                    playerOwner:
                        window.VTT?.role !== 'GM' && window.VTT?.username
                            ? window.VTT.username
                            : charRef?.owner || null,
                    monsterData: isGeneric
                        ? Object.assign(
                              charRef?.monsterData
                                  ? JSON.parse(JSON.stringify(charRef.monsterData))
                                  : data.monsterData
                                    ? JSON.parse(JSON.stringify(data.monsterData))
                                    : {},
                              { isCustomNpc: isCustomNpc, isGeneric: true }
                          )
                        : charRef?.monsterData || data.monsterData || null,
                    layer: canvasEngine.getActiveLayer(),
                    hidden: isHidden,
                    ringColor: charRef?.tokenBorder?.color || ringColor || null,
                    isBorderless: !(charRef?.tokenBorder || ringColor),
                    border:
                        charRef?.tokenBorder ||
                        (ringColor
                            ? {
                                  shape: dropConfig.borderShape || 'circle',
                                  style: dropConfig.borderStyle || 'solid',
                                  color: ringColor,
                                  width: dropConfig.borderWidth || 3
                              }
                            : null),

                    // Auras, Light and FX - fallback to charRef properties
                    auras: data.auras || (charRef && charRef.tokenAuras) || [],
                    lightEnabled:
                        data.lightEnabled !== undefined
                            ? data.lightEnabled
                            : charRef
                              ? charRef.tokenLightEnabled
                              : false,
                    lightBright:
                        data.lightBright !== undefined ? data.lightBright : charRef ? charRef.tokenLightBright : 0,
                    lightDim: data.lightDim !== undefined ? data.lightDim : charRef ? charRef.tokenLightDim : 0,
                    lightColor: data.lightColor || (charRef ? charRef.tokenLightColor : '#ffaa00'),
                    lightAngle:
                        data.lightAngle !== undefined
                            ? data.lightAngle
                            : charRef && charRef.tokenLightAngle !== undefined
                              ? charRef.tokenLightAngle
                              : 360,
                    lightRotation:
                        data.lightRotation !== undefined
                            ? data.lightRotation
                            : charRef && charRef.tokenLightRotation !== undefined
                              ? charRef.tokenLightRotation
                              : 0,
                    lightAnimationType: data.lightAnimationType || (charRef ? charRef.tokenLightAnimationType : 'none'),
                    lightAnimationSpeed:
                        data.lightAnimationSpeed !== undefined
                            ? data.lightAnimationSpeed
                            : charRef && charRef.tokenLightAnimationSpeed !== undefined
                              ? charRef.tokenLightAnimationSpeed
                              : 1.0,
                    lightAnimationIntensity:
                        data.lightAnimationIntensity !== undefined
                            ? data.lightAnimationIntensity
                            : charRef && charRef.tokenLightAnimationIntensity !== undefined
                              ? charRef.tokenLightAnimationIntensity
                              : 0.1,
                    lightAnimationColor2:
                        data.lightAnimationColor2 || (charRef ? charRef.tokenLightAnimationColor2 : '#ffe082'),
                    fxOverlayEnabled:
                        data.fxOverlayEnabled !== undefined
                            ? data.fxOverlayEnabled
                            : charRef
                              ? charRef.fxOverlayEnabled
                              : false,
                    fxOverlayOpacity:
                        data.fxOverlayOpacity !== undefined
                            ? data.fxOverlayOpacity
                            : charRef
                              ? charRef.fxOverlayOpacity
                              : 0.3,
                    fxOverlayColor: data.fxOverlayColor || (charRef ? charRef.fxOverlayColor : '#007bff'),
                    fxVignetteEnabled:
                        data.fxVignetteEnabled !== undefined
                            ? data.fxVignetteEnabled
                            : charRef
                              ? charRef.fxVignetteEnabled
                              : false,
                    fxVignetteOpacity:
                        data.fxVignetteOpacity !== undefined
                            ? data.fxVignetteOpacity
                            : charRef
                              ? charRef.fxVignetteOpacity
                              : 0.6,
                    fxVignetteColor: data.fxVignetteColor || (charRef ? charRef.fxVignetteColor : '#000000'),
                    fxShadowEnabled:
                        data.fxShadowEnabled !== undefined
                            ? data.fxShadowEnabled
                            : charRef
                              ? charRef.fxShadowEnabled
                              : false,
                    fxShadowBlur:
                        data.fxShadowBlur !== undefined ? data.fxShadowBlur : charRef ? charRef.fxShadowBlur : 12,
                    fxShadowOffset:
                        data.fxShadowOffset !== undefined ? data.fxShadowOffset : charRef ? charRef.fxShadowOffset : 4,
                    fxShadowColor: data.fxShadowColor || (charRef ? charRef.fxShadowColor : '#000000'),
                    fxShadowOpacity:
                        data.fxShadowOpacity !== undefined
                            ? data.fxShadowOpacity
                            : charRef
                              ? charRef.fxShadowOpacity
                              : 0.7,
                    isGif:
                        tokenImg &&
                        typeof tokenImg === 'string' &&
                        tokenImg.split('?')[0].toLowerCase().endsWith('.gif'),
                    isVideo:
                        tokenImg &&
                        typeof tokenImg === 'string' &&
                        ((() => {
                            const _c = tokenImg.split('?')[0].toLowerCase();
                            return _c.endsWith('.mp4') || _c.endsWith('.webm') || _c.endsWith('.ogg');
                        })() ||
                            tokenImg.includes('youtube.com'))
                };

                // Backward compatibility for aura
                if (token.auras && token.auras.length > 0) {
                    token.auraEnabled = true;
                    token.auraRange = token.auras[0].range;
                    token.auraShape = token.auras[0].shape;
                    token.auraStyle = token.auras[0].style;
                    token.auraOpacity = token.auras[0].opacity;
                    token.auraColor = token.auras[0].color;
                } else {
                    token.auraEnabled = false;
                }

                // Apply grid snapping alignment
                const snap = snapToCoords(token.x, token.y, grid);
                token.x = snap.x;
                token.y = snap.y;

                canvasEngine.addToken(token);

                // Auto-Roll Initiative for Companions or Custom NPCs if enabled
                maybeAutoRollInitiative(
                    token,
                    token.monsterData || charRef?.monsterData || data.monsterData || charRef,
                    dropConfig
                );

                // Log spawn message
                // window.VTT.socket.emit('chat:msg', {
                //     text: `Player **${data.name}** joined the map.`
                // });
            } else if (data.type === 'vtt-asset') {
                const canvasEngine = window.VTT.canvasEngine;
                const grid = canvasEngine.getGrid();
                const mouse = canvasEngine.getCanvasMouseCoords(e);

                const spawnAsset = (pixelWidth, pixelHeight) => {
                    let finalUrl = data.url;

                    // Convert raw YouTube URLs to embed URLs if needed
                    if (finalUrl.includes('youtube.com') || finalUrl.includes('youtu.be')) {
                        if (!finalUrl.includes('/embed/')) {
                            const ytMatch = finalUrl.match(
                                /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i
                            );
                            if (ytMatch && ytMatch[1]) {
                                const videoId = ytMatch[1];
                                const listMatch = finalUrl.match(/[?&]list=([^#\&\?]+)/);
                                finalUrl = `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&loop=1&controls=0&disablekb=1&fs=0&modestbranding=1&playsinline=1`;
                                if (listMatch && listMatch[1]) {
                                    finalUrl += `&list=${listMatch[1]}`;
                                } else {
                                    finalUrl += `&playlist=${videoId}`;
                                }
                            }
                        }
                    }

                    const token = {
                        id: `asset_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                        name: data.name,
                        x: mouse.x - pixelWidth / 2,
                        y: mouse.y - pixelHeight / 2,
                        hp: 0,
                        maxHp: 0,
                        size: 1,
                        img: finalUrl,
                        isGif: typeof finalUrl === 'string' && finalUrl.split('?')[0].toLowerCase().endsWith('.gif'),
                        isVideo:
                            data.assetType === 'video' ||
                            (typeof finalUrl === 'string' &&
                                (finalUrl.includes('youtube.com') ||
                                    (() => {
                                        const _c = finalUrl.split('?')[0].toLowerCase();
                                        return _c.endsWith('.mp4') || _c.endsWith('.webm') || _c.endsWith('.ogg');
                                    })())),
                        isAsset: true,
                        pixelWidth: pixelWidth,
                        pixelHeight: pixelHeight,
                        isPlayer: false,
                        layer: (() => {
                            const l = canvasEngine.getActiveLayer();
                            return l === 'map' || l === 'gm' ? l : 'token';
                        })(),
                        monsterData: null
                    };

                    const snap = snapToCoords(token.x, token.y, grid);
                    token.x = snap.x;
                    token.y = snap.y;

                    canvasEngine.addToken(token);

                    // window.VTT.socket.emit('chat:msg', {
                    //     text: `GM placed an asset: **${data.name}**`
                    // });
                };

                const maxDim = grid.size * grid.scale;
                if (data.assetType === 'video' || data.url.includes('youtube.com')) {
                    // Assume 16:9
                    spawnAsset(maxDim, maxDim * (9 / 16));
                } else {
                    const img = new Image();
                    img.onload = () => {
                        const nw = img.naturalWidth || maxDim;
                        const nh = img.naturalHeight || maxDim;
                        const scale = maxDim / Math.max(nw, nh);
                        spawnAsset(nw * scale, nh * scale);
                    };
                    img.onerror = () => spawnAsset(maxDim, maxDim);
                    img.src = data.url;
                }
            } else if (data.type === 'asset-table') {
                const canvasEngine = window.VTT.canvasEngine;
                const grid = canvasEngine.getGrid();
                const mouse = canvasEngine.getCanvasMouseCoords(e);
                const size = data.size || 1;
                const sizePx = size * grid.size * grid.scale;
                const token = {
                    id: `token_table_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                    name: data.name,
                    x: mouse.x - sizePx / 2,
                    y: mouse.y - sizePx / 2,
                    hp: 0,
                    maxHp: 0,
                    size: size,
                    img: (data.entries && data.entries[0]?.url) || 'favicon.svg',
                    tokenImages: (data.entries || []).map((en, idx) => ({
                        url: en.url,
                        name: en.name || `Side ${idx + 1}`
                    })),
                    activeTokenIndex: 0,
                    isAssetTable: true,
                    assetTableId: data.tableId,
                    isPlayer: false,
                    layer: canvasEngine.getActiveLayer() || 'token',
                    isBorderless: true
                };
                const snap = snapToCoords(token.x, token.y, grid);
                token.x = snap.x;
                token.y = snap.y;
                canvasEngine.addToken(token);
                if (window.VTT.toast) window.VTT.toast(`Placed flippable table "${data.name}" on canvas.`);
            } else if (data.type === 'card') {
                const canvasEngine = window.VTT.canvasEngine;
                const grid = canvasEngine.getGrid();
                const mouse = canvasEngine.getCanvasMouseCoords(e);
                const cardWidth = Math.round(140 * grid.scale);
                const cardHeight = Math.round(210 * grid.scale);
                const token = {
                    id: `token_card_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                    name: data.name || 'Card',
                    x: mouse.x - cardWidth / 2,
                    y: mouse.y - cardHeight / 2,
                    hp: 0,
                    maxHp: 0,
                    size: 1,
                    pixelWidth: cardWidth,
                    pixelHeight: cardHeight,
                    img: data.frontImg || data.img,
                    tokenImages: [
                        { url: data.frontImg || data.img, name: `${data.name || 'Card'} (Face)` },
                        {
                            url: data.backImg || data.deckBackImg || 'favicon.svg',
                            name: `${data.deckName || 'Deck'} (Back)`
                        }
                    ],
                    activeTokenIndex: 0,
                    isAsset: true,
                    isBorderless: false,
                    isCardToken: true,
                    cardId: data.cardId,
                    deckId: data.deckId,
                    isPlayer: false,
                    layer: canvasEngine.getActiveLayer() || 'map',
                    imgRadius: '6px'
                };
                canvasEngine.addToken(token);
                if (window.VTT.toast) window.VTT.toast(`Placed card "${token.name}" on canvas.`);
            }
        } catch (err) {
            console.error('Drop failed:', err);
        }
    };

    const attachCanvasDropTargets = () => {
        const dropTargets = [
            viewport,
            document.getElementById('canvas-container'),
            document.getElementById('vtt-canvas-interaction')
        ].filter(Boolean);

        dropTargets.forEach((el) => {
            el.removeEventListener('dragover', handleDragOver);
            el.removeEventListener('dragenter', handleDragOver);
            el.removeEventListener('drop', handleCanvasDrop);
            el.addEventListener('dragover', handleDragOver);
            el.addEventListener('dragenter', handleDragOver);
            el.addEventListener('drop', handleCanvasDrop);
        });
    };
    attachCanvasDropTargets();

    function getNearestHexFeatures(x, y, grid, unitSize) {
        const offsetX = grid.offsetX || 0;
        const offsetY = grid.offsetY || 0;
        const type = grid.type || 'square';
        const isVert = type === 'hex-v' || type === 'hex-v-even';
        const isEven = type === 'hex-v-even' || type === 'hex-h-even';
        const R = unitSize / Math.sqrt(3);
        let bestDistCenter = Infinity;
        let bestCx = x,
            bestCy = y;

        const checkHex = (cx, cy) => {
            const cDist = (cx - x) ** 2 + (cy - y) ** 2;
            if (cDist < bestDistCenter) {
                bestDistCenter = cDist;
                bestCx = cx;
                bestCy = cy;
            }
        };

        if (isVert) {
            const W = Math.sqrt(3) * R;
            const ySpacing = 1.5 * R;
            const estC = Math.round((x - offsetX) / W);
            const estR = Math.round((y - offsetY) / ySpacing);
            for (let dr = -2; dr <= 2; dr++) {
                for (let dc = -2; dc <= 2; dc++) {
                    const r = estR + dr;
                    const c = estC + dc;
                    const isShifted = isEven ? Math.abs(r) % 2 === 0 : Math.abs(r) % 2 === 1;
                    const cx = offsetX + c * W + (isShifted ? W / 2 : 0);
                    const cy = offsetY + r * ySpacing;
                    checkHex(cx, cy);
                }
            }
        } else {
            const H = Math.sqrt(3) * R;
            const xSpacing = 1.5 * R;
            const estC = Math.round((x - offsetX) / xSpacing);
            const estR = Math.round((y - offsetY) / H);
            for (let dr = -2; dr <= 2; dr++) {
                for (let dc = -2; dc <= 2; dc++) {
                    const r = estR + dr;
                    const c = estC + dc;
                    const isShifted = isEven ? Math.abs(c) % 2 === 0 : Math.abs(c) % 2 === 1;
                    const cx = offsetX + c * xSpacing;
                    const cy = offsetY + r * H + (isShifted ? H / 2 : 0);
                    checkHex(cx, cy);
                }
            }
        }
        return { cx: bestCx, cy: bestCy };
    }

    function snapToCoords(x, y, grid) {
        if (!grid || !grid.size) return { x, y };
        const size = grid.size * grid.scale;
        const offsetX = grid.offsetX || 0;
        const offsetY = grid.offsetY || 0;

        if (grid.type && (grid.type.startsWith('hex') || grid.type === 'hex-v' || grid.type === 'hex-h')) {
            const px = x + size / 2;
            const py = y + size / 2;
            const hex = getNearestHexFeatures(px, py, grid, size);
            return { x: hex.cx - size / 2, y: hex.cy - size / 2 };
        }

        const snapX = Math.round((x - offsetX) / size) * size + offsetX;
        const snapY = Math.round((y - offsetY) / size) * size + offsetY;
        return { x: snapX, y: snapY };
    }

    function spawnMonsterAtCenter(monsterOrName, optHp, optSize, optImg, optMonsterData, targetWorldX, targetWorldY) {
        const canvasEngine = window.VTT?.canvasEngine;
        if (!canvasEngine) return;

        let monster = null;
        if (typeof monsterOrName === 'object' && monsterOrName !== null) {
            monster = monsterOrName;
        } else {
            monster = {
                name: monsterOrName,
                hp: optHp,
                size: optSize,
                tokenImg: optImg,
                monsterData: optMonsterData
            };
        }

        const dropConfig = getTokenDropConfig('bestiary', vtt);
        const hpEval = evaluateMonsterHp(monster.monsterData || monster, dropConfig.hpMode);
        const hp = hpEval.hp;
        const maxHp = hpEval.maxHp;
        const size = translateSizeCategory(monster.sizeCategory || monster.size);
        let imageUrl = monster.tokenImg;
        if (!imageUrl && monster.tokenImages && monster.tokenImages.length > 0) {
            const idx = monster.activeTokenIndex >= 0 ? monster.activeTokenIndex : 0;
            imageUrl = monster.tokenImages[idx]?.url;
        }
        if (!imageUrl) {
            imageUrl = getMonsterImageUrl(monster);
        }

        const viewportEl = document.getElementById('vtt-canvas-viewport');
        const vr = viewportEl
            ? viewportEl.getBoundingClientRect()
            : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
        const mouse =
            targetWorldX !== undefined && targetWorldY !== undefined
                ? { x: targetWorldX, y: targetWorldY }
                : canvasEngine.getCanvasMouseCoords({
                      clientX: vr.left + vr.width / 2,
                      clientY: vr.top + vr.height / 2
                  });
        const grid = canvasEngine.getGrid();
        const sizePx = size * grid.size * grid.scale;

        let targetLayer = canvasEngine.getActiveLayer();
        if (targetLayer !== 'gm') targetLayer = 'token';

        const tokenName = dropConfig.autoNumberDuplicates
            ? resolveDuplicateTokenName(monster.name, canvasEngine.getTokens ? canvasEngine.getTokens() : {})
            : monster.name;
        const ringColor = resolveDispositionColor(dropConfig.dispositionRing, dropConfig.customRingColor);
        const sightRange = dropConfig.importSenses !== false ? parseMonsterVision(monster.monsterData || monster) : 5;
        const monsterBorder = monster.tokenBorder || monster.monsterData?.tokenBorder || null;

        const token = {
            id: `token_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            name: tokenName,
            x: mouse.x - sizePx / 2,
            y: mouse.y - sizePx / 2,
            hp: hp,
            maxHp: maxHp,
            size: size,
            sightRange: sightRange,
            img: imageUrl,
            isPlayer: false,
            layer: targetLayer,
            hidden: !!dropConfig.defaultHidden,
            ringColor: monsterBorder?.color || ringColor || null,
            isBorderless: !(monsterBorder || ringColor),
            border:
                monsterBorder ||
                (ringColor
                    ? {
                          shape: dropConfig.borderShape || 'circle',
                          style: dropConfig.borderStyle || 'solid',
                          color: ringColor,
                          width: dropConfig.borderWidth || 3
                      }
                    : null),
            monsterData: monster.monsterData || monster
        };

        const snap = snapToCoords(token.x, token.y, grid);
        token.x = snap.x;
        token.y = snap.y;

        canvasEngine.addToken(token);

        if (hpEval.rollDetails && dropConfig.showHpRollInChat && window.VTT?.socket) {
            const formula = hpEval.rollDetails.formula || '';
            const rollsStr = hpEval.rollDetails.rolls ? `[${hpEval.rollDetails.rolls.join(', ')}]` : '';
            window.VTT.socket.emit('chat:msg', {
                text: `🎲 **Rolled HP for ${token.name}**: \`${formula}\` ${rollsStr} = **${token.hp} HP**`,
                whisperTo: 'GM'
            });
        }
        maybeAutoRollInitiative(token, token.monsterData || monster.monsterData || monster, dropConfig);

        // Asynchronously hydrate token.monsterData with full normalized creature if needed
        const source = monster.source || monster.monsterData?.source;
        const idOrName = monster.id || monster.monsterData?.id || monster.name;
        if (source && idOrName) {
            fetchFullCreature(source, idOrName).then((fullMonster) => {
                if (fullMonster) {
                    token.monsterData = fullMonster;
                    if (window.VTT?.socket) {
                        const curMapId = canvasEngine.getCurrentMapId?.() || canvasEngine.currentMap?.id || null;
                        window.VTT.socket.emit('token:update', { mapId: curMapId, token });
                    }
                }
            });
        }

        if (window.VTT?.mobileAdapter?.closeAllDrawers) {
            window.VTT.mobileAdapter.closeAllDrawers();
            window.VTT.mobileAdapter.setActiveNavTab('map');
        }

        if (navigator.vibrate) navigator.vibrate(40);
        if (window.VTT?.toast) {
            window.VTT.toast(`Spawned ${monster.name} on map`);
        }
    }

    function spawnCustomNpcAtCenter(npc, targetWorldX, targetWorldY) {
        if (!npc) return;
        const canvasEngine = window.VTT?.canvasEngine;
        if (!canvasEngine) return;

        const grid = canvasEngine.getGrid();
        const isGeneric = npc.isGeneric === true;
        const dropConfig = getTokenDropConfig('customNpc', vtt);

        const size =
            npc.tokenSize !== undefined
                ? npc.tokenSize
                : npc.monsterData
                  ? translateSizeCategory(npc.monsterData.size)
                  : 1;

        let hp = isGeneric ? npc.hpMax || calculateMonsterHp(npc.monsterData) : npc.hpCurrent;
        let maxHp = npc.hpMax || calculateMonsterHp(npc.monsterData);
        let hpEval = null;
        if (dropConfig.hpMode !== 'average' || isGeneric) {
            hpEval = evaluateMonsterHp(npc.monsterData || npc, dropConfig.hpMode);
            hp = hpEval.hp;
            maxHp = hpEval.maxHp;
        }

        /* prettier-ignore */
        const sightRange = dropConfig.importSenses === false
            ? 5
            : npc.tokenSight !== undefined && npc.tokenSight > 0
              ? npc.tokenSight
              : parseMonsterVision(npc.monsterData);

        const tokenName = dropConfig.autoNumberDuplicates
            ? resolveDuplicateTokenName(npc.name, canvasEngine.getTokens ? canvasEngine.getTokens() : {})
            : npc.name;
        const ringColor = resolveDispositionColor(dropConfig.dispositionRing, dropConfig.customRingColor);

        let tokenImg = null;
        if (npc.tokenImages && npc.tokenImages.length > 0 && npc.activeTokenIndex !== -1) {
            const idx = npc.activeTokenIndex || 0;
            if (idx >= 0 && idx < npc.tokenImages.length && npc.tokenImages[idx]?.url) {
                tokenImg = npc.tokenImages[idx].url;
            }
        }
        if (!tokenImg && npc.monsterData) {
            tokenImg = getMonsterImageUrl(npc.monsterData);
        }

        const viewportEl = document.getElementById('vtt-canvas-viewport');
        const vr = viewportEl
            ? viewportEl.getBoundingClientRect()
            : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
        const mouse =
            targetWorldX !== undefined && targetWorldY !== undefined
                ? { x: targetWorldX, y: targetWorldY }
                : canvasEngine.getCanvasMouseCoords({
                      clientX: vr.left + vr.width / 2,
                      clientY: vr.top + vr.height / 2
                  });
        const sizePx = size * grid.size * grid.scale;

        let targetLayer = canvasEngine.getActiveLayer();
        if (targetLayer !== 'gm') targetLayer = 'token';

        const token = {
            id: isGeneric ? `token_${Date.now()}_${Math.random().toString(36).substr(2, 5)}` : `token_${npc.id}`,
            name: tokenName,
            x: mouse.x - sizePx / 2,
            y: mouse.y - sizePx / 2,
            hp: hp,
            maxHp: maxHp,
            tempHp: isGeneric ? 0 : npc.tempHp || 0,
            size: size,
            characterId: isGeneric ? null : npc.id,
            sourceCharacterId: npc.id,
            isGeneric: isGeneric,
            isCustomNpc: true,
            isPlayer: false,
            sightRange: sightRange,
            img: tokenImg,
            layer: targetLayer,
            hidden: !!dropConfig.defaultHidden,
            ringColor: npc.tokenBorder?.color || ringColor || null,
            isBorderless: !(npc.tokenBorder || ringColor),
            border:
                npc.tokenBorder ||
                (ringColor
                    ? {
                          shape: dropConfig.borderShape || 'circle',
                          style: dropConfig.borderStyle || 'solid',
                          color: ringColor,
                          width: dropConfig.borderWidth || 3
                      }
                    : null),
            monsterData: npc.monsterData ? JSON.parse(JSON.stringify(npc.monsterData)) : null
        };

        const snap = snapToCoords(token.x, token.y, grid);
        token.x = snap.x;
        token.y = snap.y;

        canvasEngine.addToken(token);

        if (hpEval?.rollDetails && dropConfig.showHpRollInChat && window.VTT?.socket) {
            const formula = hpEval.rollDetails.formula || '';
            const rollsStr = hpEval.rollDetails.rolls ? `[${hpEval.rollDetails.rolls.join(', ')}]` : '';
            window.VTT.socket.emit('chat:msg', {
                text: `🎲 **Rolled HP for ${token.name}**: \`${formula}\` ${rollsStr} = **${token.hp} HP**`,
                whisperTo: 'GM'
            });
        }
        maybeAutoRollInitiative(token, token.monsterData || npc.monsterData || npc, dropConfig);

        if (window.VTT?.mobileAdapter?.closeAllDrawers) {
            window.VTT.mobileAdapter.closeAllDrawers();
            window.VTT.mobileAdapter.setActiveNavTab('map');
        }
        if (navigator.vibrate) navigator.vibrate(40);
        if (window.VTT?.toast) {
            window.VTT.toast(`Spawned ${npc.name} on map`);
        }
    }

    function spawnCharacterAtCenter(characterIdOrChar, targetWorldX, targetWorldY) {
        if (!characterIdOrChar) return;
        const canvasEngine = window.VTT?.canvasEngine;
        if (!canvasEngine) return;

        let char = null;
        if (typeof characterIdOrChar === 'object' && characterIdOrChar !== null) {
            char = characterIdOrChar;
        } else if (typeof characterIdOrChar === 'string') {
            char = window.VTT?.campaignState?.characters?.[characterIdOrChar] || null;
        }
        if (!char) return;

        let size = char.tokenSize !== undefined ? char.tokenSize : 1;
        if (char.isCompanion && char.monsterData) {
            const sz = char.monsterData.size
                ? Array.isArray(char.monsterData.size)
                    ? char.monsterData.size[0]
                    : char.monsterData.size
                : 'M';
            size = translateSizeCategory(sz);
        }

        let tokenImg = null;
        if (char.tokenImages && char.tokenImages.length > 0 && char.activeTokenIndex !== -1) {
            const idx = char.activeTokenIndex || 0;
            if (idx >= 0 && idx < char.tokenImages.length && char.tokenImages[idx]?.url) {
                tokenImg = char.tokenImages[idx].url;
            }
        }
        if (!tokenImg && char.monsterData) {
            tokenImg = getMonsterImageUrl(char.monsterData);
        }
        if (!tokenImg && char.avatar) {
            tokenImg = char.avatar;
        }
        if (!tokenImg) {
            tokenImg = window.VTT?.generateArcaneToken
                ? window.VTT.generateArcaneToken(char.name, 'player')
                : 'favicon.svg';
        }

        const viewportEl = document.getElementById('vtt-canvas-viewport');
        const vr = viewportEl
            ? viewportEl.getBoundingClientRect()
            : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
        const mouse =
            targetWorldX !== undefined && targetWorldY !== undefined
                ? { x: targetWorldX, y: targetWorldY }
                : canvasEngine.getCanvasMouseCoords({
                      clientX: vr.left + vr.width / 2,
                      clientY: vr.top + vr.height / 2
                  });
        const grid = canvasEngine.getGrid();
        const sizePx = size * grid.size * grid.scale;

        let targetLayer = canvasEngine.getActiveLayer();
        if (targetLayer !== 'gm') targetLayer = 'token';

        const isCompanion = !!char.isCompanion;
        const dropConfig = isCompanion ? getTokenDropConfig('companion', vtt) : null;

        let hp = char.hpCurrent || 0;
        let maxHp = char.hpMax || 0;
        let hpEval = null;
        if (dropConfig && dropConfig.hpMode !== 'average') {
            hpEval = evaluateMonsterHp(char.monsterData || char, dropConfig.hpMode);
            hp = hpEval.hp;
            maxHp = hpEval.maxHp;
        }

        let sightRange =
            char.tokenSight !== undefined && char.tokenSight > 0
                ? char.tokenSight
                : char.monsterData
                  ? parseMonsterVision(char.monsterData)
                  : isCompanion
                    ? 5
                    : 60;
        if (dropConfig && dropConfig.importSenses === false) {
            sightRange = 5;
        }

        const tokenName = dropConfig?.autoNumberDuplicates
            ? resolveDuplicateTokenName(char.name, canvasEngine.getTokens ? canvasEngine.getTokens() : {})
            : char.name;
        const ringColor = dropConfig
            ? resolveDispositionColor(dropConfig.dispositionRing, dropConfig.customRingColor)
            : null;
        const hidden = dropConfig ? !!dropConfig.defaultHidden : false;

        const token = {
            id: `token_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
            name: tokenName,
            x: mouse.x - sizePx / 2,
            y: mouse.y - sizePx / 2,
            hp: hp,
            maxHp: maxHp,
            tempHp: char.tempHp || 0,
            size: size,
            customWidth: char.tokenCustomWidth,
            customHeight: char.tokenCustomHeight,
            characterId: char.id,
            sourceCharacterId: char.id,
            isCompanion: isCompanion,
            isPlayer: !isCompanion && !char.isCustomNpc,
            sightRange: sightRange,
            img: tokenImg,
            layer: targetLayer,
            hidden: hidden,
            ringColor: char.tokenBorder?.color || ringColor || null,
            isBorderless: !(char.tokenBorder || ringColor),
            border:
                char.tokenBorder ||
                (ringColor
                    ? {
                          shape: dropConfig?.borderShape || 'circle',
                          style: dropConfig?.borderStyle || 'solid',
                          color: ringColor,
                          width: dropConfig?.borderWidth || 3
                      }
                    : null),
            monsterData: char.monsterData ? JSON.parse(JSON.stringify(char.monsterData)) : null
        };

        const snap = snapToCoords(token.x, token.y, grid);
        token.x = snap.x;
        token.y = snap.y;

        canvasEngine.addToken(token);

        if (hpEval?.rollDetails && dropConfig?.showHpRollInChat && window.VTT?.socket) {
            const formula = hpEval.rollDetails.formula || '';
            const rollsStr = hpEval.rollDetails.rolls ? `[${hpEval.rollDetails.rolls.join(', ')}]` : '';
            window.VTT.socket.emit('chat:msg', {
                text: `🎲 **Rolled HP for ${token.name}**: \`${formula}\` ${rollsStr} = **${token.hp} HP**`,
                whisperTo: 'GM'
            });
        }
        maybeAutoRollInitiative(token, token.monsterData || char.monsterData || char, dropConfig);

        if (window.VTT?.mobileAdapter?.closeAllDrawers) {
            window.VTT.mobileAdapter.closeAllDrawers();
            window.VTT.mobileAdapter.setActiveNavTab('map');
        }
        if (navigator.vibrate) navigator.vibrate(40);
        if (window.VTT?.toast) {
            window.VTT.toast(`Spawned ${char.name} on map`);
        }
    }

    function spawnAssetAtCenter(data, targetWorldX, targetWorldY) {
        if (!data || !data.url) return;
        const canvasEngine = window.VTT?.canvasEngine;
        if (!canvasEngine) return;

        const viewportEl = document.getElementById('vtt-canvas-viewport');
        const vr = viewportEl
            ? viewportEl.getBoundingClientRect()
            : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
        const mouse =
            targetWorldX !== undefined && targetWorldY !== undefined
                ? { x: targetWorldX, y: targetWorldY }
                : canvasEngine.getCanvasMouseCoords({
                      clientX: vr.left + vr.width / 2,
                      clientY: vr.top + vr.height / 2
                  });
        const grid = canvasEngine.getGrid();

        const spawnAsset = (pixelWidth, pixelHeight) => {
            let finalUrl = data.url;
            if (finalUrl.includes('youtube.com') || finalUrl.includes('youtu.be')) {
                if (!finalUrl.includes('/embed/')) {
                    const ytMatch = finalUrl.match(
                        /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i
                    );
                    if (ytMatch && ytMatch[1]) {
                        const videoId = ytMatch[1];
                        const listMatch = finalUrl.match(/[?&]list=([^#\&\?]+)/);
                        finalUrl = `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&loop=1&controls=0&disablekb=1&fs=0&modestbranding=1&playsinline=1`;
                        if (listMatch && listMatch[1]) {
                            finalUrl += `&list=${listMatch[1]}`;
                        } else {
                            finalUrl += `&playlist=${videoId}`;
                        }
                    }
                }
            }

            let targetLayer = canvasEngine.getActiveLayer();
            if (targetLayer !== 'map' && targetLayer !== 'gm') targetLayer = 'token';

            const token = {
                id: `asset_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`,
                name: data.name || 'Asset',
                x: mouse.x - pixelWidth / 2,
                y: mouse.y - pixelHeight / 2,
                hp: 0,
                maxHp: 0,
                size: 1,
                img: finalUrl,
                isGif: typeof finalUrl === 'string' && finalUrl.split('?')[0].toLowerCase().endsWith('.gif'),
                isVideo:
                    data.assetType === 'video' ||
                    (typeof finalUrl === 'string' &&
                        (finalUrl.includes('youtube.com') ||
                            (() => {
                                const _c = finalUrl.split('?')[0].toLowerCase();
                                return _c.endsWith('.mp4') || _c.endsWith('.webm') || _c.endsWith('.ogg');
                            })())),
                isAsset: true,
                pixelWidth: pixelWidth,
                pixelHeight: pixelHeight,
                isPlayer: false,
                layer: targetLayer,
                isBorderless: true
            };

            const snap = snapToCoords(token.x, token.y, grid);
            token.x = snap.x;
            token.y = snap.y;

            canvasEngine.addToken(token);

            if (window.VTT?.mobileAdapter?.closeAllDrawers) {
                window.VTT.mobileAdapter.closeAllDrawers();
                window.VTT.mobileAdapter.setActiveNavTab('map');
            }
            if (navigator.vibrate) navigator.vibrate(40);
            if (window.VTT?.toast) {
                window.VTT.toast(`Placed ${data.name || 'asset'} on map`);
            }
        };

        const isVideo =
            data.assetType === 'video' ||
            (typeof data.url === 'string' &&
                (data.url.includes('youtube.com') ||
                    (() => {
                        const _c = data.url.split('?')[0].toLowerCase();
                        return _c.endsWith('.mp4') || _c.endsWith('.webm') || _c.endsWith('.ogg');
                    })()));
        if (isVideo) {
            spawnAsset(grid.size * grid.scale * 3, grid.size * grid.scale * 3);
        } else {
            const img = new Image();
            img.onload = () => {
                const natW = img.naturalWidth || 100;
                const natH = img.naturalHeight || 100;
                const gridPixel = grid.size * grid.scale;
                let cols = Math.max(1, Math.round(natW / grid.size));
                let rows = Math.max(1, Math.round(natH / grid.size));
                spawnAsset(cols * gridPixel, rows * gridPixel);
            };
            img.onerror = () => {
                const s = grid.size * grid.scale * 2;
                spawnAsset(s, s);
            };
            img.src = data.url;
        }
    }

    // Tab switching logic for Bestiary Drawer
    document.querySelectorAll('.lib-tab-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.lib-tab-btn').forEach((b) => {
                b.classList.remove('active');
                b.style.borderBottomColor = 'transparent';
                b.style.color = 'var(--color-text-secondary)';
            });
            e.target.classList.add('active');
            e.target.style.borderBottomColor = 'var(--color-gold-base)';
            e.target.style.color = 'var(--color-text-primary)';

            document.querySelectorAll('.lib-tab-content').forEach((c) => {
                c.classList.add('vtt-hidden');
                c.classList.remove('active');
            });
            const targetContent = document.getElementById(e.target.dataset.tab);
            if (targetContent) {
                targetContent.classList.remove('vtt-hidden');
                targetContent.classList.add('active');
            }

            if (e.target.dataset.tab === 'lib-custom') {
                renderCustomNpcList();
            }
        });
    });

    const btnAddCustomNpc = document.getElementById('btn-add-custom-npc');
    if (btnAddCustomNpc) {
        btnAddCustomNpc.addEventListener('click', openNpcImportModal);
    }

    function openNpcImportModal() {
        const selectorFn = window.VTT?.openCreatureSelectorModal || openCreatureSelectorModal;
        selectorFn({
            title: 'Import Bestiary Template',
            confirmLabel: 'Import NPC Template',
            confirmIcon: 'fa-file-import',
            catalog: monsters && monsters.length > 0 ? monsters : null,
            onSelect: (monster, fullMonster) => {
                promptCustomNpcName(monster, fullMonster);
            }
        });
    }

    function promptCustomNpcName(monster, fullMonsterPreloaded = null) {
        const overlay = document.createElement('div');
        overlay.className = 'vtt-sheet-submodal-overlay vtt-sheet-submodal-high';
        const modal = document.createElement('div');
        modal.className = 'vtt-sheet-submodal vtt-sheet-submodal-high glassmorphism';
        modal.style.cssText = 'width: min(420px, 92vw); padding: 18px;';

        modal.innerHTML = `
            <h4 style="margin-top:0; color:var(--color-gold-base);">Import ${escapeHtml(monster.name)}</h4>
            <div class="form-group">
                <label>Custom Name (Optional)</label>
                <input type="text" id="npc-nickname" placeholder="${escapeHtml(monster.name)}" style="width:100%;">
            </div>
            <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:16px;">
                <button id="npc-import-cancel" class="btn btn-secondary btn-sm">Cancel</button>
                <button id="npc-import-save" class="btn btn-primary btn-sm">Import</button>
            </div>
        `;

        document.body.appendChild(overlay);
        document.body.appendChild(modal);

        let escListener = null;
        const closeModals = () => {
            if (escListener) window.removeEventListener('keydown', escListener);
            overlay.remove();
            modal.remove();
        };

        escListener = (e) => {
            if (e.key === 'Escape') closeModals();
        };
        window.addEventListener('keydown', escListener);

        overlay.addEventListener('click', closeModals);
        modal.querySelector('#npc-import-cancel').addEventListener('click', closeModals);
        modal.querySelector('#npc-import-save').addEventListener('click', async () => {
            const nickname = modal.querySelector('#npc-nickname').value.trim() || monster.name;

            let hp = 20;
            if (typeof monster.hp === 'number') {
                hp = monster.hp;
            } else if (monster.hp && typeof monster.hp.average === 'number') {
                hp = monster.hp.average;
            } else {
                hp = calculateMonsterHp(monster);
            }

            // Hydrate full normalized creature before saving custom NPC
            let fullMonster = fullMonsterPreloaded || null;
            if (!fullMonster && typeof fetchFullCreature === 'function') {
                fullMonster = await fetchFullCreature(monster.source, monster.id || monster.name);
            }
            const customMonsterData = fullMonster
                ? JSON.parse(JSON.stringify(fullMonster))
                : JSON.parse(JSON.stringify(monster));
            if (nickname) {
                customMonsterData.name = nickname;
            }

            const defaultToken = getMonsterImageUrl(customMonsterData);
            const initialTokens =
                defaultToken && defaultToken !== 'favicon.svg'
                    ? [{ url: defaultToken, name: 'Default Token', isDefault: true }]
                    : [];

            const newId = 'npc_' + Date.now();
            const newNpc = {
                id: newId,
                name: nickname,
                isCustomNpc: true,
                isGeneric: true,
                monsterData: customMonsterData,
                tokenSight: parseMonsterVision(customMonsterData),
                hpMax: hp,
                hpCurrent: hp,
                ac: (() => {
                    const acObj = Array.isArray(monster.ac) ? monster.ac[0] : monster.ac;
                    if (typeof acObj === 'object' && acObj !== null)
                        return acObj.value ?? acObj.ac ?? monster.primaryAc ?? 10;
                    return typeof acObj === 'number' ? acObj : parseInt(acObj) || monster.primaryAc || 10;
                })(),
                activeTokenIndex: 0
            };

            if (!vtt.campaignState.characters) vtt.campaignState.characters = {};
            vtt.campaignState.characters[newId] = newNpc;

            if (vtt.socket) {
                vtt.socket.emit('character:update', { character: newNpc });
            }

            renderCustomNpcList();
            closeModals();
        });
    }

    if (!window.__vttDataBridgeAssetsReadyBound && typeof window.addEventListener === 'function') {
        window.__vttDataBridgeAssetsReadyBound = true;
        window.addEventListener('forgedvtt:assets-ready', () => {
            renderCustomNpcList();
        });
    }

    function renderCustomNpcList() {
        const customListContainer = document.getElementById('library-custom-list');
        if (!customListContainer) return;

        const chars =
            vtt.campaignState && vtt.campaignState.characters ? Object.values(vtt.campaignState.characters) : [];
        const customNpcs = chars.filter((c) => c.isCustomNpc);

        if (customNpcs.length === 0) {
            customListContainer.innerHTML =
                '<div class="init-empty-state" style="padding: 16px; text-align: center; color: var(--color-text-muted);">No custom NPCs yet. Click "Import & Customize NPC" to add one.</div>';
            return;
        }

        let html = '';
        customNpcs.forEach((npc) => {
            let tokenImg = getMonsterImageUrl(npc.monsterData || {});
            if (!npc.tokenImages || npc.tokenImages.length === 0) {
                if (tokenImg && tokenImg !== 'favicon.svg') {
                    npc.tokenImages = [{ url: tokenImg, name: 'Default Token', isDefault: true }];
                    npc.activeTokenIndex = 0;
                    if (vtt.socket) vtt.socket.emit('character:update', { character: npc });
                }
            } else if (npc.activeTokenIndex !== -1) {
                const idx = npc.activeTokenIndex || 0;
                if (idx >= 0 && idx < npc.tokenImages.length && npc.tokenImages[idx]?.url) {
                    tokenImg = npc.tokenImages[idx].url;
                }
            }

            const safeTokenImg = escapeHtml(getSafeVttUrl(tokenImg));
            const cleanUrl = tokenImg.split('?')[0].toLowerCase();
            const isVideo = cleanUrl.match(/\.(mp4|webm|ogg)$/i);
            const isYoutube = cleanUrl.includes('youtube.com') || cleanUrl.includes('youtu.be');

            let mediaHtml = '';
            if (isVideo) {
                mediaHtml = `<video src="${safeTokenImg}" autoplay loop muted playsinline style="width: 28px; height: 28px; border-radius: 50%; border: 1px solid var(--color-gold-base); object-fit: cover;"></video>`;
            } else if (isYoutube) {
                let ytUrl = tokenImg;
                const ytMatch = tokenImg.match(
                    /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=)|youtu\.be\/)([^"&?\/\s]{11})/i
                );
                if (ytMatch) {
                    const videoId = ytMatch[1];
                    ytUrl = `https://www.youtube.com/embed/${videoId}?autoplay=1&mute=1&loop=1&controls=0&disablekb=1&fs=0&modestbranding=1&playsinline=1&playlist=${videoId}`;
                }
                mediaHtml = `<iframe src="${escapeHtml(ytUrl)}" frameborder="0" style="width: 28px; height: 28px; border-radius: 50%; border: 1px solid var(--color-gold-base); pointer-events:none;"></iframe>`;
            } else {
                mediaHtml = `<img src="${safeTokenImg}" data-raw-src="${escapeHtml(tokenImg)}" style="width: 28px; height: 28px; border-radius: 50%; border: 1px solid var(--color-gold-base); object-fit: cover;" data-fallback-arcane="${escapeHtml(npc.name || 'NPC')}">`;
            }

            const safeNpcId = escapeHtml(npc.id);
            html += `
                <div class="library-item custom-npc-row" data-id="${safeNpcId}" draggable="true" style="display:flex; justify-content:space-between; align-items:center; padding: 6px 8px;">
                    <div style="display: flex; align-items: center; gap: 12px; pointer-events: none;">
                        ${mediaHtml}
                        <div>
                            <div class="lib-item-name" style="line-height: 1.2; font-weight: 600;">${escapeHtml(npc.name)}</div>
                            <div class="lib-item-cr" style="line-height: 1;">Custom NPC</div>
                        </div>
                    </div>
                    <div style="display:flex; gap:4px; align-items:center;" class="custom-npc-actions">
                        <button class="btn-mobile-spawn-token btn-spawn-custom-npc" data-id="${safeNpcId}" title="Spawn on Map"><i class="fa-solid fa-plus pointer-events-none"></i></button>
                        <button class="btn btn-icon btn-secondary btn-edit-custom-npc" data-id="${safeNpcId}" title="Edit NPC" style="width: 24px; height: 24px; font-size: 0.8rem; padding: 0;"><i class="fa-solid fa-pen pointer-events-none"></i></button>
                        <button class="btn btn-icon btn-danger btn-del-custom-npc" data-id="${safeNpcId}" title="Delete NPC" style="width: 24px; height: 24px; font-size: 0.8rem; padding: 0;"><i class="fa-solid fa-trash pointer-events-none"></i></button>
                    </div>
                </div>
            `;
        });

        customListContainer.innerHTML = html;

        customListContainer.querySelectorAll('.custom-npc-row').forEach((row) => {
            const id = row.dataset.id;
            const npc = customNpcs.find((c) => c.id === id);

            row.addEventListener('dragstart', (e) => {
                if (e.target.closest('button')) {
                    e.preventDefault();
                    return;
                }

                const size = npc.monsterData ? translateSizeCategory(npc.monsterData.size) : 1;
                const isGeneric = npc.isGeneric === true;

                const payload = JSON.stringify({
                    type: 'player', // Retain character linkage
                    characterId: isGeneric ? null : id,
                    sourceCharacterId: id,
                    isGeneric: isGeneric,
                    isCustomNpc: true,
                    isPlayer: false,
                    name: npc.name,
                    hp: isGeneric ? npc.hpMax || calculateMonsterHp(npc.monsterData) : npc.hpCurrent,
                    maxHp: npc.hpMax || calculateMonsterHp(npc.monsterData),
                    tempHp: isGeneric ? 0 : npc.tempHp || 0,
                    size: npc.tokenSize !== undefined ? npc.tokenSize : size,
                    customWidth: npc.tokenCustomWidth,
                    customHeight: npc.tokenCustomHeight,
                    img: null,
                    sightRange:
                        npc.tokenSight !== undefined && npc.tokenSight > 0
                            ? npc.tokenSight
                            : parseMonsterVision(npc.monsterData),
                    monsterData: npc.monsterData ? JSON.parse(JSON.stringify(npc.monsterData)) : null
                });
                e.dataTransfer.setData('application/json', payload);
                e.dataTransfer.setData('text/plain', payload);
                e.dataTransfer.effectAllowed = 'copy';
            });

            row.addEventListener('click', (e) => {
                if (e.target.closest('button')) return;
                if (window.VTT?.sheetDock?.openSheet) {
                    window.VTT.sheetDock.openSheet({
                        type: 'creature',
                        monsterData: npc.monsterData,
                        characterId: id,
                        name: npc.name,
                        avatar: npc.avatar || npc.tokenImage,
                        isCompanion: npc.isCompanion,
                        isCustomNpc: true,
                        isGeneric: npc.isGeneric
                    });
                } else if (window.VTT?.creatureSheet) {
                    window.VTT.creatureSheet.openSheet(npc.monsterData, null, id);
                }
            });
        });

        customListContainer.querySelectorAll('.btn-spawn-custom-npc').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                const npc = customNpcs.find((c) => c.id === id);
                if (npc) {
                    if (
                        window.VTT?.mobileAdapter?.startTapToPlaceMode &&
                        window.VTT?.mobileAdapter?.isMobileViewport?.()
                    ) {
                        window.VTT.mobileAdapter.startTapToPlaceMode({
                            type: 'customNpc',
                            title: npc.name,
                            npc: npc
                        });
                    } else {
                        spawnCustomNpcAtCenter(npc);
                    }
                }
            });
        });

        customListContainer.querySelectorAll('.btn-edit-custom-npc').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.dataset.id;
                const npc = customNpcs.find((c) => c.id === id);
                if (window.VTT?.creatureSheet) {
                    window.VTT.creatureSheet.openEditModal(npc.monsterData, id);
                }
            });
        });

        customListContainer.querySelectorAll('.btn-del-custom-npc').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (confirm('Delete this custom NPC forever?')) {
                    const id = btn.dataset.id;
                    delete vtt.campaignState.characters[id];
                    if (vtt.socket) {
                        vtt.socket.emit('character:delete', { id });
                    }
                    renderCustomNpcList();
                }
            });
        });
    }

    async function resolveMediaUrl(url) {
        if (!url || typeof url !== 'string') return { resolvedUrl: url, isVideo: false };
        const cleanUrl = url.trim();
        if (!cleanUrl) return { resolvedUrl: cleanUrl, isVideo: false };

        if (
            cleanUrl.includes('pin.it') ||
            cleanUrl.includes('pinterest.com/pin/') ||
            (!cleanUrl.match(/\.(mp4|webm|ogg|png|jpg|jpeg|gif|webp|svg)(\?.*)?$/i) &&
                !cleanUrl.includes('youtube.com') &&
                !cleanUrl.includes('youtu.be') &&
                cleanUrl.startsWith('http'))
        ) {
            try {
                const headers =
                    typeof window !== 'undefined' && typeof window.vttAuthHeaders === 'function'
                        ? window.vttAuthHeaders()
                        : {};
                const res = await fetch(`/api/resolve-media-url?url=${encodeURIComponent(cleanUrl)}`, { headers });
                if (res.ok) {
                    const data = await res.json();
                    if (data && data.resolvedUrl) {
                        return data;
                    }
                }
            } catch (e) {
                console.warn('[VTT] Failed to resolve media URL via server API:', e);
            }
        }

        const isVideo =
            !!cleanUrl.match(/\.(mp4|webm|ogg)(\?.*)?$/i) ||
            cleanUrl.includes('pinimg.com/videos') ||
            cleanUrl.includes('youtube.com') ||
            cleanUrl.includes('youtu.be');
        return { resolvedUrl: cleanUrl, isVideo };
    }

    // Attach to window so other modules can trigger a refresh if needed
    window.VTT = window.VTT || {};
    window.VTT.renderCustomNpcList = renderCustomNpcList;
    window.VTT.resolveMediaUrl = resolveMediaUrl;

    if (vtt.socket) {
        vtt.socket.on('character:sync', () => {
            if (
                document.getElementById('lib-custom') &&
                !document.getElementById('lib-custom').classList.contains('vtt-hidden')
            ) {
                renderCustomNpcList();
            }
        });
        vtt.socket.on('character:updated', () => {
            if (
                document.getElementById('lib-custom') &&
                !document.getElementById('lib-custom').classList.contains('vtt-hidden')
            ) {
                renderCustomNpcList();
            }
        });
        vtt.socket.on('character:deleted', () => {
            if (
                document.getElementById('lib-custom') &&
                !document.getElementById('lib-custom').classList.contains('vtt-hidden')
            ) {
                renderCustomNpcList();
            }
        });
        vtt.socket.on('campaign:sync', () => {
            if (
                document.getElementById('lib-custom') &&
                !document.getElementById('lib-custom').classList.contains('vtt-hidden')
            ) {
                renderCustomNpcList();
            }
        });

        vtt.socket.on('handouts:updated', ({ handouts }) => {
            if (vtt.campaignState) {
                vtt.campaignState.handouts = handouts;
            }
            if (vtt.handoutsEngine) {
                vtt.handoutsEngine.renderList();
            }
        });

        vtt.socket.on('handouts:force_show', ({ id }) => {
            if (vtt.handoutsEngine) {
                vtt.handoutsEngine.handleForceShow(id);
            }
        });

        vtt.socket.on('splash:show', (data) => {
            if (window.VTT?.showSplashModal) {
                window.VTT.showSplashModal(data?.items || []);
            }
        });

        vtt.socket.on('sources:updated', () => {
            console.log('[VTT] Received database sources update, reloading compendium...');
            creatureCache.clear();
            const activeCampId = window.VTT?.campaignId || window.VTT?.campaignState?.id || null;
            loadBestiaryData(activeCampId);
            if (window.VTTSpellManager?.invalidateSpellCache) {
                window.VTTSpellManager.invalidateSpellCache();
                window.VTTSpellManager.loadSpells?.(activeCampId);
            }
            if (window.vttPlayerSheetAPI?.invalidateItemCache) {
                window.vttPlayerSheetAPI.invalidateItemCache();
            }
            if (window.vttPlayerSheetAPI?.invalidateBuilderCache) {
                window.vttPlayerSheetAPI.invalidateBuilderCache();
            }
            globalThis.VTT?.toast?.('📚 Database sources updated', 'info');
        });
    }

    async function load5eToolsMapCatalog(advSelect, mapSelect) {
        if (mapCatalog) {
            populateAdventureDropdown(advSelect, mapSelect);
            return;
        }

        try {
            advSelect.innerHTML = '<option value="">Checking map catalog...</option>';
            const res = await fetch('data/generated/gendata-maps.json');
            if (!res.ok) throw new Error('gendata-maps.json not present in clean SRD release');
            mapCatalog = await res.json();
            populateAdventureDropdown(advSelect, mapSelect);
        } catch (e) {
            advSelect.innerHTML = '<option value="">No commercial maps bundled (Import custom map above)</option>';
        }
    }

    function populateAdventureDropdown(advSelect, mapSelect) {
        advSelect.innerHTML = '<option value="">-- Select an Adventure / Book --</option>';

        const sortedAdventures = Object.values(mapCatalog).sort((a, b) => (a.name || '').localeCompare(b.name || ''));

        sortedAdventures.forEach((adv) => {
            const opt = document.createElement('option');
            opt.value = adv.id;
            opt.textContent = adv.name || adv.id;
            advSelect.appendChild(opt);
        });

        advSelect.addEventListener('change', () => {
            populateMapDropdown(advSelect.value, mapSelect);
        });
    }

    function populateMapDropdown(adventureId, mapSelect) {
        mapSelect.innerHTML = '<option value="">-- Select a Map --</option>';

        if (!adventureId || !mapCatalog[adventureId]) {
            mapSelect.disabled = true;
            return;
        }

        const adv = mapCatalog[adventureId];
        mapSelect.disabled = false;

        // Flatten chapters into maps list
        const maps = [];
        if (adv.chapters) {
            adv.chapters.forEach((ch) => {
                if (ch.images) {
                    ch.images.forEach((img) => {
                        // Only add maps that have an actual image path
                        if (img.href && img.href.path) {
                            maps.push({
                                id: img.href.path, // Use path as ID since player maps often lack an explicit 'id'
                                title: img.title || 'Untitled Map',
                                chapterName: ch.name,
                                imageType: img.imageType
                            });
                        }
                    });
                }
            });
        }

        maps.forEach((m) => {
            const opt = document.createElement('option');
            opt.value = m.id;
            opt.textContent = `[${m.chapterName}] ${m.title} (${m.imageType === 'mapPlayer' ? 'Player' : 'GM'})`;
            mapSelect.appendChild(opt);
        });
    }

    const adventureCache = {};
    async function loadAdventureData(source) {
        if (!source) return null;
        const sourceLower = source.toLowerCase();
        if (adventureCache[sourceLower]) return adventureCache[sourceLower];
        try {
            let res = await fetch(`/data/adventure/adventure-${sourceLower}.json`);
            if (!res.ok) res = await fetch(`/data/book/book-${sourceLower}.json`);
            if (res.ok) {
                const data = await res.json();
                adventureCache[sourceLower] = data;
                return data;
            }
        } catch (e) {
            console.warn(`[loadAdventureData] Failed to load adventure data for ${sourceLower}:`, e);
        }
        return null;
    }

    function findEntryById(data, id) {
        if (!data || !id) return null;
        if (Array.isArray(data)) {
            for (let i = 0; i < data.length; i++) {
                const res = findEntryById(data[i], id);
                if (res) return res;
            }
        } else if (typeof data === 'object' && data !== null) {
            if (data.id === id) return data;
            if (data.entries) {
                const res = findEntryById(data.entries, id);
                if (res) return res;
            }
        }
        return null;
    }

    async function resolveNoteContent(source, areaId) {
        const advData = await loadAdventureData(source);
        if (!advData || !advData.data) return null;
        return findEntryById(advData.data, areaId);
    }

    async function import5etoolsMap(adventureId, mapPathId) {
        if (!mapCatalog || !adventureId || !mapPathId) return null;

        const adv = mapCatalog[adventureId];
        if (!adv || !adv.chapters) return null;

        let targetMap = null;
        let targetChapter = null;
        for (const ch of adv.chapters) {
            if (ch.images) {
                targetMap = ch.images.find((img) => img.href && img.href.path === mapPathId);
                if (targetMap) {
                    targetChapter = ch;
                    break;
                }
            }
        }

        if (!targetMap) return null;

        // Find parent map if this is a player/variant map
        let parentMap = null;
        if (targetMap.mapParent && targetMap.mapParent.id) {
            for (const ch of adv.chapters) {
                if (ch.images) {
                    parentMap = ch.images.find((img) => img.id === targetMap.mapParent.id);
                    if (parentMap) break;
                }
            }
        }

        // Generate a clear, descriptive map name
        let mapTitle = targetMap.title || 'Imported Map';
        if (targetMap.imageType === 'mapPlayer' || mapTitle.toLowerCase() === 'player version') {
            if (parentMap && parentMap.title) {
                mapTitle = `${parentMap.title} (Player)`;
            } else if (targetChapter && targetChapter.name) {
                mapTitle = `${targetChapter.name} (Player)`;
            } else {
                mapTitle = `${adv.name || adventureId} Map (Player)`;
            }
        }

        // Local image path (relative under active <base href>) with optional remote imageBaseUrl fallback
        const resolveMapPath = async (rel) => {
            const localRel = `img/${rel}`;
            if (adv.imageBaseUrl && !/^(https?:|data:|blob:)/i.test(rel)) {
                let hasLocal = false;
                if (window.__staticAssetStore?.getBlob) {
                    const localBlob = await window.__staticAssetStore.getBlob(localRel).catch(() => null);
                    hasLocal = Boolean(localBlob?.blob);
                } else {
                    try {
                        const headRes = await fetch(localRel, { method: 'HEAD' });
                        hasLocal = headRes.ok;
                    } catch (_) {
                        hasLocal = false;
                    }
                }
                if (!hasLocal) {
                    const base = String(adv.imageBaseUrl).trim().replace(/\/+$/, '');
                    const cleanRel = String(localRel).replace(/^\/+/, '');
                    const encodedRel = cleanRel
                        .split('/')
                        .map((seg) => encodeURIComponent(seg))
                        .join('/');
                    if (adv.stripImgPrefix && encodedRel.toLowerCase().startsWith('img/')) {
                        return `${base}/${encodedRel.slice(4)}`;
                    }
                    return base.toLowerCase().endsWith('/img') && encodedRel.toLowerCase().startsWith('img/')
                        ? `${base}/${encodedRel.slice(4)}`
                        : `${base}/${encodedRel}`;
                }
            }
            return localRel;
        };
        const mapUrl = await resolveMapPath(targetMap.href.path);
        const thumbPath =
            (targetMap.hrefThumbnail && targetMap.hrefThumbnail.path) ||
            (parentMap && parentMap.hrefThumbnail && parentMap.hrefThumbnail.path);
        const thumbUrl = thumbPath ? await resolveMapPath(thumbPath) : mapUrl;

        // Construct grid
        let mapGrid = { size: 50, offsetX: 0, offsetY: 0, scale: 1.0, feetPerSquare: 5, type: 'square' };

        let gridSource = targetMap;
        if (!gridSource.grid && parentMap && parentMap.grid) {
            gridSource = parentMap;
        }

        if (gridSource.grid) {
            mapGrid.size = gridSource.grid.size || 50;
            mapGrid.offsetX = gridSource.grid.offsetX || 0;
            mapGrid.offsetY = gridSource.grid.offsetY || 0;
            mapGrid.scale = 1.0;

            const rawType = (gridSource.grid.type || 'square').toLowerCase();
            if (rawType === 'hexcolsodd' || rawType === 'hexcols') {
                mapGrid.type = 'hex-h'; // flat-top odd
            } else if (rawType === 'hexcolseven') {
                mapGrid.type = 'hex-h-even'; // flat-top even
            } else if (rawType === 'hexrowsodd' || rawType === 'hexrows') {
                mapGrid.type = 'hex-v'; // pointy-top odd
            } else if (rawType === 'hexrowseven') {
                mapGrid.type = 'hex-v-even'; // pointy-top even
            } else if (rawType.startsWith('hex')) {
                mapGrid.type = 'hex-v';
            } else {
                mapGrid.type = gridSource.grid.type || 'square';
            }
        }

        // Construct Walls and Notes from mapRegions
        const walls = [];
        const notes = [];

        let regionsSource = targetMap;
        if (!regionsSource.mapRegions && parentMap && parentMap.mapRegions) {
            regionsSource = parentMap;
        }

        if (regionsSource.mapRegions) {
            // Load adventure data for area names (lightweight lookup)
            const sourceKey = regionsSource.source || adventureId;
            let adventureData = null;
            if (sourceKey) {
                adventureData = await loadAdventureData(sourceKey);
            }

            regionsSource.mapRegions.forEach((region) => {
                if (region.points && Array.isArray(region.points)) {
                    const pts = region.points;
                    let minX = Infinity,
                        minY = Infinity,
                        maxX = -Infinity,
                        maxY = -Infinity;
                    for (let i = 0; i < pts.length; i++) {
                        const p1 = pts[i];
                        const p2 = pts[(i + 1) % pts.length]; // Connect back to start
                        walls.push({
                            x1: p1[0],
                            y1: p1[1],
                            x2: p2[0],
                            y2: p2[1],
                            type: 'wall' // Defaulting to wall, GM can change to door/window
                        });
                        minX = Math.min(minX, p1[0]);
                        minY = Math.min(minY, p1[1]);
                        maxX = Math.max(maxX, p1[0]);
                        maxY = Math.max(maxY, p1[1]);
                    }

                    // Generate a lightweight Note pin (content resolved on-demand when clicked)
                    if (region.area) {
                        let areaName = `Area ${region.area}`;
                        if (adventureData && adventureData.data) {
                            const entry = findEntryById(adventureData.data, region.area);
                            if (entry && entry.name) areaName = entry.name;
                        }
                        notes.push({
                            id: `note_${region.area}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                            areaId: region.area,
                            source: sourceKey,
                            name: areaName,
                            x: (minX + maxX) / 2,
                            y: (minY + maxY) / 2
                        });
                    }
                }
            });
        }

        // Determine grid width and height based on the image size and grid size
        let gWidth = undefined;
        let gHeight = undefined;
        if (targetMap.width && mapGrid.size) {
            gWidth = Math.ceil(targetMap.width / mapGrid.size);
        }
        if (targetMap.height && mapGrid.size) {
            gHeight = Math.ceil(targetMap.height / mapGrid.size);
        }

        const mapAssetId = `asset_${Date.now()}_map`;
        const initialTokens = {};
        if (mapUrl) {
            initialTokens[mapAssetId] = {
                id: mapAssetId,
                name: `${mapTitle} (Artwork)`,
                x: 0,
                y: 0,
                layer: 'map',
                isAsset: true,
                isBackground: true,
                locked: true,
                img: mapUrl,
                pixelWidth: targetMap.width || (gWidth ? gWidth * mapGrid.size : 2000),
                pixelHeight: targetMap.height || (gHeight ? gHeight * mapGrid.size : 1500),
                size: 1,
                zIndex: 0,
                isPlayer: false
            };
        }

        return {
            name: mapTitle,
            folder: adv.name || adventureId || '',
            mapImage: mapUrl, // Dual-guarantee authoritative background anchor!
            thumbnail: thumbUrl,
            gridWidth: gWidth || 40,
            gridHeight: gHeight || 30,
            grid: mapGrid,
            walls: walls,
            notes: notes,
            tokens: initialTokens,
            shapes: {},
            lights: []
        };
    }

    function pushStateUpdate() {
        if (vtt.socket && vtt.campaignState) {
            vtt.socket.emit('handouts:update', { handouts: vtt.campaignState.handouts || [] });
        }
    }

    function emitForceShowHandout(id) {
        if (vtt.socket) {
            vtt.socket.emit('handouts:force_show', { id });
        }
    }

    function emitSplashShow(payload) {
        if (vtt.socket) {
            vtt.socket.emit('splash:show', payload);
        }
    }

    const spawnMonsterAtCoords = (m, x, y) => spawnMonsterAtCenter(m, null, null, null, null, x, y);
    const spawnCustomNpcAtCoords = (n, x, y) => spawnCustomNpcAtCenter(n, x, y);
    const spawnCharacterAtCoords = (c, x, y) => spawnCharacterAtCenter(c, x, y);
    const spawnAssetAtCoords = (a, x, y) => spawnAssetAtCenter(a, x, y);

    function initTokenDropSettingsModal() {
        const modal = document.getElementById('modal-token-drop-settings');
        if (!modal || typeof modal.querySelectorAll !== 'function') return;

        const btnBestiary = document.getElementById('btn-bestiary-token-settings');
        const btnCustomNpc = document.getElementById('btn-custom-npc-token-settings');
        const btnCompanion = document.getElementById('btn-companion-token-settings');

        const btnClose = document.getElementById('btn-close-token-drop-settings');
        const btnCancel = document.getElementById('btn-cancel-token-drop-settings');
        const btnSave = document.getElementById('btn-save-token-drop-settings');
        const btnReset = document.getElementById('btn-reset-token-drop-settings');

        const tabBtns = modal.querySelectorAll('.token-drop-tab-btn');
        const panels = modal.querySelectorAll('.token-drop-panel');

        function switchTab(section) {
            tabBtns.forEach((btn) => {
                const isActive = btn.dataset.tab === section;
                btn.classList.toggle('active', isActive);
                btn.style.borderBottom = isActive ? '2px solid var(--color-gold-base)' : '2px solid transparent';
                btn.style.color = isActive ? 'var(--color-text-primary)' : 'var(--color-text-secondary)';
            });
            panels.forEach((p) => {
                const isActive = p.dataset.panel === section;
                p.classList.toggle('vtt-hidden', !isActive);
            });
        }

        function syncUIFromConfig(config) {
            ['bestiary', 'customNpc', 'companion'].forEach((sec) => {
                const secConf = (config && config[sec]) || DEFAULT_TOKEN_DROP_CONFIG[sec];

                const hpModeEl = document.getElementById(`td-${sec}-hp-mode`);
                if (hpModeEl) hpModeEl.value = secConf.hpMode || 'average';

                const hpChatEl = document.getElementById(`td-${sec}-hp-chat`);
                if (hpChatEl) hpChatEl.checked = !!secConf.showHpRollInChat;

                const sensesEl = document.getElementById(`td-${sec}-import-senses`);
                if (sensesEl) sensesEl.checked = secConf.importSenses !== false;

                const autonumberEl = document.getElementById(`td-${sec}-autonumber`);
                if (autonumberEl) autonumberEl.checked = !!secConf.autoNumberDuplicates;

                const hiddenEl = document.getElementById(`td-${sec}-hidden`);
                if (hiddenEl) hiddenEl.checked = !!secConf.defaultHidden;

                const autoInitEl = document.getElementById(`td-${sec}-auto-init`);
                const initWrapEl = document.getElementById(`td-${sec}-init-trigger-wrap`);
                if (autoInitEl) {
                    autoInitEl.checked = !!secConf.autoRollInitiative;
                    if (initWrapEl) initWrapEl.style.display = autoInitEl.checked ? 'block' : 'none';
                }

                const initTriggerEl = document.getElementById(`td-${sec}-init-trigger`);
                if (initTriggerEl) initTriggerEl.value = secConf.initiativeTrigger || 'combat_active';

                const dispositionEl = document.getElementById(`td-${sec}-disposition`);
                const customWrapEl = document.getElementById(`td-${sec}-custom-color-wrap`);
                if (dispositionEl) {
                    dispositionEl.value = secConf.dispositionRing || 'none';
                    if (customWrapEl) customWrapEl.style.display = dispositionEl.value === 'custom' ? 'flex' : 'none';
                }

                const customColorEl = document.getElementById(`td-${sec}-custom-color`);
                if (customColorEl && secConf.customRingColor) {
                    customColorEl.value = secConf.customRingColor;
                }
            });
        }

        function openModal(defaultSection = 'bestiary') {
            const currentConfig = getTokenDropConfig(null, vtt);
            syncUIFromConfig(currentConfig);
            switchTab(defaultSection);
            modal.classList.remove('vtt-hidden');
        }

        function closeModal() {
            modal.classList.add('vtt-hidden');
        }

        // Attach openers
        if (btnBestiary) btnBestiary.addEventListener('click', () => openModal('bestiary'));
        if (btnCustomNpc) btnCustomNpc.addEventListener('click', () => openModal('customNpc'));
        if (btnCompanion) btnCompanion.addEventListener('click', () => openModal('companion'));

        // Attach tab switches
        tabBtns.forEach((btn) => {
            btn.addEventListener('click', () => {
                switchTab(btn.dataset.tab);
            });
        });

        // Dynamic change toggles
        ['bestiary', 'customNpc', 'companion'].forEach((sec) => {
            const autoInitEl = document.getElementById(`td-${sec}-auto-init`);
            const initWrapEl = document.getElementById(`td-${sec}-init-trigger-wrap`);
            if (autoInitEl && initWrapEl) {
                autoInitEl.addEventListener('change', () => {
                    initWrapEl.style.display = autoInitEl.checked ? 'block' : 'none';
                });
            }

            const dispositionEl = document.getElementById(`td-${sec}-disposition`);
            const customWrapEl = document.getElementById(`td-${sec}-custom-color-wrap`);
            if (dispositionEl && customWrapEl) {
                dispositionEl.addEventListener('change', () => {
                    customWrapEl.style.display = dispositionEl.value === 'custom' ? 'flex' : 'none';
                });
            }
        });

        // Save
        if (btnSave) {
            btnSave.addEventListener('click', () => {
                const newConfig = {
                    bestiary: {},
                    customNpc: {},
                    companion: {}
                };

                ['bestiary', 'customNpc', 'companion'].forEach((sec) => {
                    const hpModeEl = document.getElementById(`td-${sec}-hp-mode`);
                    const hpChatEl = document.getElementById(`td-${sec}-hp-chat`);
                    const sensesEl = document.getElementById(`td-${sec}-import-senses`);
                    const autonumberEl = document.getElementById(`td-${sec}-autonumber`);
                    const hiddenEl = document.getElementById(`td-${sec}-hidden`);
                    const autoInitEl = document.getElementById(`td-${sec}-auto-init`);
                    const initTriggerEl = document.getElementById(`td-${sec}-init-trigger`);
                    const dispositionEl = document.getElementById(`td-${sec}-disposition`);
                    const customColorEl = document.getElementById(`td-${sec}-custom-color`);

                    newConfig[sec] = {
                        hpMode: hpModeEl ? hpModeEl.value : 'average',
                        showHpRollInChat: hpChatEl ? hpChatEl.checked : false,
                        importSenses: sensesEl ? sensesEl.checked : true,
                        autoNumberDuplicates: autonumberEl ? autonumberEl.checked : false,
                        defaultHidden: hiddenEl ? hiddenEl.checked : false,
                        autoRollInitiative: autoInitEl ? autoInitEl.checked : false,
                        initiativeTrigger: initTriggerEl ? initTriggerEl.value : 'combat_active',
                        dispositionRing: dispositionEl ? dispositionEl.value : 'none',
                        customRingColor: customColorEl ? customColorEl.value : '#ef4444'
                    };
                });

                saveTokenDropConfig(newConfig, vtt);
                closeModal();
                if (window.VTT?.toast) {
                    window.VTT.toast('Token drop settings saved');
                }
            });
        }

        // Reset
        if (btnReset) {
            btnReset.addEventListener('click', () => {
                if (confirm('Reset token drop customization settings to defaults?')) {
                    syncUIFromConfig(DEFAULT_TOKEN_DROP_CONFIG);
                    saveTokenDropConfig(DEFAULT_TOKEN_DROP_CONFIG, vtt);
                    if (window.VTT?.toast) {
                        window.VTT.toast('Token drop settings reset to defaults');
                    }
                }
            });
        }

        // Close/Cancel
        if (btnClose) btnClose.addEventListener('click', closeModal);
        if (btnCancel) btnCancel.addEventListener('click', closeModal);
    }

    initTokenDropSettingsModal();

    // Lazy-load bestiary catalog when the Library tab or Token Drop modal is opened
    const lazyLoadBestiaryOnOpen = () => {
        if (!Array.isArray(monsters) || monsters.length === 0) {
            loadBestiaryData();
        }
    };
    document.querySelector('[data-tab="tab-library"]')?.addEventListener('click', lazyLoadBestiaryOnOpen);
    document.getElementById('btn-token-drop')?.addEventListener('click', lazyLoadBestiaryOnOpen);
    document
        .querySelector('.token-drop-tab-btn[data-tab="bestiary"]')
        ?.addEventListener('click', lazyLoadBestiaryOnOpen);

    window.VTT = window.VTT || {};
    window.VTT.initTokenDropSettingsModal = initTokenDropSettingsModal;
    window.VTT.getTokenDropConfig = (sec) => getTokenDropConfig(sec, vtt);
    window.VTT.saveTokenDropConfig = (cfg) => saveTokenDropConfig(cfg, vtt);
    window.VTT.spawnMonsterAtCenter = spawnMonsterAtCenter;
    window.VTT.spawnCustomNpcAtCenter = spawnCustomNpcAtCenter;
    window.VTT.spawnCharacterAtCenter = spawnCharacterAtCenter;
    window.VTT.spawnAssetAtCenter = spawnAssetAtCenter;
    window.VTT.spawnMonsterAtCoords = spawnMonsterAtCoords;
    window.VTT.spawnCustomNpcAtCoords = spawnCustomNpcAtCoords;
    window.VTT.spawnCharacterAtCoords = spawnCharacterAtCoords;
    window.VTT.spawnAssetAtCoords = spawnAssetAtCoords;

    return {
        loadBestiaryData,
        renderCustomNpcList,
        pushStateUpdate,
        emitForceShowHandout,
        emitSplashShow,
        load5eToolsMapCatalog,
        import5etoolsMap,
        loadAdventureData,
        resolveNoteContent,
        resolveMediaUrl,
        spawnMonsterAtCenter,
        spawnCustomNpcAtCenter,
        spawnCharacterAtCenter,
        spawnAssetAtCenter,
        spawnMonsterAtCoords,
        spawnCustomNpcAtCoords,
        spawnCharacterAtCoords,
        spawnAssetAtCoords
    };
}
