import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

function setupDomEnv() {
    const dom = new JSDOM(
        `<!DOCTYPE html><html><body>
        <div id="vtt-canvas-viewport"></div>
        <div id="canvas-container">
            <canvas id="vtt-canvas-grid" width="1000" height="800"></canvas>
            <canvas id="vtt-canvas-portals" width="1000" height="800"></canvas>
            <canvas id="vtt-canvas-fog" width="1000" height="800"></canvas>
            <canvas id="vtt-canvas-interaction" width="1000" height="800"></canvas>
            <canvas id="vtt-canvas-hud" width="1000" height="800"></canvas>
        </div>
        <div id="vtt-html-overlays"></div>
        <div id="vtt-map-html-overlays"></div>
        <div id="vtt-map-bg-container"></div>
        <div id="vtt-token-hud-layer"></div>
    </body></html>`,
        { url: 'http://localhost/' }
    );

    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.localStorage = dom.window.localStorage;
    Object.defineProperty(dom.window.document, 'hidden', { value: false, configurable: true, writable: true });

    dom.window.HTMLCanvasElement.prototype.getContext = function () {
        return new Proxy(
            { canvas: this, filter: 'none' },
            {
                get(target, prop) {
                    if (prop in target) return target[prop];
                    return () => {};
                },
                set(target, prop, value) {
                    target[prop] = value;
                    return true;
                }
            }
        );
    };

    const interactionCanvas = dom.window.document.getElementById('vtt-canvas-interaction');
    interactionCanvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 800 });

    return dom;
}

test('PERF-01: Interaction Rendering Optimization (Overlay vs Full Render)', async (t) => {
    const dom = setupDomEnv();
    const { setupPointerInteraction } = await import('../vtt/js/canvas/vtt-canvas-interaction.js');

    function createInteractionHarness(lightingSettings = { updateOnDrop: true }, customDom = dom) {
        let renderAllCount = 0;
        let renderInteractionOnlyCount = 0;

        const tokens = {
            t1: {
                id: 't1',
                name: 'Hero',
                x: 100,
                y: 100,
                size: 1,
                layer: 'token',
                isPlayer: true,
                owner: 'Alice'
            }
        };

        const ctx = {
            vtt: {
                role: 'GM',
                username: 'GM',
                socket: { id: 'sock1', emit() {} },
                campaignState: {
                    maps: {
                        m1: {
                            id: 'm1',
                            lightingSettings,
                            tokens
                        }
                    }
                }
            },
            currentMapId: 'm1',
            canvasInteraction: customDom.window.document.getElementById('vtt-canvas-interaction'),
            tokens,
            walls: [{ x1: 200, y1: 200, x2: 400, y2: 200 }],
            lights: [],
            portals: [],
            traps: [],
            notes: [],
            shapes: {},
            drawings: {},
            grid: { size: 50, scale: 1 },
            panX: 0,
            panY: 0,
            zoom: 1,
            activeTool: 'select',
            activeLayer: 'token',
            selectedTokenIds: new Set(),
            selectedShapeIds: new Set(),
            selectedDrawingIds: new Set(),
            selectedNoteIds: new Set(),
            selectedWallIdxs: new Set(),
            selectedLightIds: new Set(),
            tokenDragOriginalPositions: {},
            tokenDragTrail: {},
            tokenAnimations: {},
            measureAnchorPoints: [],
            getTokenDrawDimensions: () => ({ drawW: 50, drawH: 50, tokenRadius: 25 }),
            getTokenAtPoint: (pt) =>
                pt && pt.x >= 100 && pt.x <= 150 && pt.y >= 100 && pt.y <= 150 ? tokens.t1 : null,
            isTokenControlledByPlayer: () => true,
            snapToGrid: (x, y) => ({ x, y }),
            snapToSmartGrid: (x, y) => ({ x, y }),
            processTokenAnimReqs: () => {
                renderAllCount++;
            },
            renderAll: () => {
                renderAllCount++;
            },
            renderInteractionOnly: () => {
                renderInteractionOnlyCount++;
            }
        };

        setupPointerInteraction(ctx);
        return {
            ctx,
            counts: () => ({ renderAllCount, renderInteractionOnlyCount }),
            resetCounts: () => {
                renderAllCount = 0;
                renderInteractionOnlyCount = 0;
            }
        };
    }

    function fireMouse(target, type, x, y, button = 0) {
        const evt = new dom.window.MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
            button
        });
        target.dispatchEvent(evt);
    }

    await t.test('Box selection uses renderInteractionOnly and triggers 0 renderAll calls', () => {
        const { ctx, counts } = createInteractionHarness();
        fireMouse(ctx.canvasInteraction, 'mousedown', 10, 10, 0);
        for (let i = 1; i <= 10; i++) {
            fireMouse(dom.window, 'mousemove', 10 + i * 10, 10 + i * 10, 0);
        }
        fireMouse(dom.window, 'mouseup', 110, 110, 0);

        const c = counts();
        assert.equal(c.renderAllCount, 0, 'Box selection must not trigger full renderAll/fog raycasting');
        assert.ok(c.renderInteractionOnlyCount >= 11, 'Box selection must update via renderInteractionOnly');
    });

    await t.test('Ruler measurement uses renderInteractionOnly and triggers 0 renderAll calls', () => {
        const { ctx, counts } = createInteractionHarness();
        ctx.activeTool = 'measure';
        fireMouse(ctx.canvasInteraction, 'mousedown', 50, 50, 0);
        for (let i = 1; i <= 10; i++) {
            fireMouse(dom.window, 'mousemove', 50 + i * 20, 50, 0);
        }
        fireMouse(dom.window, 'mouseup', 250, 50, 0);

        const c = counts();
        assert.equal(c.renderAllCount, 0, 'Ruler measurement must not trigger full renderAll/fog raycasting');
        assert.ok(c.renderInteractionOnlyCount >= 11, 'Ruler measurement must update via renderInteractionOnly');
    });

    await t.test('Shape preview uses renderInteractionOnly and triggers 0 renderAll calls', () => {
        const { ctx, counts } = createInteractionHarness();
        ctx.activeTool = 'shape';
        fireMouse(ctx.canvasInteraction, 'mousedown', 50, 50, 0);
        for (let i = 1; i <= 5; i++) {
            fireMouse(dom.window, 'mousemove', 50 + i * 20, 50 + i * 20, 0);
        }

        const c = counts();
        assert.equal(c.renderAllCount, 0, 'Shape preview must not trigger full renderAll/fog raycasting');
        assert.ok(c.renderInteractionOnlyCount >= 6);
    });

    await t.test(
        'Token drag with updateOnDrop=true defers renderAll until mouseup; updateOnDrop=false renders live',
        () => {
            // Case A: updateOnDrop = true (default)
            const dom1 = setupDomEnv();
            const h1 = createInteractionHarness({ updateOnDrop: true }, dom1);
            dom1.window.document
                .getElementById('vtt-canvas-interaction')
                .dispatchEvent(
                    new dom1.window.MouseEvent('mousedown', {
                        bubbles: true,
                        cancelable: true,
                        clientX: 125,
                        clientY: 125,
                        button: 0
                    })
                );
            h1.resetCounts();
            for (let i = 1; i <= 8; i++) {
                dom1.window.dispatchEvent(
                    new dom1.window.MouseEvent('mousemove', {
                        bubbles: true,
                        cancelable: true,
                        clientX: 125 + i * 10,
                        clientY: 125,
                        button: 0
                    })
                );
            }
            const duringDrag = h1.counts();
            assert.equal(
                duringDrag.renderAllCount,
                0,
                'Token drag with updateOnDrop=true must not re-raycast fog on move'
            );
            assert.equal(duringDrag.renderInteractionOnlyCount, 8);

            dom1.window.dispatchEvent(
                new dom1.window.MouseEvent('mouseup', {
                    bubbles: true,
                    cancelable: true,
                    clientX: 205,
                    clientY: 125,
                    button: 0
                })
            );
            assert.ok(h1.counts().renderAllCount >= 1, 'Token drop must trigger renderAll to update fog/LOS');

            // Case B: updateOnDrop = false (live fog drag)
            const dom2 = setupDomEnv();
            const h2 = createInteractionHarness({ updateOnDrop: false }, dom2);
            dom2.window.document
                .getElementById('vtt-canvas-interaction')
                .dispatchEvent(
                    new dom2.window.MouseEvent('mousedown', {
                        bubbles: true,
                        cancelable: true,
                        clientX: 125,
                        clientY: 125,
                        button: 0
                    })
                );
            h2.resetCounts();
            for (let i = 1; i <= 4; i++) {
                dom2.window.dispatchEvent(
                    new dom2.window.MouseEvent('mousemove', {
                        bubbles: true,
                        cancelable: true,
                        clientX: 125 + i * 10,
                        clientY: 125,
                        button: 0
                    })
                );
            }
            assert.equal(
                h2.counts().renderAllCount,
                4,
                'Token drag with updateOnDrop=false must trigger live renderAll'
            );
        }
    );
});

test('PERF-03: Token Renderer & Visual FX DOM Caching and Invalidation', async (t) => {
    const dom = setupDomEnv();
    const { renderTokensLayer, cleanupOrphanedTokenOverlays, invalidateTokenDomCache } =
        await import('../vtt/js/canvas/tokens/vtt-canvas-token-renderer.js');
    const { updateVisualFx, invalidateVisualFxDomCache } =
        await import('../vtt/js/canvas/tokens/vtt-canvas-visual-fx.js');
    const { teardownMapTransientState } = await import('../vtt/js/canvas/vtt-canvas-lifecycle.js');

    await t.test(
        'renderTokensLayer caches token DOM nodes, reduces getElementById queries, and invalidates on teardown',
        () => {
            invalidateTokenDomCache();
            const tokens = {};
            for (let i = 0; i < 40; i++) {
                tokens[`tok_${i}`] = {
                    id: `tok_${i}`,
                    name: `Goblin ${i}`,
                    x: (i % 10) * 60,
                    y: Math.floor(i / 10) * 60,
                    size: 1,
                    layer: 'token',
                    img: ''
                };
            }

            const origGetById = dom.window.document.getElementById.bind(dom.window.document);
            let getByIdCalls = 0;
            dom.window.document.getElementById = (id) => {
                getByIdCalls++;
                return origGetById(id);
            };

            const renderCtx = {
                tokens,
                ctxInteraction: dom.window.document.getElementById('vtt-canvas-interaction').getContext('2d'),
                vtt: { role: 'GM', campaignState: {} },
                activeLayer: 'token',
                grid: { size: 50, scale: 1 },
                getTokenDrawDimensions: () => ({ drawW: 50, drawH: 50, tokenRadius: 25 }),
                isRectInViewport: () => true
            };

            try {
                // Frame 1 (cold DOM cache)
                getByIdCalls = 0;
                renderTokensLayer(renderCtx);
                const coldCalls = getByIdCalls;

                // Frame 2 (warm DOM cache)
                getByIdCalls = 0;
                renderTokensLayer(renderCtx);
                const warmCalls = getByIdCalls;

                assert.ok(
                    warmCalls < coldCalls,
                    `Warm render getElementById calls (${warmCalls}) must be < cold (${coldCalls})`
                );
                assert.equal(
                    warmCalls,
                    0,
                    'Warm render with connected cached nodes should make 0 getElementById calls'
                );

                // Delete half the tokens and verify cleanupOrphanedTokenOverlays removes & invalidates them
                for (let i = 20; i < 40; i++) {
                    delete tokens[`tok_${i}`];
                }
                cleanupOrphanedTokenOverlays(tokens, true);
                assert.equal(origGetById('asset_node_tok_25'), null);
                assert.equal(origGetById('token_ui_tok_25'), null);

                // Map teardown invalidates remaining cached DOM nodes
                teardownMapTransientState({ vtt: { campaignState: { maps: {} } } });
                assert.equal(origGetById('asset_node_tok_0'), null);
                assert.equal(origGetById('token_ui_tok_0'), null);
            } finally {
                dom.window.document.getElementById = origGetById;
            }
        }
    );

    await t.test('updateVisualFx reuses glow DOM nodes across updates without destroy/recreate thrashing', () => {
        invalidateVisualFxDomCache();
        const tokens = {
            a1: { id: 'a1', x: 50, y: 50, layer: 'token', isAsset: false },
            a2: { id: 'a2', x: 150, y: 50, layer: 'token', isAsset: false },
            a3: { id: 'a3', x: 250, y: 50, layer: 'token', isAsset: false }
        };

        const origCreateEl = dom.window.document.createElement.bind(dom.window.document);
        let createCount = 0;
        dom.window.document.createElement = (tag) => {
            createCount++;
            return origCreateEl(tag);
        };

        const fxCtx = {
            vtt: {
                role: 'GM',
                campaignState: {
                    initiative: {
                        activeTurnIndex: 0,
                        combatants: [{ tokenIds: ['a1', 'a2', 'a3'] }]
                    }
                }
            },
            tokens,
            activeLayer: 'token',
            grid: { size: 50 },
            initiativeHoverTokenId: ['a1', 'a2'],
            panX: 0,
            panY: 0,
            zoom: 1,
            getTokenDrawDimensions: () => ({ drawW: 50, drawH: 50 }),
            getTokenCategory: () => 'player',
            getCategoryColor: () => '#007bff'
        };

        try {
            // Initial render allocates pool nodes
            updateVisualFx(fxCtx);
            const initialCreates = createCount;
            assert.ok(initialCreates > 0);

            // 15 subsequent renders must reuse existing nodes (0 createElement calls)
            createCount = 0;
            for (let i = 0; i < 15; i++) {
                tokens.a1.x = 50 + i * 2;
                updateVisualFx(fxCtx);
            }
            assert.equal(createCount, 0, 'updateVisualFx must reuse pooled glow nodes without recreating them');

            invalidateVisualFxDomCache();
        } finally {
            dom.window.document.createElement = origCreateEl;
        }
    });
});
