import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { computeWallAABB, WallSpatialIndex } from '../vtt/js/canvas/vtt-spatial-quadtree.js';
import { computeVisibilityPolygon } from '../vtt/js/canvas/vtt-canvas-visibility.js';
import { renderFogOfWarLayer, invalidateStaticFogCache } from '../vtt/js/canvas/vtt-canvas-fog.js';
import { computePortalSightFrustum, computeProjectedPortalData } from '../vtt/js/canvas/vtt-canvas-portals.js';
import { renderTokensLayer, invalidateTokenDomCache } from '../vtt/js/canvas/tokens/vtt-canvas-token-renderer.js';
import { setupSocketSync } from '../vtt/js/canvas/vtt-canvas-socket-sync.js';
import '../vtt/js/network/vtt-p2p-host-engine.js';

function createDomEnvironment() {
    const dom = new JSDOM(`
        <!DOCTYPE html>
        <html>
            <body>
                <div id="vtt-map-html-overlays"></div>
                <div id="vtt-html-overlays"></div>
                <div id="vtt-token-hud-layer"></div>
            </body>
        </html>
    `);
    const prevDocument = globalThis.document;
    const prevWindow = globalThis.window;
    globalThis.document = dom.window.document;
    globalThis.window = dom.window;
    return () => {
        invalidateTokenDomCache();
        globalThis.document = prevDocument;
        globalThis.window = prevWindow;
    };
}

test('computeWallAABB & WallSpatialIndex include swung-open hinged door bounds', () => {
    const hingedDoor = {
        id: 'door_hinged_1',
        type: 'door',
        x1: 500,
        y1: 500,
        x2: 600,
        y2: 500,
        hasHinge: true,
        hingeEndpoint: 1,
        swingAngle: 90,
        isOpen: true
    };

    // Swung 90 deg around (500, 500), endpoint 2 moves from (600, 500) to (500, 600)
    const aabb = computeWallAABB(hingedDoor, 10);
    assert.ok(aabb.maxY >= 610, `expected maxY >= 610 for swung door, got ${aabb.maxY}`);

    const index = new WallSpatialIndex(2000, 2000);
    index.rebuild([hingedDoor], 2000, 2000);

    // Query near the swung-open tip (500, 600) with a small sight radius that would miss (500..600, 500)
    const nearby = index.querySightRadius(500, 605, 15);
    assert.equal(nearby.length, 1);
    assert.equal(nearby[0].id, 'door_hinged_1');
});

test('computeVisibilityPolygon blocks rays near wall (t >= 1e-6) and preserves sub-pixel endpoints', () => {
    const walls = [
        { x1: 100.1, y1: 50, x2: 100.1, y2: 150, type: 'wall' },
        { x1: 100.4, y1: 150, x2: 100.4, y2: 250, type: 'wall' }
    ];
    // Origin placed 0.005px from wall at x=100.1 on a 1000px radius (t ~ 5e-6 < 0.0001)
    const poly = computeVisibilityPolygon(100.095, 100, 1000, 1000, 1000, 360, 0, null, walls, walls);
    assert.ok(poly.length >= 3);
    // Rays pointing right (+X) must not leak to x=1000
    const leakedRight = poly.some((pt) => pt.x > 110);
    assert.equal(leakedRight, false, 'ray should be blocked by wall even at t < 0.0001');
});

test('renderTokensLayer never hides layer:map assets via isLitVisible for players', () => {
    const cleanup = createDomEnvironment();
    try {
        const tokens = {
            map_bg: {
                id: 'map_bg',
                name: 'Dungeon Map',
                x: 0,
                y: 0,
                pixelWidth: 2000,
                pixelHeight: 1500,
                layer: 'map',
                isAsset: true,
                isBackground: true,
                img: '/assets/dungeon.png',
                zIndex: 0
            },
            map_prop: {
                id: 'map_prop',
                name: 'Carpet',
                x: 400,
                y: 400,
                pixelWidth: 100,
                pixelHeight: 100,
                layer: 'map',
                isAsset: true,
                img: '/assets/carpet.png',
                zIndex: 1
            },
            map_hidden_prop: {
                id: 'map_hidden_prop',
                name: 'Secret Trapdoor',
                x: 450,
                y: 450,
                pixelWidth: 50,
                pixelHeight: 50,
                layer: 'map',
                isAsset: true,
                hidden: true,
                img: '/assets/trapdoor.png',
                zIndex: 2
            }
        };

        renderTokensLayer({
            tokens,
            vtt: { role: 'Player', username: 'Hero' },
            isGmViewing: false,
            activeLayer: 'token',
            isPointVisible: () => false, // Simulate closed door blocking all 9 sample points
            getTokenDrawDimensions: (t) => ({
                drawW: t.pixelWidth || 50,
                drawH: t.pixelHeight || 50,
                tokenRadius: 25
            }),
            isRectInViewport: () => true
        });

        const bgNode = document.getElementById('asset_node_map_bg');
        const propNode = document.getElementById('asset_node_map_prop');
        const hiddenNode = document.getElementById('asset_node_map_hidden_prop');

        assert.ok(bgNode, 'map background node should exist');
        assert.equal(bgNode.style.display, 'block', 'map background must stay visible when doors close');
        assert.ok(propNode, 'placed map asset node should exist');
        assert.equal(propNode.style.display, 'block', 'placed map asset must stay visible beneath fog');
        assert.ok(hiddenNode, 'hidden map asset node should exist');
        assert.equal(hiddenNode.style.display, 'none', 'explicitly hidden map asset must remain hidden');
    } finally {
        cleanup();
    }
});

test('setupSocketSync campaign:patch map_meta syncs tokens, background, and weather without reload', () => {
    const handlers = {};
    const mockSocket = {
        id: 'sock_player_1',
        on: (ev, fn) => {
            handlers[ev] = fn;
        },
        emit: () => {}
    };

    const setBgCalls = [];
    const weatherCalls = [];
    let renderCount = 0;

    const vtt = {
        role: 'Player',
        username: 'Hero',
        socket: mockSocket,
        weatherEngine: {
            setWeather: (w) => weatherCalls.push(w)
        },
        campaignState: {
            activeMapId: 'map_1',
            maps: {
                map_1: {
                    id: 'map_1',
                    mapImage: '/old.png',
                    tokens: {}
                }
            }
        }
    };

    const ctx = {
        vtt,
        currentMapId: 'map_1',
        tokens: {},
        lastBroadcastedTokens: {},
        grid: { size: 50, scale: 1 },
        selectedTokenIds: new Set(),
        selectedTokenId: null,
        processTokenAnimReqs: () => {},
        setMapBackground: (url) => setBgCalls.push(url),
        renderAll: () => {
            renderCount++;
        },
        updatePreviewBanner: () => {}
    };

    setupSocketSync(ctx);

    handlers['campaign:patch']({
        scope: 'map_meta',
        mapId: 'map_1',
        updates: {
            mapImage: '/new-map.png',
            weather: { effects: [{ type: 'rain' }], saturation: 80 },
            tokens: {
                asset_1: { id: 'asset_1', layer: 'map', isAsset: true, img: '/prop.png' },
                gm_secret: { id: 'gm_secret', layer: 'gm', isAsset: true, img: '/secret.png' }
            }
        }
    });

    assert.ok(ctx.tokens.asset_1, 'map asset from map_meta patch should be synced into ctx.tokens');
    assert.equal(ctx.tokens.gm_secret, undefined, 'GM-layer token must not leak to player client');
    assert.equal(vtt.campaignState.maps.map_1.tokens, ctx.tokens, 'map tokens reference should stay aligned');
    assert.deepEqual(setBgCalls, ['/new-map.png']);
    assert.equal(weatherCalls.length, 1);
    assert.equal(renderCount, 1);
});

function createMock2dCtx(w = 1000, h = 1000) {
    return {
        canvas: { width: w, height: h },
        globalAlpha: 1,
        globalCompositeOperation: 'source-over',
        fillStyle: '',
        save() {},
        restore() {},
        scale() {},
        setTransform() {},
        clearRect() {},
        fillRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        clip() {},
        fill() {},
        drawImage() {},
        createRadialGradient() {
            return { addColorStop() {} };
        },
        createConicGradient() {
            return { addColorStop() {} };
        }
    };
}

test('renderFogOfWarLayer includes off-screen static lights in staticFogCache and invalidates _polyCache on resize', () => {
    invalidateStaticFogCache();
    const ctxFog = createMock2dCtx(1000, 1000);
    const scratchCtx = createMock2dCtx(512, 512);
    const light = { id: 'l1', x: 800, y: 800, lightBright: 20, lightDim: 20, lightAngle: 360, lightRotation: 0 };

    const baseOpts = {
        ctxFog,
        canvasFog: ctxFog.canvas,
        scratchLightCanvas: scratchCtx.canvas,
        ctxScratchLight: scratchCtx,
        vtt: {
            role: 'GM',
            campaignState: { maps: { m1: { lightingSettings: { fogOfWar: true } } } }
        },
        currentMapId: 'm1',
        tokens: {},
        lights: [light],
        walls: [],
        wallsVersion: 1,
        isRectInViewport: () => false // Off-screen static light must still be baked into staticFogCache
    };

    const res1 = renderFogOfWarLayer(1000, 1000, baseOpts);
    assert.equal(res1.litPolygons.length, 1, 'off-screen static light should still be rendered into staticFogCache');
    const firstKey = light._polyCache?.key;
    assert.ok(firstKey && firstKey.endsWith('_1000_1000'), 'light _polyCache key should include map width and height');

    // Resize map without changing wallsVersion
    ctxFog.canvas.width = 1200;
    ctxFog.canvas.height = 1200;
    renderFogOfWarLayer(1200, 1200, baseOpts);
    const secondKey = light._polyCache?.key;
    assert.ok(secondKey && secondKey.endsWith('_1200_1200'), 'light _polyCache key should update on map resize');
    invalidateStaticFogCache();
});

test('computePortalSightFrustum ignores see-through windows and computeProjectedPortalData bounds cache', () => {
    const portalA = {
        id: 'pA',
        shape: 'line',
        geom: { x1: 100, y1: 100, x2: 100, y2: 200 }
    };
    const portalB = {
        id: 'pB',
        shape: 'line',
        geom: { x1: 500, y1: 100, x2: 500, y2: 200 }
    };
    const seeThroughWindow = {
        id: 'win1',
        type: 'window',
        isSeeThrough: true,
        isOpen: false,
        x1: 150,
        y1: 50,
        x2: 150,
        y2: 250
    };

    const frustum = computePortalSightFrustum(portalA, { x: 50, y: 150 }, 300, [seeThroughWindow]);
    assert.ok(frustum && frustum.length >= 4);
    const maxX = Math.max(...frustum.map((p) => p.x));
    assert.ok(maxX > 200, `see-through window should not clip portal frustum (maxX=${maxX})`);

    // Exercise > 100 distinct source positions to verify bounded LRU without throwing
    for (let i = 0; i < 120; i++) {
        const proj = computeProjectedPortalData(portalA, portalB, { x: 50 + i, y: 150 }, 200, [], []);
        assert.ok(proj && proj.frustum);
    }
});

test('P2P host rejects non-GM door:toggle for secret doors', () => {
    const dispatched = [];
    const camp = {
        activeMapId: 'm1',
        maps: {
            m1: {
                id: 'm1',
                isPublic: true,
                walls: [{ id: 'secret_door', type: 'door', isSecret: true, isLocked: false, isOpen: false }]
            }
        }
    };
    const adapter = {
        id: 'host_1',
        username: 'GM',
        campaignState: camp,
        peers: new Map(),
        _dispatch: (ev, payload) => dispatched.push({ ev, payload }),
        saveCampaignState: () => {}
    };

    globalThis.VttP2PHostEngine.processEvent({
        adapter,
        event: 'door:toggle',
        args: [{ mapId: 'm1', wallId: 'secret_door' }],
        senderPeer: { id: 'p1', username: 'Player1', role: 'Player' }
    });
    assert.equal(camp.maps.m1.walls[0].isOpen, false, 'player must not toggle secret door');
    assert.equal(dispatched.length, 0);
});

test('computeVisibilityPolygon returns [] for beamArc <= 0 and blocks wrap-around walls with angular buckets', () => {
    const walls = [{ x1: 200, y1: 50, x2: 200, y2: 150, type: 'wall' }];
    assert.deepEqual(computeVisibilityPolygon(100, 100, 300, 500, 500, 0, 0, null, walls, walls), []);
    assert.deepEqual(computeVisibilityPolygon(100, 100, 300, 500, 500, -15, 0, null, walls, walls), []);

    // Wall crosses angle=0 (y=100) directly to the right of (100, 100)
    const poly = computeVisibilityPolygon(100, 100, 300, 500, 500, 360, 0, null, walls, walls);
    assert.ok(poly.length >= 3);
    const leakedRight = poly.some((pt) => pt.x > 205 && pt.y >= 60 && pt.y <= 140);
    assert.equal(leakedRight, false, 'angular-bucket raycaster must block rays across 0/2pi boundary');
});

test('renderFogOfWarLayer freezes token-attached light on updateOnDrop and invalidates staticFogCache on portal edits', () => {
    invalidateStaticFogCache();
    const ctxFog = createMock2dCtx(1000, 1000);
    const scratchCtx = createMock2dCtx(512, 512);
    const token = {
        id: 't1',
        x: 400,
        y: 400,
        isPlayer: true,
        sightRange: 60,
        lightEnabled: true,
        lightBright: 20,
        lightDim: 20,
        lightAngle: 360
    };

    renderFogOfWarLayer(1000, 1000, {
        ctxFog,
        canvasFog: ctxFog.canvas,
        scratchLightCanvas: scratchCtx.canvas,
        ctxScratchLight: scratchCtx,
        vtt: {
            role: 'GM',
            campaignState: { maps: { m1: { lightingSettings: { fogOfWar: true, updateOnDrop: true } } } }
        },
        currentMapId: 'm1',
        tokens: { t1: token },
        lights: [],
        walls: [],
        portals: [{ id: 'p1', shape: 'line', geom: { x1: 200, y1: 200, x2: 200, y2: 250 }, viewThrough: false }],
        wallsVersion: 1,
        dragTargetId: 't1',
        tokenDragOriginalPositions: { t1: { x: 100, y: 100 } },
        getTokenCenter: (t) => ({ x: t.x + 25, y: t.y + 25 }),
        getTokenDrawDimensions: () => ({ drawW: 50, drawH: 50, tokenRadius: 25 })
    });

    assert.ok(
        token._polyCache?.key?.startsWith('125.0_125.0_'),
        `expected frozen light origin 125.0_125.0 during updateOnDrop drag, got ${token._polyCache?.key}`
    );

    // Toggling portal viewThrough without changing portals.length must miss staticFogCache and recompute
    let clipCalls = 0;
    const origClip = ctxFog.clip;
    ctxFog.clip = () => {
        clipCalls++;
        origClip.call(ctxFog);
    };
    renderFogOfWarLayer(1000, 1000, {
        ctxFog,
        canvasFog: ctxFog.canvas,
        scratchLightCanvas: scratchCtx.canvas,
        ctxScratchLight: scratchCtx,
        vtt: {
            role: 'GM',
            campaignState: { maps: { m1: { lightingSettings: { fogOfWar: true, updateOnDrop: true } } } }
        },
        currentMapId: 'm1',
        tokens: { t1: { ...token, x: 100, y: 100 } },
        lights: [],
        walls: [],
        portals: [{ id: 'p1', shape: 'line', geom: { x1: 200, y1: 200, x2: 200, y2: 250 }, viewThrough: true }],
        wallsVersion: 1,
        getTokenCenter: (t) => ({ x: t.x + 25, y: t.y + 25 }),
        getTokenDrawDimensions: () => ({ drawW: 50, drawH: 50, tokenRadius: 25 })
    });
    assert.ok(clipCalls > 0, 'editing portal viewThrough should invalidate staticFogCache');
    invalidateStaticFogCache();
});
