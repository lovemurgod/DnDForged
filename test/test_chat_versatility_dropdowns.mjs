import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
    DND_LANGUAGES,
    normalizeLanguage,
    parseCharacterLanguages,
    getLanguageScript,
    scrambleLanguageText,
    canUserUnderstandLanguage,
    projectChatMessageForUser
} from '../vtt/js/shared/chat-languages.js';

const root = process.cwd();

console.log('--- Testing Chat Versatility Dropdowns & Language Redaction ---');

// 1. Language parsing
const parsedStr = parseCharacterLanguages('Common, Elvish, Primordial (Aquan), any two languages');
assert.deepEqual(
    parsedStr.map((l) => l.id),
    ['common', 'elvish', 'primordial'],
    'Should parse comma-separated languages, dialects, and ignore descriptive placeholders'
);

const parsedArr = parseCharacterLanguages(['Draconic', 'Dwarven', "Thieves' Cant"]);
assert.deepEqual(
    parsedArr.map((l) => l.id),
    ['draconic', 'dwarvish', "thieves' cant"],
    'Should normalize aliases like Dwarven -> dwarvish'
);

assert.equal(normalizeLanguage('Elvish').script, 'espruar');
assert.equal(getLanguageScript('Dwarvish'), 'dethek');
assert.equal(getLanguageScript('Draconic'), 'iokharic');
assert.ok(DND_LANGUAGES.length >= 16, 'Registry should include standard and exotic 5e languages');

// 2. Deterministic scrambling
const s1 = scrambleLanguageText('Attack at dawn, brothers!', 'dwarvish', 'msg_1');
const s2 = scrambleLanguageText('Attack at dawn, brothers!', 'dwarvish', 'msg_1');
assert.equal(s1, s2, 'Scrambling should be deterministic for the same seed');
assert.notEqual(s1, 'Attack at dawn, brothers!', 'Scrambling must not return plaintext');
assert.ok(s1.includes(',') && s1.endsWith('!'), 'Scrambling should preserve punctuation');

// 3. Comprehension & projection
const characters = {
    c1: {
        id: 'c1',
        name: 'Lyra',
        assignedPlayers: ['Alice'],
        proficiencies: { languages: 'Common, Elvish' }
    },
    c2: {
        id: 'c2',
        name: 'Brog',
        assignedPlayers: ['Bob'],
        proficiencies: { languages: 'Common, Dwarvish' }
    }
};

assert.equal(
    canUserUnderstandLanguage({
        role: 'GM',
        username: 'DungeonMaster',
        senderUsername: 'Alice',
        characters,
        languageId: 'draconic'
    }),
    true,
    'GM must understand all languages'
);

assert.equal(
    canUserUnderstandLanguage({
        role: 'Player',
        username: 'Alice',
        senderUsername: 'DungeonMaster',
        characters,
        languageId: 'elvish'
    }),
    true,
    'Player with assigned Elvish-speaking character must understand Elvish'
);

assert.equal(
    canUserUnderstandLanguage({
        role: 'Player',
        username: 'Bob',
        senderUsername: 'Alice',
        characters,
        languageId: 'elvish'
    }),
    false,
    'Player without Elvish-speaking character must NOT understand Elvish'
);

const rawMsg = {
    id: 'chat_123',
    username: 'Alice',
    speaker: { name: 'Lyra', actorId: 'c1', actorType: 'character' },
    language: { id: 'elvish', name: 'Elvish' },
    text: 'Meet me by the moonlit fountain.'
};

const gmView = projectChatMessageForUser(rawMsg, { role: 'GM', username: 'DungeonMaster', characters });
assert.equal(gmView.text, rawMsg.text);
assert.equal(gmView.isObfuscated, false);

const bobView = projectChatMessageForUser(rawMsg, { role: 'Player', username: 'Bob', characters });
assert.notEqual(bobView.text, rawMsg.text);
assert.equal(bobView.isObfuscated, true);

// 4. HTML & CSS presence
const indexHtml = fs.readFileSync(path.join(root, 'vtt', 'index.html'), 'utf8');
assert.ok(indexHtml.includes('id="chat-by-select"'), 'index.html must include #chat-by-select');
assert.ok(indexHtml.includes('id="chat-to-select"'), 'index.html must include #chat-to-select');
assert.ok(indexHtml.includes('id="chat-in-select"'), 'index.html must include #chat-in-select');
assert.ok(!indexHtml.includes('id="btn-gm-whisper"'), 'index.html should replace #btn-gm-whisper with #chat-to-select');

// 5. Font files bundled
for (const fontFile of [
    'NotoSansRunic-Regular.ttf',
    'UncialAntiqua-Regular.ttf',
    'AlmendraDisplay-Regular.ttf',
    'MacondoSwashCaps-Regular.ttf',
    'OFL.txt'
]) {
    assert.ok(
        fs.existsSync(path.join(root, 'vtt', 'vendor', 'fonts', fontFile)),
        `Expected bundled SIL OFL font/license file: ${fontFile}`
    );
}

// 6. Remediation guards (P2P null-safe camp & dead btn-gm-whisper removal)
const p2pHostSrc = fs.readFileSync(path.join(root, 'vtt', 'js', 'network', 'vtt-p2p-host-engine.js'), 'utf8');
assert.ok(p2pHostSrc.includes('camp?.characters'), 'vtt-p2p-host-engine.js must null-guard camp?.characters');
const vttChatSrc = fs.readFileSync(path.join(root, 'vtt', 'js', 'vtt-chat.js'), 'utf8');
assert.ok(!/['"#]btn-gm-whisper/.test(vttChatSrc), 'vtt-chat.js should not contain dead btn-gm-whisper references');

console.log('ALL CHAT VERSATILITY TESTS PASSED!');
