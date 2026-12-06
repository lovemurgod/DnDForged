/**
 * Shared 5eTools Bestiary _copy resolver & monster/source normalizer.
 * Works in both Node ESM (server/electron/tests) and Browser ESM (vtt-static-shim).
 */

const SIZE_MAP = {
    T: 'Tiny',
    S: 'Small',
    M: 'Medium',
    L: 'Large',
    H: 'Huge',
    G: 'Gargantuan',
    C: 'Colossal',
    V: 'Varies'
};

const EDITION_2024_SOURCES = new Set(['XPHB', 'XMM', 'XDMG', 'FRHOF', 'FRAIF', 'EFA', 'ABH', 'LFL']);

const ENTITY_ARRAY_KEYS = [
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
    'adventureData',
    'table',
    'entries',
    'items'
];

/**
 * Detect the canonical 5eTools source code from raw JSON metadata or entries.
 * Falls back to fallbackFileName only when metadata and entries lack a source.
 * @param {any} rawJson
 * @param {string} [fallbackFileName='']
 * @returns {string}
 */
export function detect5etoolsSourceCode(rawJson, fallbackFileName = '') {
    if (rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson)) {
        const metaSrc = rawJson._meta?.sources?.[0]?.json || rawJson._meta?.sources?.[0]?.abbreviation;
        if (typeof metaSrc === 'string' && metaSrc.trim()) {
            return metaSrc.trim();
        }
        const otherSources = rawJson._meta?.otherSources;
        if (otherSources && typeof otherSources === 'object') {
            for (const catMap of Object.values(otherSources)) {
                if (catMap && typeof catMap === 'object') {
                    for (const val of Object.values(catMap)) {
                        if (typeof val === 'string' && val.trim()) {
                            return val.trim();
                        }
                    }
                }
            }
        }
        if (typeof rawJson.source === 'string' && rawJson.source.trim()) {
            return rawJson.source.trim();
        }
        for (const key of ENTITY_ARRAY_KEYS) {
            const arr = rawJson[key];
            if (
                Array.isArray(arr) &&
                arr.length > 0 &&
                arr[0] &&
                typeof arr[0].source === 'string' &&
                arr[0].source.trim()
            ) {
                return arr[0].source.trim();
            }
        }
    } else if (Array.isArray(rawJson) && rawJson.length > 0 && rawJson[0]?.source) {
        return String(rawJson[0].source).trim();
    }

    return String(fallbackFileName || '')
        .replace(/\.json$/i, '')
        .trim();
}

function cleanTags(text) {
    if (!text || typeof text !== 'string') return '';
    return text
        .replace(/\{@5etools\s+([^}|]+)(?:\|[^}]*)?\}/gi, '$1')
        .replace(/\{@link\s+([^}|]+)(?:\|[^}]*)?\}/gi, '$1')
        .replace(/\{@b\s+([^}]+)\}/gi, '<strong>$1</strong>')
        .replace(/\{@i\s+([^}]+)\}/gi, '<em>$1</em>')
        .replace(/\{@u\s+([^}]+)\}/gi, '<u>$1</u>')
        .replace(/\{@s\s+([^}]+)\}/gi, '<s>$1</s>')
        .replace(/\{@atk\s+mw\}/gi, '<em>Melee Weapon Attack:</em>')
        .replace(/\{@atk\s+rw\}/gi, '<em>Ranged Weapon Attack:</em>')
        .replace(/\{@atk\s+mw,rw\}/gi, '<em>Melee or Ranged Weapon Attack:</em>')
        .replace(/\{@atk\s+ms\}/gi, '<em>Melee Spell Attack:</em>')
        .replace(/\{@atk\s+rs\}/gi, '<em>Ranged Spell Attack:</em>')
        .replace(/\{@atk\s+ms,rs\}/gi, '<em>Melee or Ranged Spell Attack:</em>')
        .replace(/\{@hit\s+([^}]+)\}/gi, '+$1')
        .replace(/\{@h\}/gi, '<em>Hit:</em> ')
        .replace(/\{@dc\s+([^}]+)\}/gi, 'DC $1')
        .replace(/\{@recharge(?:\s+([^}]+))?\}/gi, (_, n) => (n ? `(Recharge ${n}–6)` : '(Recharge 6)'))
        .replace(/\{@(?:dice|damage|d20)\s+([^}|]+)(?:\|[^}]*)?\}/gi, '$1')
        .replace(/\{@[a-zA-Z0-9_-]+\s+([^}|]+)(?:\|[^}]*)?\}/g, '$1');
}

function flattenEntriesToText(entries) {
    if (!entries) return '';
    if (typeof entries === 'string') return entries;
    if (Array.isArray(entries)) return entries.map(flattenEntriesToText).filter(Boolean).join('\n');
    if (typeof entries === 'object') {
        const parts = [];
        if (entries.name) parts.push(`${entries.name}.`);
        if (entries.entries) parts.push(flattenEntriesToText(entries.entries));
        if (entries.items) parts.push(flattenEntriesToText(entries.items));
        if (entries.entry) parts.push(flattenEntriesToText(entries.entry));
        return parts.join(' ');
    }
    return String(entries);
}

function crToNumber(crStr) {
    if (crStr === undefined || crStr === null) return 0;
    const s = String(typeof crStr === 'object' ? crStr.cr || '0' : crStr).trim();
    if (s === '1/8') return 0.125;
    if (s === '1/4') return 0.25;
    if (s === '1/2') return 0.5;
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : 0;
}

function crToPb(crStr) {
    const n = crToNumber(crStr);
    if (n < 5) return 2;
    return Math.floor((n - 1) / 4) + 2;
}

function deepReplaceString(obj, regex, replacement) {
    if (!obj) return;
    if (Array.isArray(obj)) {
        for (let i = 0; i < obj.length; i++) {
            if (typeof obj[i] === 'string') {
                obj[i] = obj[i].replace(regex, replacement);
            } else if (typeof obj[i] === 'object') {
                deepReplaceString(obj[i], regex, replacement);
            }
        }
    } else if (typeof obj === 'object') {
        for (const k of Object.keys(obj)) {
            if (typeof obj[k] === 'string') {
                obj[k] = obj[k].replace(regex, replacement);
            } else if (typeof obj[k] === 'object') {
                deepReplaceString(obj[k], regex, replacement);
            }
        }
    }
}

/**
 * Apply 5eTools _copy._mod directives to a cloned parent object.
 * @param {object} target
 * @param {object} mod
 */
export function applyCopyMod(target, mod) {
    if (!mod || typeof mod !== 'object') return;
    for (const propKey of Object.keys(mod)) {
        const modDirectives = Array.isArray(mod[propKey]) ? mod[propKey] : [mod[propKey]];
        if (propKey === '*') {
            for (const d of modDirectives) {
                if (d && d.mode === 'replaceTxt' && d.replace && d.with !== undefined) {
                    const regex = new RegExp(d.replace, d.flags || 'g');
                    deepReplaceString(target, regex, d.with);
                }
            }
            continue;
        }
        for (const d of modDirectives) {
            if (!d) continue;
            const mode = d.mode;
            const items = d.items ? (Array.isArray(d.items) ? d.items : [d.items]) : [];

            if (mode === 'replaceArr' || mode === 'replaceOrAppendArr') {
                if (!Array.isArray(target[propKey])) target[propKey] = [];
                const arr = target[propKey];
                let idx = -1;
                if (d.replace) {
                    if (typeof d.replace === 'object' && d.replace.regex) {
                        const re = new RegExp(d.replace.regex, d.replace.flags || '');
                        idx = arr.findIndex((it) =>
                            it?.name ? re.test(it.name) : typeof it === 'string' ? re.test(it) : false
                        );
                    } else if (typeof d.replace === 'object' && d.replace.index != null) {
                        idx = d.replace.index;
                    } else {
                        const matchName = typeof d.replace === 'string' ? d.replace.toLowerCase() : '';
                        idx = arr.findIndex(
                            (it) => (it?.name && it.name.toLowerCase() === matchName) || it === d.replace
                        );
                    }
                }
                if (idx !== -1) arr.splice(idx, 1, ...items);
                else arr.push(...items);
            } else if (mode === 'appendArr' || mode === 'appendIfNotExistsArr') {
                if (!Array.isArray(target[propKey])) target[propKey] = [];
                if (mode === 'appendIfNotExistsArr') {
                    items.forEach((it) => {
                        const exists = target[propKey].some((x) =>
                            x?.name && it?.name
                                ? x.name.toLowerCase() === it.name.toLowerCase()
                                : JSON.stringify(x) === JSON.stringify(it)
                        );
                        if (!exists) target[propKey].push(it);
                    });
                } else {
                    target[propKey].push(...items);
                }
            } else if (mode === 'prependArr') {
                if (!Array.isArray(target[propKey])) target[propKey] = [];
                target[propKey].unshift(...items);
            } else if (mode === 'insertArr') {
                if (!Array.isArray(target[propKey])) target[propKey] = [];
                const insIdx = d.index !== undefined && d.index >= 0 ? d.index : target[propKey].length;
                target[propKey].splice(insIdx, 0, ...items);
            } else if (mode === 'removeArr') {
                if (Array.isArray(target[propKey])) {
                    if (d.names) {
                        const names = Array.isArray(d.names)
                            ? d.names.map((n) => String(n).toLowerCase())
                            : [String(d.names).toLowerCase()];
                        target[propKey] = target[propKey].filter(
                            (it) => !it?.name || !names.includes(it.name.toLowerCase())
                        );
                    } else if (d.items) {
                        const remItems = Array.isArray(d.items) ? d.items : [d.items];
                        target[propKey] = target[propKey].filter((it) => !remItems.includes(it));
                    }
                }
            } else if (mode === 'replaceTxt') {
                if (target[propKey] && d.replace && d.with !== undefined) {
                    const regex = new RegExp(d.replace, d.flags || 'g');
                    deepReplaceString(target[propKey], regex, d.with);
                }
            } else if (mode === 'replaceName') {
                if (Array.isArray(target[propKey]) && d.replace && d.with) {
                    const it = target[propKey].find((x) => x?.name === d.replace);
                    if (it) it.name = d.with;
                }
            } else if (mode === 'setProp') {
                if (d.value !== undefined) {
                    target[propKey] = d.value;
                }
            } else if (mode === 'addSkills' || mode === 'addAllSkills') {
                if (!target.skill) target.skill = {};
                if (d.skills) Object.assign(target.skill, d.skills);
            } else if (mode === 'addSaves' || mode === 'addAllSaves') {
                if (!target.save) target.save = {};
                if (d.saves) Object.assign(target.save, d.saves);
            }
        }
    }
}

function normalizeDefenseList(arr) {
    if (!arr) return [];
    if (typeof arr === 'string') return [arr.toLowerCase().trim()];
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const item of arr) {
        if (typeof item === 'string') {
            out.push(item.toLowerCase().trim());
        } else if (item && typeof item === 'object') {
            if (Array.isArray(item.resist)) out.push(...normalizeDefenseList(item.resist));
            else if (Array.isArray(item.immune)) out.push(...normalizeDefenseList(item.immune));
            else if (Array.isArray(item.vulnerable)) out.push(...normalizeDefenseList(item.vulnerable));
            else if (Array.isArray(item.types)) out.push(...normalizeDefenseList(item.types));
            else if (item.special) out.push(String(item.special));
        }
    }
    return Array.from(new Set(out));
}

function normalizeAbilityEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const rawName = entry.name ? cleanTags(String(entry.name)) : 'Trait';
    const rawEntries = entry.entries || (entry.entry ? [entry.entry] : []);
    const text = cleanTags(flattenEntriesToText(rawEntries));
    const descriptionHtml = Array.isArray(rawEntries)
        ? rawEntries.map((e) => `<p>${cleanTags(typeof e === 'string' ? e : flattenEntriesToText(e))}</p>`).join('')
        : text
          ? `<p>${text}</p>`
          : '';
    return {
        name: rawName,
        text,
        descriptionHtml,
        entries: rawEntries
    };
}

function parseSpeedVal(val, defaultVal = 0) {
    if (val === undefined || val === null || val === false) return defaultVal;
    if (typeof val === 'number') return val;
    if (typeof val === 'object' && val !== null) {
        if (typeof val.number === 'number') return val.number;
        if (val.number !== undefined) {
            const p = parseInt(val.number, 10);
            return !Number.isNaN(p) ? p : defaultVal;
        }
    }
    const parsed = parseInt(val, 10);
    return !Number.isNaN(parsed) ? parsed : defaultVal;
}

/**
 * Normalize a single monster (already _copy-resolved or standalone) into ForgeDVTT schema.
 * If the monster is already in normalized ForgeDVTT format, preserves normalized fields safely.
 * @param {object} m
 * @param {string} [fallbackSource='CUSTOM']
 * @returns {object}
 */
export function normalizeMonster(m, fallbackSource = 'CUSTOM') {
    if (!m || typeof m !== 'object') return m;

    const name = String(m.name || 'Unnamed Creature').trim();
    const source = String(m.source || fallbackSource).trim();
    const srcUpper = source.toUpperCase();
    const is2024Src =
        EDITION_2024_SOURCES.has(srcUpper) ||
        srcUpper.startsWith('XUA') ||
        (srcUpper.startsWith('UA') && /202[4-9]/.test(srcUpper)) ||
        m.edition === 'one' ||
        m.edition === '2024' ||
        Boolean(m.srd52 || m.basicRules2024);
    const edition = is2024Src ? '2024' : '2014';
    const id = m.id || `creature_${name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${source.toLowerCase()}`;

    const crStr = m.cr !== undefined ? (typeof m.cr === 'object' ? m.cr.cr || '0' : String(m.cr)) : '0';
    const crNumeric = m.crNumeric !== undefined ? m.crNumeric : crToNumber(crStr);
    const proficiencyBonus = m.proficiencyBonus || crToPb(crStr);

    const rawSize = m.sizeCategory || (Array.isArray(m.size) ? m.size[0] : m.size) || 'M';
    const sizeCategory = String(rawSize).charAt(0).toUpperCase();
    const size =
        typeof m.size === 'string' && SIZE_MAP[sizeCategory]
            ? SIZE_MAP[sizeCategory]
            : SIZE_MAP[sizeCategory] || 'Medium';

    let typeStr = 'Humanoid';
    let subtype = typeof m.subtype === 'string' ? m.subtype : '';
    if (typeof m.type === 'string' && m.type.trim()) {
        typeStr = m.type.trim();
    } else if (typeof m.type === 'object' && m.type !== null) {
        if (typeof m.type.type === 'string') typeStr = m.type.type;
        else if (Array.isArray(m.type.choose)) typeStr = m.type.choose.join(' or ');
        if (Array.isArray(m.type.tags)) {
            subtype = m.type.tags
                .map((t) => (typeof t === 'string' ? t : t?.tag || ''))
                .filter(Boolean)
                .join(', ');
        }
    }
    typeStr = typeStr.charAt(0).toUpperCase() + typeStr.slice(1);

    let alignment = 'Unaligned';
    if (typeof m.alignment === 'string' && m.alignment.trim()) {
        alignment = m.alignment.trim();
    } else if (Array.isArray(m.alignment)) {
        alignment = m.alignment
            .map((a) => (typeof a === 'string' ? a : Array.isArray(a?.alignment) ? a.alignment.join(' ') : 'Unaligned'))
            .join(' ');
    }

    let primaryAc = 10;
    let acCondition = typeof m.acCondition === 'string' ? m.acCondition : '';
    const acList = Array.isArray(m.acList) ? m.acList : [];
    if (typeof m.ac === 'number') {
        primaryAc = m.ac;
        if (!acList.length) acList.push({ value: m.ac, condition: null });
    } else if (Array.isArray(m.ac)) {
        m.ac.forEach((acItem, idx) => {
            if (typeof acItem === 'number') {
                if (idx === 0) primaryAc = acItem;
                acList.push({ value: acItem, condition: null });
            } else if (acItem && typeof acItem === 'object') {
                const val = acItem.ac || acItem.value || 10;
                if (idx === 0) {
                    primaryAc = val;
                    acCondition = acItem.condition || '';
                }
                acList.push({ value: val, condition: acItem.condition || null });
            }
        });
    }

    let hpAvg = 10;
    let hpFormula = m.hpFormula || '2d8 + 2';
    if (typeof m.hp === 'number') {
        hpAvg = m.hp;
        if (!m.hpFormula) hpFormula = String(m.hp);
    } else if (m.hp && typeof m.hp === 'object') {
        hpAvg = m.hp.average || 10;
        hpFormula = m.hp.formula || String(hpAvg);
    }

    const speedObj =
        m.speed && typeof m.speed === 'object' && typeof m.speed.walk === 'number'
            ? { walk: 30, fly: 0, swim: 0, climb: 0, burrow: 0, canHover: false, ...m.speed }
            : { walk: 30, fly: 0, swim: 0, climb: 0, burrow: 0, canHover: false };
    if (m.speed && typeof m.speed === 'number') {
        speedObj.walk = m.speed;
    } else if (m.speed && typeof m.speed === 'object' && typeof m.speed.walk !== 'number') {
        speedObj.walk =
            m.speed.walk !== undefined
                ? parseSpeedVal(m.speed.walk, 0)
                : m.speed.fly || m.speed.swim || m.speed.burrow || m.speed.climb
                  ? 0
                  : 30;
        if (m.speed.fly !== undefined) speedObj.fly = parseSpeedVal(m.speed.fly, 0);
        if (m.speed.swim !== undefined) speedObj.swim = parseSpeedVal(m.speed.swim, 0);
        if (m.speed.climb !== undefined) speedObj.climb = parseSpeedVal(m.speed.climb, 0);
        if (m.speed.burrow !== undefined) speedObj.burrow = parseSpeedVal(m.speed.burrow, 0);
        if (m.speed.canHover || (typeof m.speed.fly === 'object' && m.speed.fly?.condition?.includes('hover'))) {
            speedObj.canHover = true;
        }
    }

    const getAb = (score) => {
        if (score && typeof score === 'object' && typeof score.score === 'number') return score;
        const sc = typeof score === 'number' ? score : 10;
        return { score: sc, mod: Math.floor((sc - 10) / 2) };
    };
    const abilities = {
        str: getAb(m.abilities?.str ?? m.str),
        dex: getAb(m.abilities?.dex ?? m.dex),
        con: getAb(m.abilities?.con ?? m.con),
        int: getAb(m.abilities?.int ?? m.int),
        wis: getAb(m.abilities?.wis ?? m.wis),
        cha: getAb(m.abilities?.cha ?? m.cha)
    };

    const traits = Array.isArray(m.traits) ? m.traits : (m.trait || []).map(normalizeAbilityEntry).filter(Boolean);
    const actions = Array.isArray(m.actions) ? m.actions : (m.action || []).map(normalizeAbilityEntry).filter(Boolean);
    const bonusActions = Array.isArray(m.bonusActions)
        ? m.bonusActions
        : (m.bonus || []).map(normalizeAbilityEntry).filter(Boolean);
    const reactions = Array.isArray(m.reactions)
        ? m.reactions
        : (m.reaction || []).map(normalizeAbilityEntry).filter(Boolean);
    const legendaryActions =
        m.legendaryActions && typeof m.legendaryActions === 'object' && Array.isArray(m.legendaryActions.entries)
            ? m.legendaryActions
            : {
                  count: m.legendary ? m.legendaryActions || 3 : 0,
                  description: m.legendaryHeader
                      ? cleanTags(flattenEntriesToText(m.legendaryHeader))
                      : 'The creature can take 3 legendary actions, choosing from the options below.',
                  entries: (m.legendary || []).map(normalizeAbilityEntry).filter(Boolean)
              };

    const resist = Array.isArray(m.resist) ? m.resist : normalizeDefenseList(m.resist);
    const immune = Array.isArray(m.immune) ? m.immune : normalizeDefenseList(m.immune);
    const vulnerable = Array.isArray(m.vulnerable) ? m.vulnerable : normalizeDefenseList(m.vulnerable);
    const resistances = Array.isArray(m.resistances) ? m.resistances : normalizeDefenseList(m.resist);
    const immunities = Array.isArray(m.immunities) ? m.immunities : normalizeDefenseList(m.immune);
    const vulnerabilities = Array.isArray(m.vulnerabilities) ? m.vulnerabilities : normalizeDefenseList(m.vulnerable);

    const tokenCleanName = name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/Æ/g, 'AE')
        .replace(/æ/g, 'ae')
        .replace(/[<>:"/\\|?*]/g, '')
        .trim();
    const tokenImg = m.tokenImg || m.tokenUrl || `img/bestiary/tokens/${source}/${tokenCleanName}.webp`;

    const passive = m.passive || 10 + abilities.wis.mod;
    const sensesObj =
        m.senses && typeof m.senses === 'object' && !Array.isArray(m.senses)
            ? m.senses
            : {
                  passivePerception: passive,
                  sensesString: Array.isArray(m.senses) ? m.senses.join(', ') : m.senses ? String(m.senses) : ''
              };
    const languages = Array.isArray(m.languages) ? m.languages : m.languages ? [String(m.languages)] : [];
    const environment = Array.isArray(m.environment) ? m.environment : m.environment ? [String(m.environment)] : [];
    const movementTypes = Array.isArray(m.movementTypes)
        ? m.movementTypes
        : Object.keys(speedObj).filter((k) => k !== 'canHover' && speedObj[k] > 0);

    return {
        ...m,
        id,
        name,
        source,
        edition,
        cr: crStr,
        crNumeric,
        size,
        sizeCategory,
        type: typeStr,
        subtype,
        alignment,
        ac: primaryAc,
        acList,
        acCondition,
        hp: hpAvg,
        hpFormula,
        str: abilities.str.score,
        dex: abilities.dex.score,
        con: abilities.con.score,
        int: abilities.int.score,
        wis: abilities.wis.score,
        cha: abilities.cha.score,
        abilities,
        speed: speedObj,
        proficiencyBonus,
        save: m.save || m.saves || {},
        saves: m.saves || m.save || {},
        skill: m.skill || m.skills || {},
        skills: m.skills || m.skill || {},
        resist,
        immune,
        vulnerable,
        resistances,
        immunities,
        vulnerabilities,
        passive,
        senses: sensesObj,
        languages,
        environment,
        movementTypes,
        hasSpellcasting: Boolean(m.hasSpellcasting || (Array.isArray(m.spellcasting) && m.spellcasting.length > 0)),
        spellcasting: Array.isArray(m.spellcasting) ? m.spellcasting : [],
        traits,
        actions,
        bonusActions,
        reactions,
        legendaryActions,
        hasToken: m.hasToken !== undefined ? m.hasToken : true,
        tokenUrl: m.tokenUrl || tokenImg,
        tokenImg
    };
}

/**
 * Convert a normalized (or partially normalized) parent entry back into a raw-compatible
 * base object when resolving _copy against an already-normalized catalog entry.
 */
function ensureCopyableParent(parent) {
    if (!parent || typeof parent !== 'object') return null;
    const clone = JSON.parse(JSON.stringify(parent));
    if (clone.hp !== undefined && typeof clone.hp === 'number') {
        clone.hp = { average: clone.hp, formula: clone.hpFormula || String(clone.hp) };
    }
    if (clone.ac !== undefined && typeof clone.ac === 'number') {
        clone.ac =
            Array.isArray(clone.acList) && clone.acList.length
                ? clone.acList.map((a) => ({ ac: a.value, ...(a.condition ? { condition: a.condition } : {}) }))
                : [clone.ac];
    }
    if (clone.sizeCategory && typeof clone.size === 'string' && clone.size.length > 1) {
        clone.size = [clone.sizeCategory];
    }
    if (typeof clone.type === 'string' && clone.subtype) {
        clone.type = {
            type: clone.type.toLowerCase(),
            tags: clone.subtype
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
        };
    }
    if (!Array.isArray(clone.trait) && Array.isArray(clone.traits)) {
        clone.trait = clone.traits.map((t) => ({ name: t.name, entries: t.entries || (t.text ? [t.text] : []) }));
    }
    if (!Array.isArray(clone.action) && Array.isArray(clone.actions)) {
        clone.action = clone.actions.map((a) => ({ name: a.name, entries: a.entries || (a.text ? [a.text] : []) }));
    }
    if (!Array.isArray(clone.bonus) && Array.isArray(clone.bonusActions)) {
        clone.bonus = clone.bonusActions.map((b) => ({ name: b.name, entries: b.entries || (b.text ? [b.text] : []) }));
    }
    if (!Array.isArray(clone.reaction) && Array.isArray(clone.reactions)) {
        clone.reaction = clone.reactions.map((r) => ({ name: r.name, entries: r.entries || (r.text ? [r.text] : []) }));
    }
    if (!Array.isArray(clone.legendary) && Array.isArray(clone.legendaryActions?.entries)) {
        clone.legendary = clone.legendaryActions.entries.map((l) => ({
            name: l.name,
            entries: l.entries || (l.text ? [l.text] : [])
        }));
    }
    return clone;
}

/**
 * Resolve _copy references across a list of raw monsters and normalize them.
 * @param {Array<object>} rawMonsters
 * @param {string} [fallbackSource='CUSTOM']
 * @param {(name: string, source: string) => Promise<object|null>|object|null} [externalLookupFn]
 * @returns {Promise<Array<object>>}
 */
export async function normalizeMonsterList(rawMonsters, fallbackSource = 'CUSTOM', externalLookupFn = null) {
    if (!Array.isArray(rawMonsters)) return [];

    const localMap = new Map();
    for (const m of rawMonsters) {
        if (!m || typeof m !== 'object' || !m.name) continue;
        const src = String(m.source || fallbackSource).toLowerCase();
        localMap.set(`${String(m.name).toLowerCase()}|${src}`, m);
    }

    async function resolveEntry(m, depth = 0) {
        if (!m || !m._copy || depth > 10) return m;
        const parentName = String(m._copy.name || '').toLowerCase();
        const parentSource = String(m._copy.source || 'MM').toLowerCase();
        const parentKey = `${parentName}|${parentSource}`;

        let parent = localMap.get(parentKey);
        if (!parent && typeof externalLookupFn === 'function') {
            parent = await externalLookupFn(m._copy.name || '', m._copy.source || 'MM');
        }
        if (!parent) {
            for (const [k, v] of localMap.entries()) {
                if (k.startsWith(`${parentName}|`)) {
                    parent = v;
                    break;
                }
            }
        }

        if (parent) {
            if (parent._copy) {
                parent = await resolveEntry(parent, depth + 1);
            }
            const merged = ensureCopyableParent(parent) || JSON.parse(JSON.stringify(parent));
            if (m._copy && m._copy._mod) {
                applyCopyMod(merged, m._copy._mod);
            }
            if (m._mod) {
                applyCopyMod(merged, m._mod);
            }
            for (const prop of Object.keys(m)) {
                if (prop !== '_copy' && prop !== '_mod') {
                    merged[prop] = m[prop];
                }
            }
            delete merged._copy;
            delete merged._mod;
            delete merged.id;
            return merged;
        }

        const copyLess = { ...m };
        delete copyLess._copy;
        return copyLess;
    }

    const out = [];
    for (const raw of rawMonsters) {
        if (!raw || typeof raw !== 'object') continue;
        const resolved = raw._copy ? await resolveEntry(raw, 0) : raw;
        out.push(normalizeMonster(resolved, fallbackSource));
    }
    return out;
}

/**
 * Extract unique relative `img/...` paths referenced by a raw 5eTools JSON (adventures or bestiaries).
 * @param {any} rawJson
 * @param {string} [fallbackSource='']
 * @returns {string[]}
 */
export function extractReferencedImagePaths(rawJson, fallbackSource = '') {
    const paths = new Set();
    if (!rawJson || typeof rawJson !== 'object') return [];

    // 1. Bestiary creature tokens
    const monsters = Array.isArray(rawJson) ? rawJson : Array.isArray(rawJson.monster) ? rawJson.monster : [];
    for (const m of monsters) {
        if (!m || typeof m !== 'object' || !m.name) continue;
        if (m.hasToken === false) continue;
        if (m.tokenHref && m.tokenHref.type === 'internal' && m.tokenHref.path) {
            const tp = String(m.tokenHref.path).replace(/^\/+/, '');
            if (tp) paths.add(tp.startsWith('img/') ? tp : `img/${tp}`);
        }
        let tokenSource = m.source || fallbackSource || '';
        let tokenName = m.name;
        if (m.token && typeof m.token === 'object') {
            if (m.token.name) tokenName = m.token.name;
            if (m.token.source) tokenSource = m.token.source;
        }
        if (!tokenSource || !tokenName) continue;
        const cleanName = String(tokenName)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/Æ/g, 'AE')
            .replace(/æ/g, 'ae')
            .replace(/[<>:"/\\|?*]/g, '')
            .trim();
        if (cleanName) {
            paths.add(`img/bestiary/tokens/${tokenSource}/${cleanName}.webp`);
        }
    }

    // 2. Adventure / Book / Fluff internal image entries
    function walkImages(node) {
        if (!node) return;
        if (Array.isArray(node)) {
            for (const item of node) walkImages(item);
            return;
        }
        if (typeof node !== 'object') return;
        if (node.type === 'image' && node.href && node.href.type === 'internal' && node.href.path) {
            const p = String(node.href.path).replace(/^\/+/, '');
            if (p) paths.add(p.startsWith('img/') ? p : `img/${p}`);
        }
        if (node.hrefThumbnail && node.hrefThumbnail.type === 'internal' && node.hrefThumbnail.path) {
            const p = String(node.hrefThumbnail.path).replace(/^\/+/, '');
            if (p) paths.add(p.startsWith('img/') ? p : `img/${p}`);
        }
        for (const [k, v] of Object.entries(node)) {
            if (k === 'monster' || k === 'href' || k === 'hrefThumbnail') continue;
            if (v && typeof v === 'object') walkImages(v);
        }
    }
    walkImages(rawJson);

    return Array.from(paths);
}

/**
 * Derive candidate `{ baseUrl, stripImgPrefix }` pairs from a sourcebook JSON URL.
 * @param {string} jsonUrl
 * @returns {Array<{ baseUrl: string, stripImgPrefix: boolean }>}
 */
export function buildCandidateImageBases(jsonUrl) {
    const candidates = [];
    const seen = new Set();
    const add = (baseUrl, stripImgPrefix) => {
        const clean = String(baseUrl || '')
            .trim()
            .replace(/\/+$/, '');
        if (!clean) return;
        const key = `${clean}|${Boolean(stripImgPrefix)}`;
        if (seen.has(key)) return;
        seen.add(key);
        candidates.push({ baseUrl: clean, stripImgPrefix: Boolean(stripImgPrefix) });
    };

    try {
        const u = new URL(String(jsonUrl || '').trim());
        const pathname = u.pathname;
        const dataIdx = pathname.indexOf('/data/');
        const repoRootPath = dataIdx !== -1 ? pathname.slice(0, dataIdx) : pathname.replace(/\/[^/]+$/, '');

        // Sibling -img repo on raw.githubusercontent.com (e.g., 5etools-2014-src -> 5etools-2014-img, 5etools-src -> 5etools-img)
        if (u.hostname === 'raw.githubusercontent.com') {
            const parts = repoRootPath.split('/').filter(Boolean);
            if (parts.length >= 3) {
                const [owner, repo, branch, ...rest] = parts;
                const imgRepos = [];
                if (/-src$/i.test(repo)) {
                    imgRepos.push(repo.replace(/-src$/i, '-img'));
                }
                if (repo.toLowerCase() !== '5etools-img') {
                    imgRepos.push('5etools-img');
                }
                for (const imgRepo of imgRepos) {
                    const imgRoot = `${u.origin}/${[owner, imgRepo, branch, ...rest].join('/')}`;
                    add(imgRoot, true);
                    add(`${imgRoot}/img`, false);
                }
            }
        }

        const sameRepoRoot = `${u.origin}${repoRootPath}`;
        add(`${sameRepoRoot}/img`, false);
        add(sameRepoRoot, true);
    } catch (_) {}

    return candidates;
}

/**
 * Resolve a relative `img/...` path against a remote imageBaseUrl.
 * @param {string} relPath
 * @param {string} imageBaseUrl
 * @param {boolean} [stripImgPrefix=false]
 * @returns {string}
 */
export function resolveRemoteImageUrl(relPath, imageBaseUrl, stripImgPrefix = false) {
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

/**
 * Probe candidate image bases with HEAD on a sample image path to pick the first working remote base.
 * @param {string} jsonUrl
 * @param {string[]} samplePaths
 * @param {typeof fetch} [fetchFn]
 * @returns {Promise<{ imageBaseUrl: string, stripImgPrefix: boolean }|null>}
 */
export async function probeWorkingImageBase(jsonUrl, samplePaths, fetchFn = globalThis.fetch) {
    if (typeof fetchFn !== 'function' || !Array.isArray(samplePaths) || !samplePaths.length) return null;
    const candidates = buildCandidateImageBases(jsonUrl);
    const samples = samplePaths.slice(0, 5);
    for (const cand of candidates) {
        for (const sample of samples) {
            const testUrl = resolveRemoteImageUrl(sample, cand.baseUrl, cand.stripImgPrefix);
            try {
                const res = await fetchFn(testUrl, { method: 'HEAD' });
                if (res && res.ok) {
                    return { imageBaseUrl: cand.baseUrl, stripImgPrefix: cand.stripImgPrefix };
                }
            } catch (_) {}
        }
    }
    return null;
}
