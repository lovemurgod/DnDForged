import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const mobileCss = fs.readFileSync(path.join(rootDir, 'vtt/css/vtt-mobile.css'), 'utf8');
const mobileAdapter = fs.readFileSync(path.join(rootDir, 'vtt/js/vtt-mobile-adapter.js'), 'utf8');
const dashboardCss = fs.readFileSync(path.join(rootDir, 'electron/ui/dashboard.css'), 'utf8');
const playwrightConfig = fs.readFileSync(path.join(rootDir, 'playwright.config.mjs'), 'utf8');

test('Mobile CSS resolves HUD overlaps (tools menu vs shape pill, combat pill vs coords, banners, landscape sidebar vs init)', () => {
    assert.match(mobileCss, /body:has\(#vtt-mobile-tools-menu\.active\)\s*#vtt-mobile-shape-pill/);
    assert.match(mobileCss, /body:has\(#vtt-mobile-combat-pill:not\(\.vtt-hidden\)\)\s*#vtt-coordinates-indicator/);
    assert.match(
        mobileCss,
        /#vtt-mobile-placement-banner\s*\{[^}]*top:\s*calc\(68px \+ env\(safe-area-inset-top,\s*0px\)\)/s
    );
    assert.match(
        mobileCss,
        /#vtt-mobile-install-banner\s*\{[^}]*bottom:\s*calc\(var\(--total-bottom-space,\s*56px\) \+ 68px\)/s
    );
    assert.match(
        mobileCss,
        /body:has\(#vtt-sidebar\.mobile-drawer-open\)\s*#vtt-initiative-carousel-container\s*\{[^}]*z-index:\s*840/s
    );
});

test('Mobile CSS resets --total-bottom-space in landscape, uses dvh, and respects safe-area insets', () => {
    assert.match(
        mobileCss,
        /@media screen and \(max-width:\s*900px\) and \(orientation:\s*landscape\)[\s\S]*--total-bottom-space:\s*0px;/
    );
    assert.match(mobileCss, /#map-create-panel\s*\{[^}]*max-height:\s*65dvh/s);
    assert.match(mobileCss, /\.mobile-paint-drawer-card\s*\{[^}]*max-height:\s*85dvh/s);
    assert.match(mobileCss, /#pc-character-builder-modal\s*\{[^}]*padding-top:\s*env\(safe-area-inset-top/s);
    assert.match(mobileCss, /\.mobile-init-sheet-panel\s*\{[^}]*env\(safe-area-inset-bottom/s);
});

test('Mobile CSS enforces >= 44px touch targets and restores Asset/Table mobile layouts', () => {
    assert.match(
        mobileCss,
        /\.mobile-drawer-back-btn,\s*\.mobile-drawer-close,\s*\.mobile-sheet-close-btn,\s*#pc-builder-close-btn,\s*\.vtt-sheet-close,\s*\.btn-mobile-spawn-token\s*\{[^}]*min-width:\s*44px[^}]*min-height:\s*44px/s
    );
    assert.match(mobileCss, /\.fast-dice\s*\{[^}]*min-width:\s*44px[^}]*min-height:\s*44px/s);
    assert.match(
        mobileCss,
        /\.asset-mobile-spawn-btn,\s*\.btn-mobile-spawn-asset\s*\{[^}]*display:\s*flex\s*!important[^}]*width:\s*44px\s*!important/s
    );
    assert.match(mobileCss, /#tab-assets\s+\.asset-grid\s*\{/);
    assert.match(mobileCss, /#tab-tables\s+\.roll-table-card,/);
});

test('Mobile JS & CSS handle iOS 16px inputs, radial dial landscape clamping, and scrollable ancestors in swipe dismiss', () => {
    assert.match(mobileCss, /#player-sheet-panel input:not\(\[type="checkbox"\]\)[^}]*font-size:\s*16px\s*!important/s);
    assert.match(
        mobileAdapter,
        /const isLandscape = window\.innerWidth > window\.innerHeight && isMobileViewport\(\);/
    );
    assert.match(mobileAdapter, /const rightReserve = isLandscape \? 72 : 8;/);
    assert.match(mobileAdapter, /\.map-manager-main,\s*\.import-pane,\s*#pc-builder-body/);
});

test('Dashboard CSS includes responsive breakpoints for Campaign Prep grids and modals', () => {
    assert.match(
        dashboardCss,
        /@media \(max-width:\s*960px\)[\s\S]*\.gm-campaigns-body[\s\S]*\.credentials-form-row[\s\S]*\.source-editor-layout[\s\S]*\.entity-studio-split-body/
    );
    assert.match(
        dashboardCss,
        /@media \(max-width:\s*960px\)[\s\S]*\.folder-row,\s*\.share-banner,\s*\.editor-header\s*\{[^}]*flex-wrap:\s*wrap/s
    );
    assert.match(dashboardCss, /@media \(max-width:\s*640px\)[\s\S]*\.form-grid-2,[\s\S]*\.ability-scores-grid/);
});

test('Playwright config assigns all mobile*.spec.mjs files to mobile-chrome project', () => {
    assert.match(playwrightConfig, /testIgnore:\s*\/\.\*mobile\.\*\\\.spec\\\.mjs\//);
    assert.match(playwrightConfig, /testMatch:\s*\/\.\*mobile\.\*\\\.spec\\\.mjs\//);
});
