// Shared D&D 5e Chat Language Registry, Proficiency Parser & Deterministic Scrambler
// Isomorphic: used by server/socket.js (Node) and vtt/js/ (Browser & P2P Host)

export const DND_LANGUAGES = [
    // Standard Languages
    { id: 'common', name: 'Common', category: 'standard', script: 'common' },
    { id: 'dwarvish', name: 'Dwarvish', category: 'standard', script: 'dethek' },
    { id: 'elvish', name: 'Elvish', category: 'standard', script: 'espruar' },
    { id: 'giant', name: 'Giant', category: 'standard', script: 'dethek' },
    { id: 'gnomish', name: 'Gnomish', category: 'standard', script: 'dethek' },
    { id: 'goblin', name: 'Goblin', category: 'standard', script: 'dethek' },
    { id: 'halfling', name: 'Halfling', category: 'standard', script: 'common' },
    { id: 'orc', name: 'Orc', category: 'standard', script: 'dethek' },
    // Exotic Languages
    { id: 'abyssal', name: 'Abyssal', category: 'exotic', script: 'infernal' },
    { id: 'celestial', name: 'Celestial', category: 'exotic', script: 'celestial' },
    { id: 'draconic', name: 'Draconic', category: 'exotic', script: 'iokharic' },
    { id: 'deep speech', name: 'Deep Speech', category: 'exotic', script: 'runic' },
    { id: 'infernal', name: 'Infernal', category: 'exotic', script: 'infernal' },
    { id: 'primordial', name: 'Primordial', category: 'exotic', script: 'dethek' },
    { id: 'sylvan', name: 'Sylvan', category: 'exotic', script: 'espruar' },
    { id: 'undercommon', name: 'Undercommon', category: 'exotic', script: 'espruar' },
    // Secret / Class Languages
    { id: "thieves' cant", name: "Thieves' Cant", category: 'secret', script: 'common' },
    { id: 'druidic', name: 'Druidic', category: 'secret', script: 'espruar' }
];

const LANGUAGE_MAP = new Map(DND_LANGUAGES.map((l) => [l.id, l]));

const LANGUAGE_ALIASES = {
    dwarven: 'dwarvish',
    elven: 'elvish',
    gnomish: 'gnomish',
    gnom: 'gnomish',
    goblinoid: 'goblin',
    orcish: 'orc',
    aquan: 'primordial',
    auran: 'primordial',
    ignan: 'primordial',
    terran: 'primordial',
    'thieves cant': "thieves' cant",
    thievescant: "thieves' cant",
    deepspeech: 'deep speech'
};

/**
 * Normalize a raw language label into a canonical language entry (or custom entry).
 */
export function normalizeLanguage(raw) {
    const cleaned = String(raw || '')
        .replace(/\{@[^}]+\}/g, '')
        .replace(/\([^)]*\)/g, '')
        .trim();
    if (!cleaned) return null;
    const lower = cleaned.toLowerCase();
    const aliased = LANGUAGE_ALIASES[lower] || lower;
    const known = LANGUAGE_MAP.get(aliased);
    if (known) return known;
    return {
        id: lower,
        name: cleaned.charAt(0).toUpperCase() + cleaned.slice(1),
        category: 'custom',
        script: 'runic'
    };
}

/**
 * Parse a character's or creature's languages field (string or array) into canonical language IDs.
 */
export function parseCharacterLanguages(raw) {
    if (!raw) return [];
    let parts = [];
    if (Array.isArray(raw)) {
        parts = raw.flatMap((item) => String(item || '').split(/[,;]/));
    } else {
        parts = String(raw).split(/[,;]/);
    }

    const seen = new Set();
    const result = [];
    for (const part of parts) {
        const trimmed = part.trim();
        if (!trimmed || /^none$/i.test(trimmed) || trimmed === '—' || trimmed === '-') continue;
        // Skip generic 5e descriptive placeholders like "any two languages"
        if (/^any\s+/i.test(trimmed) || /^plus\s+/i.test(trimmed) || /your choice/i.test(trimmed)) continue;

        // Also capture dialect inside parentheses, e.g., "Primordial (Aquan)"
        const parenMatch = trimmed.match(/^([^(]+)\(([^)]+)\)/);
        if (parenMatch) {
            const base = normalizeLanguage(parenMatch[1]);
            if (base && !seen.has(base.id)) {
                seen.add(base.id);
                result.push(base);
            }
            const sub = normalizeLanguage(parenMatch[2]);
            if (sub && !seen.has(sub.id)) {
                seen.add(sub.id);
                result.push(sub);
            }
            continue;
        }

        const norm = normalizeLanguage(trimmed);
        if (norm && !seen.has(norm.id)) {
            seen.add(norm.id);
            result.push(norm);
        }
    }
    return result;
}

/**
 * Get the script key ('dethek', 'espruar', 'iokharic', 'infernal', 'celestial', 'runic', 'common') for a language ID.
 */
export function getLanguageScript(languageId) {
    const norm = normalizeLanguage(languageId);
    return norm ? norm.script : 'runic';
}

/**
 * FNV-1a 32-bit hash for deterministic PRNG seeding.
 */
function fnv1a32(str) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        hash ^= str.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}

/**
 * Mulberry32 deterministic PRNG.
 */
function createSeededRng(seedNum) {
    let state = seedNum >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const SCRIPT_CHARSETS = {
    dethek: 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ',
    espruar: 'aeilmnorstuvyhwf',
    iokharic: 'aeiklnorstuvxz',
    infernal: 'abdeghiklmnoprstuvxz',
    celestial: 'aeilmnorstuvyh',
    runic: 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ',
    common: 'abcdefghijklmnopqrstuvwxyz'
};

/**
 * Deterministically scramble plaintext into pronounceable/runic-friendly gibberish
 * while preserving whitespace and punctuation.
 */
export function scrambleLanguageText(text, languageId, seed = '') {
    const raw = String(text || '');
    if (!raw.trim()) return raw;

    const script = getLanguageScript(languageId);
    const alphabet = SCRIPT_CHARSETS[script] || SCRIPT_CHARSETS.runic;
    const rng = createSeededRng(fnv1a32(`${languageId || 'unknown'}:${seed}:${raw}`));

    return raw.replace(/[A-Za-zÀ-ÖØ-öø-ÿ]+/g, (word) => {
        const len = Math.max(2, Math.min(12, word.length + (rng() > 0.7 ? 1 : 0)));
        let out = '';
        for (let i = 0; i < len; i++) {
            const ch = alphabet[Math.floor(rng() * alphabet.length)];
            out += i === 0 && word[0] === word[0].toUpperCase() ? ch.toUpperCase() : ch;
        }
        return out;
    });
}

/**
 * Determine whether a receiving user can understand a message spoken in `languageId`.
 * @param {object} params
 * @param {string} params.role - 'GM' or 'Player'
 * @param {string} params.username - Receiver's username
 * @param {string} params.senderUsername - Sender's username
 * @param {Array} params.characters - Campaign characters array
 * @param {string} params.languageId - Spoken language ID
 */
export function canUserUnderstandLanguage({ role, username, senderUsername, characters, languageId }) {
    const normLang = normalizeLanguage(languageId);
    if (!normLang || normLang.id === 'common') return true;
    if (role === 'GM') return true;
    if (username && senderUsername && username.toLowerCase() === senderUsername.toLowerCase()) return true;
    const charList = Array.isArray(characters)
        ? characters
        : characters && typeof characters === 'object'
          ? Object.values(characters)
          : [];
    if (!username || charList.length === 0) return false;

    const uLower = username.toLowerCase().trim();
    for (const char of charList) {
        if (!char || typeof char !== 'object') continue;
        const assigned = Array.isArray(char.assignedPlayers) ? char.assignedPlayers : [];
        const isAssigned = assigned.some(
            (p) =>
                String(p || '')
                    .toLowerCase()
                    .trim() === uLower
        );
        if (!isAssigned) continue;

        const langs = parseCharacterLanguages(char.proficiencies?.languages || char.languages);
        if (langs.some((l) => l.id === normLang.id)) {
            return true;
        }
    }
    return false;
}

/**
 * Project a chat message for a specific recipient, redacting/scrambling text if they do not understand the language.
 */
export function projectChatMessageForUser(msg, { role, username, characters }) {
    if (!msg || !msg.language || !msg.language.id) return msg;
    const normLang = normalizeLanguage(msg.language.id);
    if (!normLang || normLang.id === 'common') return msg;

    const understands = canUserUnderstandLanguage({
        role,
        username,
        senderUsername: msg.username,
        characters,
        languageId: normLang.id
    });

    if (understands) {
        return { ...msg, isObfuscated: false };
    }

    return {
        ...msg,
        text: scrambleLanguageText(msg.text || '', normLang.id, msg.id || String(msg.timestamp || '')),
        isObfuscated: true
    };
}

if (typeof globalThis !== 'undefined') {
    globalThis.VTT_ChatLanguages = {
        DND_LANGUAGES,
        normalizeLanguage,
        parseCharacterLanguages,
        getLanguageScript,
        scrambleLanguageText,
        canUserUnderstandLanguage,
        projectChatMessageForUser
    };
}
