/**
 * test/test_fiveetools_import_normalization.mjs
 * Verifies 5eTools bestiary _copy resolution, monster normalization (e.g., Curse of Strahd),
 * source code detection, and adventure map/handout extraction.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import {
    detect5etoolsSourceCode,
    normalizeMonsterList,
    extractReferencedImagePaths,
    buildCandidateImageBases,
    resolveRemoteImageUrl,
    probeWorkingImageBase
} from '../vtt/js/shared/fiveetools-normalizer.js';
import {
    extractHandoutsFromAdventure,
    extractMapCatalogFromAdventure,
    normalizeAdventureDataPayload
} from '../vtt/js/shared/adventure-extractor.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.join(__dirname, '..');

test('detect5etoolsSourceCode detects source from JSON metadata or filename fallback', () => {
    const sampleJson = { monster: [{ name: 'Strahd von Zarovich', source: 'CoS' }] };
    assert.equal(detect5etoolsSourceCode(sampleJson, 'bestiary-cos.json'), 'CoS');
    assert.equal(detect5etoolsSourceCode({ monster: [] }, 'bestiary-custom.json'), 'bestiary-custom');

    const cosPath = path.join(rootDir, '5etools-src', 'data', 'bestiary', 'bestiary-cos.json');
    if (fs.existsSync(cosPath)) {
        const cosJson = JSON.parse(fs.readFileSync(cosPath, 'utf8'));
        assert.equal(detect5etoolsSourceCode(cosJson, 'bestiary-cos.json'), 'CoS');
    }
});

test('normalizeMonsterList resolves _copy templates and _mod replacements cleanly', async () => {
    const sampleBase = {
        name: 'Vampire Spawn',
        source: 'MM',
        size: ['M'],
        type: 'undead',
        alignment: ['N', 'E'],
        ac: [15],
        hp: { average: 82, formula: '11d8 + 33' },
        speed: { walk: 30 },
        str: 16,
        dex: 16,
        con: 16,
        int: 11,
        wis: 10,
        cha: 12,
        cr: '5',
        action: [{ name: 'Bite', entries: ['The vampire bites a creature.'] }]
    };
    const sampleDerived = {
        name: 'Anastrasya Karelova',
        source: 'CoS',
        _copy: {
            name: 'Vampire Spawn',
            source: 'MM',
            _mod: {
                '*': { mode: 'replaceTxt', replace: 'the vampire', with: 'Anastrasya', flags: 'i' }
            }
        }
    };

    const normalizedSample = await normalizeMonsterList([sampleDerived], 'CoS', async (name, source) => {
        if (String(name).toLowerCase() === 'vampire spawn' && String(source).toLowerCase() === 'mm') {
            return sampleBase;
        }
        return null;
    });
    assert.equal(normalizedSample.length, 1);
    assert.equal(normalizedSample[0].hp, 82);
    assert.equal(normalizedSample[0].type, 'Undead');
    assert.equal(normalizedSample[0].source, 'CoS');
    assert.ok(JSON.stringify(normalizedSample[0].actions).includes('Anastrasya'));
});

test('normalizeMonsterList resolves all Curse of Strahd creatures when 5etools-src is present', async (t) => {
    const cosPath = path.join(rootDir, '5etools-src', 'data', 'bestiary', 'bestiary-cos.json');
    const mmPath = path.join(rootDir, '5etools-src', 'data', 'bestiary', 'bestiary-mm.json');
    if (!fs.existsSync(cosPath) || !fs.existsSync(mmPath)) {
        t.skip('5etools-src is gitignored and not present in CI');
        return;
    }
    const cosJson = JSON.parse(fs.readFileSync(cosPath, 'utf8'));
    const mmJson = JSON.parse(fs.readFileSync(mmPath, 'utf8'));

    const mmMap = new Map();
    for (const m of mmJson.monster || []) {
        if (m?.name) mmMap.set(`${m.name.toLowerCase()}|${String(m.source || 'MM').toLowerCase()}`, m);
    }

    const normalized = await normalizeMonsterList(cosJson.monster, 'CoS', async (name, source) => {
        return mmMap.get(`${String(name).toLowerCase()}|${String(source || 'MM').toLowerCase()}`) || null;
    });

    assert.equal(normalized.length, cosJson.monster.length);
    for (const m of normalized) {
        assert.equal(typeof m.name, 'string');
        assert.equal(typeof m.type, 'string');
        assert.ok(m.type.length > 0, `Expected non-empty type string for ${m.name}`);
        assert.equal(typeof m.size, 'string');
        assert.equal(typeof m.alignment, 'string');
        assert.equal(typeof m.hp, 'number');
        assert.ok(m.hp > 0, `Expected hp > 0 for ${m.name}`);
        assert.equal(typeof m.ac, 'number');
        assert.equal(typeof m.crNumeric, 'number');
        assert.equal(m.source, 'CoS');
    }

    // Specifically verify _copy creatures resolved stats from MM
    const amberGolem = normalized.find((m) => m.name === 'Amber Golem');
    assert.ok(amberGolem, 'Amber Golem should exist');
    assert.equal(amberGolem.hp, 178);
    assert.equal(amberGolem.ac, 17);
    assert.equal(amberGolem.type, 'Construct');

    const anastrasya = normalized.find((m) => m.name === 'Anastrasya Karelova');
    assert.ok(anastrasya, 'Anastrasya Karelova should exist');
    assert.equal(anastrasya.hp, 82);
    assert.equal(anastrasya.type, 'Undead');
    assert.ok(
        JSON.stringify(anastrasya.actions).includes('Anastrasya'),
        'Expected _copy._mod replaceTxt to rename "the vampire" to "Anastrasya"'
    );

    const strahd = normalized.find((m) => m.name === 'Strahd von Zarovich');
    assert.ok(strahd, 'Strahd von Zarovich should exist');
    assert.equal(strahd.type, 'Undead');
    assert.equal(strahd.hp, 144);
});

test('adventure-extractor extracts maps, handouts, and normalized chapter data from 5eTools adventure JSON', () => {
    const sampleAdventure = {
        adventure: [{ id: 'CoS', name: 'Curse of Strahd', author: 'Wizards RPG Team' }],
        data: [
            {
                type: 'section',
                name: 'Chapter 1: Into the Mists',
                entries: [
                    {
                        type: 'insetReadaloud',
                        name: 'Creeping Fog',
                        entries: ['The woods are {@b dark} and {@i quiet}.']
                    },
                    {
                        type: 'image',
                        title: 'Village of Barovia',
                        imageType: 'map',
                        href: { type: 'internal', path: 'adventure/CoS/barovia.webp' },
                        grid: { size: 70 }
                    },
                    {
                        type: 'image',
                        title: 'Village of Barovia (Player)',
                        imageType: 'mapPlayer',
                        href: { type: 'internal', path: 'adventure/CoS/barovia-player.webp' }
                    },
                    {
                        type: 'image',
                        title: 'Strahd Portrait',
                        href: { type: 'internal', path: 'adventure/CoS/strahd.webp' }
                    }
                ]
            }
        ]
    };

    const { catalogEntry, handouts } = extractHandoutsFromAdventure(sampleAdventure, 'CoS');
    assert.equal(catalogEntry.id, 'COS');
    assert.equal(catalogEntry.name, 'Curse of Strahd');
    assert.equal(handouts.length, 5); // 1 story section + 1 inset + 3 images
    assert.equal(catalogEntry.imageCount, 3);
    assert.equal(catalogEntry.insetCount, 1);
    assert.equal(catalogEntry.storyCount, 1);

    const mapCatalog = extractMapCatalogFromAdventure(sampleAdventure, 'CoS', {
        imageBaseUrl: 'https://cdn.example.com/img/'
    });
    assert.ok(mapCatalog);
    assert.equal(mapCatalog.id, 'COS');
    assert.equal(mapCatalog.imageBaseUrl, 'https://cdn.example.com/img/');
    assert.equal(mapCatalog.chapters.length, 1);
    assert.equal(mapCatalog.chapters[0].images.length, 2);
    assert.equal(mapCatalog.chapters[0].images[0].href.path, 'adventure/CoS/barovia.webp');
    assert.equal(mapCatalog.chapters[0].images[1].imageType, 'mapPlayer');

    const normalizedAdv = normalizeAdventureDataPayload(sampleAdventure);
    assert.ok(Array.isArray(normalizedAdv.data));
    assert.equal(normalizedAdv.data.length, 1);
});

test('extractMapCatalogFromAdventure extracts all 83 maps across 15 chapters from real Curse of Strahd JSON', (t) => {
    const vttAdvPath = path.join(rootDir, 'vtt', 'data', 'adventure', 'adventure-cos.json');
    const srcAdvPath = path.join(rootDir, '5etools-src', 'data', 'adventure', 'adventure-cos.json');
    const advPath = fs.existsSync(vttAdvPath) ? vttAdvPath : srcAdvPath;
    if (!fs.existsSync(advPath)) {
        t.skip('adventure-cos.json fixture not available');
        return;
    }
    const advJson = JSON.parse(fs.readFileSync(advPath, 'utf8'));
    const mapCatalog = extractMapCatalogFromAdventure(advJson, 'CoS');
    assert.ok(mapCatalog);
    assert.equal(mapCatalog.chapters.length, 15);
    const totalMaps = mapCatalog.chapters.reduce((sum, ch) => sum + ch.images.length, 0);
    assert.equal(totalMaps, 83);
});

test('image resolution helpers derive 5etools-2014-img candidates, extract paths, and resolve root vs img URLs', () => {
    const candidates = buildCandidateImageBases(
        'https://raw.githubusercontent.com/5etools-mirror-3/5etools-2014-src/main/data/adventure/adventure-cos.json'
    );
    assert.ok(
        candidates.some(
            (c) =>
                c.baseUrl === 'https://raw.githubusercontent.com/5etools-mirror-3/5etools-2014-img/main' &&
                c.stripImgPrefix === true
        )
    );

    const resolvedRoot = resolveRemoteImageUrl(
        'img/adventure/CoS/000-cos01-01.webp',
        'https://raw.githubusercontent.com/5etools-mirror-3/5etools-2014-img/main',
        true
    );
    assert.equal(
        resolvedRoot,
        'https://raw.githubusercontent.com/5etools-mirror-3/5etools-2014-img/main/adventure/CoS/000-cos01-01.webp'
    );

    const resolvedTok = resolveRemoteImageUrl(
        'img/bestiary/tokens/CoS/Amber Golem.webp',
        'https://raw.githubusercontent.com/5etools-mirror-3/5etools-2014-img/main',
        true
    );
    assert.equal(
        resolvedTok,
        'https://raw.githubusercontent.com/5etools-mirror-3/5etools-2014-img/main/bestiary/tokens/CoS/Amber%20Golem.webp'
    );

    const samplePaths = extractReferencedImagePaths(
        {
            monster: [
                { name: 'Amber Golem', source: 'CoS', hasToken: true },
                {
                    name: 'Custom Token Monster',
                    source: 'CoS',
                    tokenHref: { type: 'internal', path: 'bestiary/tokens/CoS/Custom.webp' }
                }
            ],
            data: [{ type: 'image', href: { type: 'internal', path: 'adventure/CoS/000-cos01-01.webp' } }]
        },
        'CoS'
    );
    assert.deepEqual(samplePaths, [
        'img/bestiary/tokens/CoS/Amber Golem.webp',
        'img/bestiary/tokens/CoS/Custom.webp',
        'img/bestiary/tokens/CoS/Custom Token Monster.webp',
        'img/adventure/CoS/000-cos01-01.webp'
    ]);
});

test('probeWorkingImageBase falls back across multiple sample paths when samplePaths[0] returns 404', async () => {
    const probed = await probeWorkingImageBase(
        'https://raw.githubusercontent.com/5etools-mirror-3/5etools-2014-src/main/data/bestiary/bestiary-cos.json',
        ['img/bestiary/tokens/CoS/Missing.webp', 'img/bestiary/tokens/CoS/Amber Golem.webp'],
        async (url) => ({
            ok: url.endsWith('/5etools-2014-img/main/bestiary/tokens/CoS/Amber%20Golem.webp')
        })
    );
    assert.deepEqual(probed, {
        imageBaseUrl: 'https://raw.githubusercontent.com/5etools-mirror-3/5etools-2014-img/main',
        stripImgPrefix: true
    });
});
