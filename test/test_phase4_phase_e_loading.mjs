import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Use an isolated temporary DATA_DIR for Phase E filesystem tests
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'forgedvtt-phase-e-'));
process.env.FORGEDVTT_DATA_DIR = tempDir;
process.env.FORGEDVTT_CONFIG_FILE = path.join(tempDir, 'forge-config.json');

const stateMod = await import('../server/state.js');
const compendiumMod = await import('../server/routes/compendium.js');

const { DATA_DIR, getDisabledSourcesSet, loadSourcesConfig, invalidateSourcesConfigCache, getSourcesConfigCacheStats } =
    stateMod;
const { getSpellPartition, getSpellPartitionCacheStats, invalidateCompendiumCaches } = compendiumMod;

test.after(() => {
    try {
        fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {}
});

test('PERF-06A: Bounded Compendium Spell Partition Cache', async (t) => {
    const customSpellsDir = path.join(DATA_DIR, 'sources', 'spells');
    fs.mkdirSync(customSpellsDir, { recursive: true });

    // Create 36 distinct custom spell partitions (exceeds MAX_SPELL_PARTITION_CACHE_ENTRIES = 32)
    for (let i = 1; i <= 36; i++) {
        const code = `p4e_src_${i}`;
        fs.writeFileSync(
            path.join(customSpellsDir, `${code}.json`),
            JSON.stringify({ spell: [{ name: `Spell ${i}`, source: code.toUpperCase() }] }),
            'utf8'
        );
    }

    await t.test(
        'Cache remains bounded at 32 entries, evicts LRU, preserves returned data, and invalidates cleanly',
        () => {
            invalidateCompendiumCaches();
            const stats0 = getSpellPartitionCacheStats();
            assert.equal(stats0.size, 0);
            assert.equal(stats0.maxEntries, 32);

            // Load 36 distinct partitions; hold reference to first result to ensure eviction doesn't mutate it
            const firstResult = getSpellPartition('p4e_src_1');
            assert.equal(firstResult.length, 1);
            assert.equal(firstResult[0].name, 'Spell 1');

            for (let i = 2; i <= 36; i++) {
                const res = getSpellPartition(`p4e_src_${i}`);
                assert.equal(res.length, 1);
                assert.equal(res[0].name, `Spell ${i}`);
            }

            const statsAfter = getSpellPartitionCacheStats();
            assert.equal(statsAfter.size, 32, 'spellPartitionCache must be bounded to 32 entries');
            assert.equal(statsAfter.evictions, 4, '4 oldest entries (src_1..src_4) should have been evicted');
            assert.equal(firstResult[0].name, 'Spell 1', 'Eviction must not corrupt previously returned arrays');

            // Cache hit on retained entry (src_36) returns equivalent data and increments hits
            const hitsBefore = getSpellPartitionCacheStats().hits;
            const cached36 = getSpellPartition('p4e_src_36');
            assert.equal(cached36[0].name, 'Spell 36');
            assert.equal(getSpellPartitionCacheStats().hits, hitsBefore + 1);

            // Evicted entry (src_1) reloads cleanly from disk on demand
            const reloaded1 = getSpellPartition('p4e_src_1');
            assert.equal(reloaded1[0].name, 'Spell 1');

            // Invalidation clears cache and stats
            invalidateCompendiumCaches();
            const statsCleared = getSpellPartitionCacheStats();
            assert.equal(statsCleared.size, 0);
            assert.equal(statsCleared.hits, 0);
            assert.equal(statsCleared.misses, 0);
            assert.equal(statsCleared.evictions, 0);
        }
    );
});

test('PERF-06B: Sources-Config TTL Caching, Invalidation & Error Safety', async (t) => {
    const cfgPath = path.join(DATA_DIR, 'sources-config.json');

    await t.test('getDisabledSourcesSet avoids repeated fs.statSync within TTL window', () => {
        fs.writeFileSync(
            cfgPath,
            JSON.stringify({ disabledSources: { global: ['UA'], campaigns: { c1: ['FTD'] } }, customSources: [] }),
            'utf8'
        );
        invalidateSourcesConfigCache();
        loadSourcesConfig(true);

        const statsBefore = getSourcesConfigCacheStats();
        for (let i = 0; i < 50; i++) {
            const set = getDisabledSourcesSet('c1');
            assert.equal(set.has('UA'), true);
            assert.equal(set.has('FTD'), true);
        }
        const statsAfter = getSourcesConfigCacheStats();
        assert.equal(
            statsAfter.statCount,
            statsBefore.statCount,
            '50 rapid getDisabledSourcesSet queries within TTL must perform 0 additional statSync calls'
        );
    });

    await t.test('Internal loadSourcesConfig(true) immediately reflects updated configuration', () => {
        fs.writeFileSync(
            cfgPath,
            JSON.stringify({ disabledSources: { global: ['SCC'], campaigns: {} }, customSources: [] }),
            'utf8'
        );
        loadSourcesConfig(true);
        const set = getDisabledSourcesSet();
        assert.equal(set.has('SCC'), true);
        assert.equal(set.has('UA'), false);
    });

    await t.test('External configuration edits become visible after cache refresh / TTL expiration', () => {
        fs.writeFileSync(
            cfgPath,
            JSON.stringify({ disabledSources: { global: ['VRGR'], campaigns: {} }, customSources: [] }),
            'utf8'
        );
        // Simulate TTL expiration by resetting check timestamp while keeping mtime check active
        invalidateSourcesConfigCache();
        const set = getDisabledSourcesSet();
        assert.equal(set.has('VRGR'), true);
    });

    await t.test('Missing and malformed sources-config.json are handled safely', () => {
        // Malformed JSON: must not throw and must preserve safe state
        fs.writeFileSync(cfgPath, '{ invalid json !!!', 'utf8');
        assert.doesNotThrow(() => loadSourcesConfig(true));

        // Missing file: resets to empty defaults safely
        fs.unlinkSync(cfgPath);
        invalidateSourcesConfigCache();
        const set = getDisabledSourcesSet();
        assert.equal(set.size, 0);
    });
});
