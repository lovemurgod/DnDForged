import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

import {
    renderTokensLayer,
    renderTokenAurasPass,
    renderActiveDamageFXPass
} from '../vtt/js/canvas/tokens/vtt-canvas-token-renderer.js';
import { renderDrawingsPass } from '../vtt/js/canvas/vtt-canvas-drawings.js';
import { renderTraps } from '../vtt/js/canvas/vtt-canvas-traps.js';
import { renderNotePins } from '../vtt/js/canvas/vtt-canvas-tooltips-notes.js';
import { getTokenAtPoint } from '../vtt/js/canvas/vtt-canvas-interaction-tools.js';
import { isTokenBoundsVisible, isWallSegmentVisible } from '../vtt/js/canvas/vtt-canvas-visibility.js';

function createMockCtx(width = 800, height = 600) {
    const calls = [];
    const ctx = {
        canvas: { id: 'vtt-canvas-interaction', width, height },
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: 'left',
        textBaseline: 'alphabetic',
        shadowBlur: 0,
        shadowColor: '',
        save() {
            calls.push(['save']);
        },
        restore() {
            calls.push(['restore']);
        },
        clearRect(...args) {
            calls.push(['clearRect', ...args]);
        },
        beginPath() {
            calls.push(['beginPath']);
        },
        arc(...args) {
            calls.push(['arc', ...args]);
        },
        rect(...args) {
            calls.push(['rect', ...args]);
        },
        moveTo(...args) {
            calls.push(['moveTo', ...args]);
        },
        lineTo(...args) {
            calls.push(['lineTo', ...args]);
        },
        closePath() {
            calls.push(['closePath']);
        },
        fill() {
            calls.push(['fill']);
        },
        stroke() {
            calls.push(['stroke']);
        },
        setLineDash(...args) {
            calls.push(['setLineDash', ...args]);
        },
        fillText(...args) {
            calls.push(['fillText', ...args]);
        },
        fillRect(...args) {
            calls.push(['fillRect', ...args]);
        },
        strokeRect(...args) {
            calls.push(['strokeRect', ...args]);
        },
        translate(...args) {
            calls.push(['translate', ...args]);
        },
        scale(...args) {
            calls.push(['scale', ...args]);
        },
        rotate(...args) {
            calls.push(['rotate', ...args]);
        },
        drawImage(...args) {
            calls.push(['drawImage', ...args]);
        },
        createRadialGradient() {
            return { addColorStop() {} };
        },
        measureText(t) {
            return { width: (t || '').length * 7 };
        },
        getTransform() {
            return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
        },
        _calls: calls
    };
    return ctx;
}

test('Dynamic Lighting Element Visibility', async (t) => {
    await t.test(
        'renderTokensLayer hides token UI (health bars, names, conditions) and canvas FX when hidden by dynamic lighting',
        () => {
            const dom = new JSDOM(`
            <div id="canvas-container">
                <div id="vtt-html-overlays"></div>
                <div id="vtt-map-html-overlays"></div>
            </div>
            <div id="vtt-token-hud-layer"></div>
        `);
            global.document = dom.window.document;
            global.window = dom.window;

            const ctxInteraction = createMockCtx();
            const tokens = {
                tok_visible: {
                    id: 'tok_visible',
                    name: 'Visible Goblin',
                    x: 100,
                    y: 100,
                    hp: 7,
                    maxHp: 7,
                    showHealthBar: true,
                    showName: true,
                    layer: 'token',
                    isVisible: true
                },
                tok_hidden_fog: {
                    id: 'tok_hidden_fog',
                    name: 'Hidden Orc',
                    x: 500,
                    y: 500,
                    hp: 5,
                    maxHp: 15,
                    showHealthBar: true,
                    showName: true,
                    isPlayer: true,
                    fxOverlayEnabled: true,
                    layer: 'token',
                    isVisible: true
                }
            };

            renderTokensLayer({
                tokens,
                vtt: { role: 'PLAYER', username: 'p1' },
                isGmViewing: false,
                activeLayer: 'token',
                ctxInteraction,
                isPointVisible: (x, y) => x < 300 && y < 300,
                getTokenDrawDimensions: () => ({ drawW: 50, drawH: 50, tokenRadius: 25 })
            });

            const visibleUi = dom.window.document.getElementById('token_ui_tok_visible');
            assert.ok(visibleUi, 'Visible token UI should be created');
            assert.notEqual(visibleUi.style.display, 'none', 'Visible token UI should be shown');

            const hiddenUi = dom.window.document.getElementById('token_ui_tok_hidden_fog');
            assert.ok(
                !hiddenUi || hiddenUi.style.display === 'none',
                'Token UI (health bar, name) in fog must not be displayed'
            );

            // Ensure canvas FX (fxOverlayEnabled fill) was not drawn for tok_hidden_fog
            const arcCalls = ctxInteraction._calls.filter((c) => c[0] === 'arc');
            const hiddenArc = arcCalls.find((c) => c[1] === 525 && c[2] === 525);
            assert.equal(hiddenArc, undefined, 'Canvas FX for token in fog must not be drawn');
        }
    );

    await t.test('renderActiveDamageFXPass skips bursts outside dynamic lighting visibility', () => {
        const ctxInteraction = createMockCtx();
        const now = Date.now();
        const fxList = [
            { x: 100, y: 100, radius: 25, startTime: now - 50, duration: 1000, types: ['fire'] },
            { x: 600, y: 600, radius: 25, startTime: now - 50, duration: 1000, types: ['fire'] }
        ];
        const renderedCoords = [];
        renderActiveDamageFXPass(
            ctxInteraction,
            fxList,
            (_ctx, x, y) => {
                renderedCoords.push([x, y]);
            },
            { isPointVisible: (x, y) => x < 300 && y < 300 }
        );

        assert.deepEqual(renderedCoords, [[100, 100]]);
    });

    await t.test('renderDrawingsPass masks paint drawings with fogCanvas via destination-out', () => {
        const ctxInteraction = createMockCtx(800, 600);
        const offCanvas = { width: 800, height: 600 };
        const offCtx = createMockCtx(800, 600);
        const fogCanvas = { id: 'vtt-canvas-fog', width: 400, height: 300 };

        const drawings = {
            d1: {
                id: 'd1',
                type: 'rect',
                layer: 'token',
                x: 50,
                y: 50,
                w: 200,
                h: 200,
                strokeColor: '#ff0000',
                strokeWidth: 4
            }
        };

        renderDrawingsPass(
            'token',
            ctxInteraction,
            drawings,
            'token',
            'PLAYER',
            null,
            new Set(),
            null,
            offCanvas,
            offCtx,
            () => true,
            {},
            () => {},
            1,
            'select',
            fogCanvas
        );

        const maskDrawCall = offCtx._calls.find((c) => c[0] === 'drawImage' && c[1] === fogCanvas);
        assert.ok(maskDrawCall, 'Drawings must be masked by fogCanvas via offscreen destination-out');
        assert.equal(maskDrawCall[4], 800);
        assert.equal(maskDrawCall[5], 600);
        const compositeCall = ctxInteraction._calls.find((c) => c[0] === 'drawImage' && c[1] === offCanvas);
        assert.ok(compositeCall, 'Masked drawings must be composited onto ctxInteraction');
    });

    await t.test('renderTraps skips revealed traps outside dynamic lighting visibility', () => {
        const ctxInteraction = createMockCtx();
        const traps = [
            { id: 't1', name: 'Visible Trap', isRevealed: true, shape: 'circle', geom: { cx: 100, cy: 100, r: 20 } },
            { id: 't2', name: 'Fogged Trap', isRevealed: true, shape: 'circle', geom: { cx: 600, cy: 600, r: 20 } }
        ];

        renderTraps(ctxInteraction, traps, false, 1, (x, y) => x < 300 && y < 300);

        const textCalls = ctxInteraction._calls.filter((c) => c[0] === 'fillText').map((c) => c[1]);
        assert.equal(textCalls.length, 1);
        assert.match(textCalls[0], /Visible Trap/);
    });

    await t.test('renderNotePins skips player-visible notes outside dynamic lighting visibility', () => {
        const ctxInteraction = createMockCtx();
        const notes = [
            { id: 'n1', title: 'Visible Note', visibleToPlayers: true, x: 100, y: 100 },
            { id: 'n2', title: 'Fogged Note', visibleToPlayers: true, x: 600, y: 600 }
        ];

        renderNotePins(ctxInteraction, {
            vtt: { role: 'PLAYER' },
            isGmViewing: false,
            activeLayer: 'token',
            notes,
            isPointVisible: (x, y) => x < 300 && y < 300
        });

        const translateCalls = ctxInteraction._calls.filter((c) => c[0] === 'translate');
        assert.deepEqual(translateCalls, [['translate', 100, 100]]);
    });

    await t.test('vtt-canvas.js masks renderShapesPass with getActiveFogMaskCanvas and filters getNoteAtCoord', () => {
        const src = fs.readFileSync(path.join(process.cwd(), 'vtt/js/vtt-canvas.js'), 'utf8');
        assert.match(src, /function getActiveFogMaskCanvas\(\)/);
        assert.match(src, /const fogMask = getActiveFogMaskCanvas\(\);/);
        assert.match(src, /if \(note\.visibleToPlayers && isPointVisible\(note\.x, note\.y\)\) isInteractable = true;/);
    });

    await t.test(
        'Multi-point token sampling activates HUD, aura, damage FX, and click hit-testing when only a corner is lit',
        () => {
            if (!global.document?.getElementById('vtt-token-hud-layer')) {
                const dom = new JSDOM(`
                <div id="canvas-container">
                    <div id="vtt-html-overlays"></div>
                    <div id="vtt-map-html-overlays"></div>
                </div>
                <div id="vtt-token-hud-layer"></div>
            `);
                global.document = dom.window.document;
                global.window = dom.window;
            }
            global.document.getElementById('vtt-token-hud-layer').innerHTML = '';
            global.document.getElementById('vtt-html-overlays').innerHTML = '';

            // 2x2 token at (200, 200) -> size 100x100, center at (250, 250).
            // Only x < 230 is visible (left edge/corners at x=215 are lit, center at 250 is in fog).
            const isPointVisible = (x) => x < 230;
            assert.equal(isTokenBoundsVisible(200, 200, 100, 100, isPointVisible), true);
            assert.equal(isTokenBoundsVisible(300, 300, 100, 100, isPointVisible), false);

            const largeToken = {
                id: 'tok_large',
                name: 'Large Dragon',
                x: 200,
                y: 200,
                hp: 40,
                maxHp: 50,
                showHealthBar: true,
                showName: true,
                auraEnabled: true,
                auraRange: 10,
                layer: 'token',
                isVisible: true
            };
            const tokens = { tok_large: largeToken };
            const getDims = () => ({ drawW: 100, drawH: 100, tokenRadius: 50 });

            const ctxInteraction = createMockCtx();
            renderTokensLayer({
                tokens,
                vtt: { role: 'PLAYER', username: 'p1' },
                isGmViewing: false,
                activeLayer: 'token',
                ctxInteraction,
                isPointVisible,
                getTokenDrawDimensions: getDims
            });
            const largeUi = global.document.getElementById('token_ui_tok_large');
            assert.ok(largeUi && largeUi.style.display !== 'none', 'Partially-lit large token UI must be visible');

            const ctxFloor = createMockCtx();
            renderTokenAurasPass(
                ctxFloor,
                tokens,
                { size: 50, scale: 1, feetPerSquare: 5 },
                { role: 'PLAYER' },
                'token',
                { isPointVisible, getTokenDrawDimensions: getDims }
            );
            assert.ok(
                ctxFloor._calls.some((c) => c[0] === 'arc' && c[1] === 250 && c[2] === 250),
                'Partially-lit large token aura must render'
            );

            const burstCoords = [];
            renderActiveDamageFXPass(
                ctxInteraction,
                [
                    {
                        x: 250,
                        y: 250,
                        radius: 50,
                        tokenId: 'tok_large',
                        startTime: Date.now() - 20,
                        duration: 1000,
                        types: ['fire']
                    }
                ],
                (_ctx, x, y) => burstCoords.push([x, y]),
                { isPointVisible }
            );
            assert.deepEqual(burstCoords, [[250, 250]]);

            const clicked = getTokenAtPoint({ x: 215, y: 250 }, false, true, 0, {
                tokens,
                vtt: { role: 'PLAYER', username: 'p1' },
                activeLayer: 'token',
                isPointVisible,
                getTokenDrawDimensions: getDims
            });
            assert.equal(clicked?.id, 'tok_large', 'Partially-lit large token must be clickable');
        }
    );

    await t.test('renderTraps masks revealed traps with fogCanvas via destination-out', () => {
        const ctxInteraction = createMockCtx(800, 600);
        const offCanvas = { width: 800, height: 600 };
        const offCtx = createMockCtx(800, 600);
        const fogCanvas = { id: 'vtt-canvas-fog', width: 400, height: 300 };
        const traps = [
            {
                id: 't_wide',
                name: 'Wide Pit',
                isRevealed: true,
                shape: 'rect',
                geom: { x: 100, y: 100, w: 400, h: 100 }
            }
        ];

        renderTraps(ctxInteraction, traps, false, 1, {
            isPointVisible: () => false,
            fogCanvas,
            offDrawingCanvas: offCanvas,
            offDrawingCtx: offCtx
        });

        const maskDraw = offCtx._calls.find((c) => c[0] === 'drawImage' && c[1] === fogCanvas);
        assert.ok(maskDraw, 'Revealed traps must be masked by fogCanvas via offscreen destination-out');
        assert.equal(maskDraw[4], 800);
        assert.equal(maskDraw[5], 600);
        const compositeDraw = ctxInteraction._calls.find((c) => c[0] === 'drawImage' && c[1] === offCanvas);
        assert.ok(compositeDraw, 'Masked traps must be composited onto ctxInteraction');
    });

    await t.test(
        'isWallSegmentVisible detects wide doors/windows when midpoint is occluded but quarter-point is visible',
        () => {
            // Horizontal door from (0, 100) to (200, 100); midpoint (100, 100) is occluded, quarter-point (50, 100) is visible.
            const isPointVisible = (x) => x >= 40 && x <= 70;
            assert.equal(isWallSegmentVisible(0, 100, 200, 100, isPointVisible), true);
            assert.equal(
                isWallSegmentVisible(0, 100, 200, 100, () => false),
                false
            );
        }
    );
});
