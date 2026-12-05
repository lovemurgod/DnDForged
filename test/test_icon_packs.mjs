import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { ICON_PACKS, FA_ICON_CLASSES, getDamageIconKey, renderVttIconHtml } from '../vtt/js/vtt-icons.js';

test('VTT Switchable Local SVG Icon Packs', async (t) => {
    await t.test('all SVG files exist in both game-icons and svgrepo packs with valid SVG markup', () => {
        const keys = Object.keys(FA_ICON_CLASSES);
        assert.ok(keys.length >= 17, 'Should include at least the 17 core RPG/damage icons');

        for (const pack of ['game-icons', 'svgrepo']) {
            for (const key of keys) {
                const filePath = path.resolve('vtt/img/icons', pack, `${key}.svg`);
                assert.ok(fs.existsSync(filePath), `Missing ${pack}/${key}.svg`);
                const content = fs.readFileSync(filePath, 'utf8');
                assert.ok(content.includes('<svg'), `${pack}/${key}.svg contains <svg`);
                assert.ok(content.includes('currentColor'), `${pack}/${key}.svg uses currentColor`);
            }
        }
    });

    await t.test('renderVttIconHtml renders FontAwesome by default and local SVG masks for custom packs', () => {
        assert.ok(ICON_PACKS.fontawesome && ICON_PACKS['game-icons'] && ICON_PACKS.svgrepo);

        const faHtml = renderVttIconHtml('fire', { pack: 'fontawesome', color: '#ff6b35' });
        assert.ok(faHtml.includes('<i class="fa-solid fa-fire"'), 'FontAwesome renders <i> tag');
        assert.ok(faHtml.includes('color: #ff6b35;'), 'Preserves damage color');

        const giHtml = renderVttIconHtml('fire', { pack: 'game-icons', color: '#ff6b35' });
        assert.ok(giHtml.includes('class="vtt-pack-icon"'), 'Game-icons renders vtt-pack-icon span');
        assert.ok(giHtml.includes("url('img/icons/game-icons/fire.svg')"), 'Points to local game-icons SVG');
        assert.ok(giHtml.includes('color: #ff6b35;'), 'Preserves damage color');

        const srHtml = renderVttIconHtml('d20', { pack: 'svgrepo', extraClass: 'text-gradient-gold' });
        assert.ok(srHtml.includes('class="vtt-pack-icon text-gradient-gold"'), 'Preserves extra classes');
        assert.ok(srHtml.includes("url('img/icons/svgrepo/d20.svg')"), 'Points to local svgrepo SVG');
    });

    await t.test('getDamageIconKey normalizes all D&D damage & healing types', () => {
        assert.equal(getDamageIconKey('Fire'), 'fire');
        assert.equal(getDamageIconKey('Temp HP'), 'temphp');
        assert.equal(getDamageIconKey('Temporary Hit Points'), 'temphp');
        assert.equal(getDamageIconKey('Healing'), 'healing');
        assert.equal(getDamageIconKey('Unknown'), 'slashing');
    });

    await t.test('build-static-web and prepare-clean-release package vtt/img/icons', () => {
        const staticScript = fs.readFileSync(path.resolve('scripts/build-static-web.mjs'), 'utf8');
        const releaseScript = fs.readFileSync(path.resolve('scripts/prepare-clean-release.mjs'), 'utf8');
        assert.ok(staticScript.includes("'icons'"), 'build-static-web copies vtt/img/icons');
        assert.ok(releaseScript.includes("'icons'"), 'prepare-clean-release copies vtt/img/icons');
    });
});
