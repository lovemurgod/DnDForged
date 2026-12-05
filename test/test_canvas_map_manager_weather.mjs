import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
    WEATHER_CATEGORIES,
    WEATHER_PRESET_OPTIONS,
    WEATHER_VIEW_FILTERS,
    getFilteredWeatherPresets,
    parseWeatherSettings
} from '../vtt/js/canvas/vtt-canvas-weather.js';

import { createNoise2D } from '../vtt/vendor/simplex-noise.js';
import { computeGridScale, computeAreaScale, computeRainTail } from '../vtt/js/vtt-weather.js';

import {
    hasMapManagerDataChanged,
    escapeMapHtml,
    detectMapMediaType,
    buildMapThumbnailMarkup
} from '../vtt/js/canvas/vtt-canvas-map-manager.js';

test('Canvas Weather: Presets & Settings Normalization', async (t) => {
    await t.test('WEATHER_CATEGORIES includes all atmospheric, wilderness, hazard and planar options', () => {
        assert.ok(WEATHER_CATEGORIES.length >= 4, 'Should have at least 4 weather categories');
        const ids = WEATHER_PRESET_OPTIONS.map((o) => o.id);
        assert.ok(ids.includes('rain'), 'Contains rain preset');
        assert.ok(ids.includes('snow'), 'Contains snow preset');
        assert.ok(ids.includes('fog'), 'Contains fog preset');
        assert.ok(ids.includes('storm'), 'Contains storm preset');
        assert.ok(ids.includes('embers'), 'Contains embers preset');
        assert.ok(ids.includes('spores'), 'Contains spores preset');
        assert.ok(ids.includes('td_rain'), 'Contains top-down rain preset');
        assert.ok(ids.includes('td_clouds'), 'Contains top-down cloud shadows preset');
        assert.ok(ids.includes('td_canopy'), 'Contains top-down canopy light preset');
        assert.ok(ids.includes('td_caustics'), 'Contains top-down water caustics preset');
        assert.ok(ids.includes('td_swarm'), 'Contains top-down swarm preset');
    });

    await t.test('getFilteredWeatherPresets filters by topdown, front, and all perspectives', () => {
        assert.equal(WEATHER_VIEW_FILTERS.length, 3, 'Has All, Top-Down, and Front View filters');
        const all = getFilteredWeatherPresets('all');
        const td = getFilteredWeatherPresets('topdown');
        const fv = getFilteredWeatherPresets('front');

        assert.equal(all.length, WEATHER_PRESET_OPTIONS.length);
        assert.ok(
            td.some((o) => o.id === 'td_rain'),
            'Top-Down includes td_rain'
        );
        assert.ok(
            td.some((o) => o.id === 'fog'),
            'Top-Down includes universal fog'
        );
        assert.ok(!td.some((o) => o.id === 'rain'), 'Top-Down excludes front-only rain');

        assert.ok(
            fv.some((o) => o.id === 'rain'),
            'Front View includes front-only rain'
        );
        assert.ok(
            fv.some((o) => o.id === 'fog'),
            'Front View includes universal fog'
        );
        assert.ok(!fv.some((o) => o.id === 'td_rain'), 'Front View excludes top-down td_rain');
    });

    await t.test('parseWeatherSettings normalizes legacy single preset format to layered effects array', () => {
        const legacy = {
            preset: 'rain',
            intensity: 0.8,
            speed: 1.5,
            direction: 45,
            zoom: 1.2,
            tint: '#8899aa',
            tintOpacity: 0.3,
            saturation: 85
        };
        const parsed = parseWeatherSettings(legacy);
        assert.equal(parsed.saturation, 85);
        assert.equal(parsed.effects.length, 1);
        assert.equal(parsed.effects[0].preset, 'rain');
        assert.equal(parsed.effects[0].intensity, 0.8);
        assert.equal(parsed.effects[0].speed, 1.5);
        assert.equal(parsed.effects[0].direction, 45);
        assert.equal(parsed.effects[0].zoom, 1.2);
        assert.equal(parsed.effects[0].color, '#8899aa');
        assert.equal(parsed.effects[0].colorStrength, 0.3);
        assert.equal(parsed.effects[0].ambientWash, true);
    });

    await t.test('parseWeatherSettings preserves multi-layer weather and sets default saturation', () => {
        const multi = {
            effects: [
                { id: 'l1', preset: 'fog', intensity: 0.5, ambientWash: false },
                { id: 'l2', preset: 'embers', intensity: 0.9, ambientWash: true }
            ]
        };
        const parsed = parseWeatherSettings(multi);
        assert.equal(parsed.saturation, 100);
        assert.equal(parsed.effects.length, 2);
        assert.equal(parsed.effects[0].ambientWash, false);
        assert.equal(parsed.effects[1].ambientWash, true);
    });

    await t.test('createNoise2D produces deterministic bounded values in [-1, 1]', () => {
        const seedA = () => 0.42;
        const n1 = createNoise2D(seedA);
        const n2 = createNoise2D(seedA);
        for (let x = -2.5; x <= 2.5; x += 0.7) {
            for (let y = -2.5; y <= 2.5; y += 0.7) {
                const v1 = n1(x, y);
                const v2 = n2(x, y);
                assert.equal(v1, v2, 'Deterministic for same PRNG');
                assert.ok(v1 >= -1 && v1 <= 1, `Value ${v1} within [-1, 1]`);
            }
        }
    });

    await t.test('local weather PNG sprites exist with valid headers and release scripts package them', () => {
        const expectedSprites = [
            'mist_01.png',
            'mist_02.png',
            'cloud_01.png',
            'snow_01.png',
            'snow_02.png',
            'leaf_01.png',
            'leaf_02.png',
            'swarm_01.png',
            'swarm_02.png'
        ];
        for (const name of expectedSprites) {
            const buf = fs.readFileSync(path.resolve('vtt/img/weather', name));
            assert.ok(buf.length > 100, `${name} is non-empty`);
            assert.equal(buf[0], 0x89, `${name} has PNG signature byte 0`);
            assert.equal(buf[1], 0x50, `${name} has PNG signature byte 1`);
            assert.equal(buf[2], 0x4e, `${name} has PNG signature byte 2`);
            assert.equal(buf[3], 0x47, `${name} has PNG signature byte 3`);
        }

        const releaseScript = fs.readFileSync(path.resolve('scripts/prepare-clean-release.mjs'), 'utf8');
        assert.ok(releaseScript.includes("'vendor'"), 'Release staging copies vtt/vendor');
        assert.ok(releaseScript.includes("'weather'"), 'Release staging copies vtt/img/weather');

        const staticScript = fs.readFileSync(path.resolve('scripts/build-static-web.mjs'), 'utf8');
        assert.ok(staticScript.includes("'weather'"), 'Static build copies vtt/img/weather');
    });

    await t.test(
        'computeGridScale, computeAreaScale, and computeRainTail scale accurately for 25px-200px cells',
        () => {
            assert.equal(computeGridScale(70), 1);
            assert.ok(Math.abs(computeGridScale(25) - 25 / 70) < 1e-6, '25px cell scales proportionally');
            assert.ok(Math.abs(computeGridScale(200) - 200 / 70) < 1e-6, '200px cell scales proportionally');
            assert.equal(computeGridScale(5), 0.3, 'Clamps lower bound');
            assert.equal(computeGridScale(500), 3.2, 'Clamps upper bound');

            assert.equal(computeAreaScale(28 * 70, 20 * 70, 70), 1, 'Standard 28x20 grid has 1.0x area scale');
            assert.equal(computeAreaScale(28 * 200, 20 * 200, 200), 1, '28x20 at 200px has same 1.0x grid area');
            assert.equal(computeAreaScale(80 * 70, 60 * 70, 70), 2.5, 'Large grid clamps at 2.5x');

            // Rain tail length must equal exact length regardless of velocity magnitude (no double-scaling)
            const slowTail = computeRainTail(100, 100, 60, 80, 20);
            const fastTail = computeRainTail(100, 100, 600, 800, 20);
            const slowLen = Math.hypot(100 - slowTail.tailX, 100 - slowTail.tailY);
            const fastLen = Math.hypot(100 - fastTail.tailX, 100 - fastTail.tailY);
            assert.ok(Math.abs(slowLen - 20) < 1e-6, 'Slow raindrop keeps exact target length');
            assert.ok(Math.abs(fastLen - 20) < 1e-6, 'Fast raindrop keeps exact target length');

            // Filtering keeps currently active preset visible even if it belongs to the other view
            const kept = getFilteredWeatherPresets('topdown', 'rain');
            assert.equal(kept[0].id, 'rain', 'Active front-view preset remains visible in top-down filter');
        }
    );
});

test('Canvas Map Manager: Cache Invalidation & Data Fingerprinting', async (t) => {
    await t.test('hasMapManagerDataChanged produces reproducible fingerprint and flags changes', () => {
        const camp = {
            maps: {
                m1: { id: 'm1', name: 'Dungeon Level 1', folder: 'Dungeons' },
                m2: { id: 'm2', name: 'Tavern Ground Floor', folder: 'Town' }
            },
            mapOrder: ['m1', 'm2'],
            activeMapId: 'm1',
            activeGMMapId: 'm1',
            playerMapOverrides: { Alice: 'm2' }
        };

        const fp1 = hasMapManagerDataChanged(camp, '');
        assert.ok(fp1, 'Returns valid initial fingerprint');

        // Same state returns false
        assert.equal(hasMapManagerDataChanged(camp, fp1), false, 'Returns false when state is unchanged');

        // Changing active GM map updates fingerprint
        camp.activeGMMapId = 'm2';
        const fp2 = hasMapManagerDataChanged(camp, fp1);
        assert.notEqual(fp2, false, 'Detects GM active map change');
        assert.notEqual(fp2, fp1);

        // Reordering maps updates fingerprint
        camp.mapOrder = ['m2', 'm1'];
        const fp3 = hasMapManagerDataChanged(camp, fp2);
        assert.notEqual(fp3, false, 'Detects map reorder');
        assert.notEqual(fp3, fp2);

        // Modifying map folder updates fingerprint
        camp.maps.m1.folder = 'Underdark';
        const fp4 = hasMapManagerDataChanged(camp, fp3);
        assert.notEqual(fp4, false, 'Detects map folder rename');
    });

    await t.test('escapeMapHtml cleanses XSS injection vectors in map names and folders', () => {
        const dirty = '<script>alert("xss")</script> & \'Castle\'';
        const clean = escapeMapHtml(dirty);
        assert.equal(clean, '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#039;Castle&#039;');
    });
});

test('Canvas Map Manager: Thumbnail Media Classification & Markup Rendering', async (t) => {
    await t.test('detectMapMediaType classifies video, gif, YouTube and static thumbnails correctly', () => {
        // Video file
        const videoRes = detectMapMediaType({ name: 'Animated Cave' }, 'https://assets.dndforged.io/maps/cave.webm');
        assert.equal(videoRes.isVideo, true);
        assert.equal(videoRes.isGif, false);
        assert.equal(videoRes.isYt, false);

        // GIF file
        const gifRes = detectMapMediaType({ name: 'Flickering Hearth' }, '/uploads/fireplace.gif?v=2');
        assert.equal(gifRes.isVideo, false);
        assert.equal(gifRes.isGif, true);
        assert.equal(gifRes.isYt, false);

        // YouTube URL
        const ytRes = detectMapMediaType({ name: 'Waterfall Stream' }, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
        assert.equal(ytRes.isVideo, false);
        assert.equal(ytRes.isYt, true);
        assert.ok(ytRes.resolvedThumb.includes('img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg'));

        // Static image
        const imgRes = detectMapMediaType({ name: 'Forest Path' }, '/maps/forest.webp');
        assert.equal(imgRes.isVideo, false);
        assert.equal(imgRes.isGif, false);
        assert.equal(imgRes.isYt, false);
    });

    await t.test('buildMapThumbnailMarkup generates correct video, gif canvas, and fallback elements', () => {
        const map = { name: 'Dragon Lair' };

        // Video thumbnail markup
        const videoHtml = buildMapThumbnailMarkup(map, 'https://cdn.example.com/lair.mp4', true, false);
        assert.ok(videoHtml.includes('<video class="map-thumb-video"'));
        assert.ok(videoHtml.includes('src="https://cdn.example.com/lair.mp4#t=0.001"'));
        assert.ok(videoHtml.includes('playsinline'));
        assert.ok(videoHtml.includes('muted'));

        // GIF thumbnail markup
        const gifHtml = buildMapThumbnailMarkup(map, 'https://cdn.example.com/lava.gif', false, true);
        assert.ok(gifHtml.includes('<canvas class="map-thumb-gif-canvas"'));
        assert.ok(gifHtml.includes('<img class="map-thumb-gif-img"'));

        // Empty thumbnail fallback
        const emptyHtml = buildMapThumbnailMarkup(map, '', false, false);
        assert.ok(emptyHtml.includes('fa-solid fa-map'));
    });
});
