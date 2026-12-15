// DnDForged Canvas Fog of War Subsystem
// Handles fog exploration masking, GM semi-translucent overlay, light cutouts, and raycast culling

import { computeVisibilityPolygon, getWallCoordinatesForRaycasting } from './vtt-canvas-visibility.js';
import { interpolateColors, getTokenEffectiveLightFacing } from './vtt-canvas-lighting.js';
import { checkLineIntersection } from './vtt-canvas-traps.js';
import { createNoise2D } from '../../vendor/simplex-noise.js';

// Deterministic PRNG so all clients share the same organic flame noise table
const lightNoise2D = createNoise2D(
    (() => {
        let s = 0x9e3779b9;
        return () => {
            s = (s * 1664525 + 1013904223) >>> 0;
            return s / 0x100000000;
        };
    })()
);

function hashLightId(id) {
    if (typeof id !== 'string' || !id) return 42;
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) {
        h ^= id.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return ((h >>> 0) % 10000) * 0.137;
}

export function computeLightAnimationState(light, nowSec) {
    let effectiveColor = light.lightColor;
    let radMultiplier = 1.0;

    if (light.animationType && light.animationType !== 'none') {
        const speed = light.animationSpeed || 1.0;
        const intensity = light.animationIntensity || 0.1;
        const seed = hashLightId(light.id);
        const phase = nowSec * speed * 2 + seed;

        if (light.animationType === 'flicker') {
            const jitter = lightNoise2D(nowSec * speed * 1.8, seed);
            radMultiplier = Math.max(0.7, 1.0 + jitter * intensity);
            if (jitter > 0 && effectiveColor) {
                const warmTint = light.animationColor2 || '#ffe082';
                effectiveColor = interpolateColors(effectiveColor, warmTint, Math.min(0.45, jitter * 0.45));
            }
        } else if (light.animationType === 'pulse') {
            const pulse = Math.sin(phase * 0.8) * intensity;
            radMultiplier = Math.max(0.7, 1.0 + pulse);
        } else if (light.animationType === 'color_shift') {
            const t = (Math.sin(phase * 0.9) + 1) / 2;
            effectiveColor = interpolateColors(light.lightColor, light.animationColor2 || '#ffe082', t);
            radMultiplier = 1.0 + Math.sin(phase * 1.8) * 0.05 * intensity;
        }
    }

    return { effectiveColor, radMultiplier };
}
import {
    computePortalSightFrustum,
    computeProjectedPortalData,
    invalidatePortalCaches,
    calcPortalCenter,
    getPortalNormalVector,
    isWallCoincidentWithPortal
} from './vtt-canvas-portals.js';

let lastFogWallsVersion = -1;
const staticFogCache = {
    key: null,
    canvas: null,
    ctx: null,
    visionPolygons: [],
    playerLosPolygons: [],
    staticLitPolygons: []
};

export function invalidateStaticFogCache() {
    staticFogCache.key = null;
    staticFogCache.canvas = null;
    staticFogCache.ctx = null;
    staticFogCache.visionPolygons = [];
    staticFogCache.playerLosPolygons = [];
    staticFogCache.staticLitPolygons = [];
}

export function renderFogOfWarLayer(width, height, options = {}) {
    const {
        ctxFog = null,
        canvasFog = null,
        scratchLightCanvas = null,
        ctxScratchLight = null,
        vtt = {},
        currentMapId = null,
        selectedTokenIds = new Set(),
        tokens = {},
        lights = [],
        portals = [],
        walls = [],
        wallsVersion = 1,
        grid = { size: 50, scale: 1, feetPerSquare: 5 },
        defaultSightRadius = 60,
        dragTargetId = null,
        tokenDragOriginalPositions = {},
        isRectInViewport = () => true,
        getTokenCenter = (t) => ({ x: t.x + 25, y: t.y + 25 }),
        getTokenDrawDimensions = () => ({ drawW: 50, drawH: 50, tokenRadius: 25 }),
        isTokenControlledByPlayer = () => true,
        checkLightingAnimationLoop = () => {},
        computeVisPolyFn = computeVisibilityPolygon,
        spatialIndex = null,
        wallSpatialIndex = null
    } = options;

    const activeSpatialIndex = spatialIndex || wallSpatialIndex;
    const isGM = options.isGM !== undefined ? options.isGM : vtt.role === 'GM';

    if (!ctxFog || !canvasFog) return [];

    if (wallsVersion !== lastFogWallsVersion) {
        invalidatePortalCaches();
        staticFogCache.key = null;
        lastFogWallsVersion = wallsVersion;
    }

    let gmVisionMode = options.gmTokenVisionMode || false;
    const useFogLod = width > 2500 || height > 2500;
    const fogScale = useFogLod ? 0.5 : 1.0;

    const currentMap = vtt.campaignState?.maps?.[currentMapId];
    const isFogEnabled = currentMap?.lightingSettings?.fogOfWar !== false;
    const isDaylightMode = currentMap?.lightingSettings?.daylightMode;
    const updateOnDrop = currentMap?.lightingSettings?.updateOnDrop !== false;
    const maxLosRadius = Math.max(width, height) * 1.5;

    const lightSources = Array.isArray(options.precomputedLightSources) ? options.precomputedLightSources : [];
    const nowSec = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    let anyLightHasAnimation = false;

    if (!Array.isArray(options.precomputedLightSources)) {
        Object.values(tokens).forEach((t) => {
            if (t.lightEnabled) {
                const { drawW, drawH } = getTokenDrawDimensions(t);
                let cx, cy;
                if (
                    updateOnDrop &&
                    dragTargetId &&
                    (dragTargetId === t.id || selectedTokenIds.has(t.id)) &&
                    tokenDragOriginalPositions[t.id]
                ) {
                    cx = tokenDragOriginalPositions[t.id].x + drawW / 2;
                    cy = tokenDragOriginalPositions[t.id].y + drawH / 2;
                } else {
                    const center = getTokenCenter(t);
                    cx = center.x;
                    cy = center.y;
                }
                const tokenRadius = Math.max(drawW, drawH) / 2;
                const animType = t.lightAnimationType || 'none';
                if (animType !== 'none') anyLightHasAnimation = true;
                lightSources.push({
                    id: t.id,
                    x: cx,
                    y: cy,
                    isToken: true,
                    tokenRadius: tokenRadius,
                    lightBright: parseFloat(t.lightBright) || 0,
                    lightDim: parseFloat(t.lightDim) || 0,
                    lightColor: t.lightColor || '#ffffff',
                    lightAngle: t.lightAngle !== undefined ? parseFloat(t.lightAngle) : 360,
                    lightRotation: getTokenEffectiveLightFacing(t),
                    animationType: animType,
                    animationSpeed: parseFloat(t.lightAnimationSpeed) || 1.0,
                    animationIntensity: parseFloat(t.lightAnimationIntensity) || 0.1,
                    animationColor2: t.lightAnimationColor2 || '#ffe082',
                    sourceEntity: t
                });
            }
        });

        lights.forEach((l) => {
            const animType = l.animationType || 'none';
            if (animType !== 'none') anyLightHasAnimation = true;
            lightSources.push({
                id: l.id,
                x: l.x,
                y: l.y,
                isToken: false,
                tokenRadius: 0,
                lightBright: parseFloat(l.lightBright) || 0,
                lightDim: parseFloat(l.lightDim) || 0,
                lightColor: l.lightColor || '#ffffff',
                lightAngle: l.lightAngle !== undefined ? parseFloat(l.lightAngle) : 360,
                lightRotation: l.lightRotation !== undefined ? parseFloat(l.lightRotation) : 0,
                animationType: animType,
                animationSpeed: parseFloat(l.animationSpeed) || 1.0,
                animationIntensity: parseFloat(l.animationIntensity) || 0.1,
                animationColor2: l.animationColor2 || '#ffe082',
                sourceEntity: l
            });
        });
    } else {
        anyLightHasAnimation = lightSources.some((l) => l.animationType && l.animationType !== 'none');
    }

    if (!isFogEnabled) {
        invalidateStaticFogCache();
        ctxFog.clearRect(0, 0, canvasFog.width, canvasFog.height);
        const needsFloorWashRedraw =
            !options.animatedTick ||
            lightSources.some((l) => {
                if (!l.animationType || l.animationType === 'none') return false;
                const c = (l.lightColor || '').toLowerCase();
                return (c && c !== '#ffffff' && c !== '#fff') || l.animationType === 'color_shift';
            });
        if (options.ctxFloor && needsFloorWashRedraw) {
            options.ctxFloor.save();
            if (typeof options.ctxFloor.setTransform === 'function') {
                options.ctxFloor.setTransform(1, 0, 0, 1, 0, 0);
            }
            options.ctxFloor.clearRect(
                0,
                0,
                options.ctxFloor.canvas ? options.ctxFloor.canvas.width : width,
                options.ctxFloor.canvas ? options.ctxFloor.canvas.height : height
            );
            options.ctxFloor.restore();
            renderLightFloorWashPass(options.ctxFloor, width, height, {
                ...options,
                precomputedLightSources: lightSources
            });
        }
        const emptyPolys = [];
        emptyPolys._floorWashUpdated = needsFloorWashRedraw;
        return emptyPolys;
    }

    if (vtt.role === 'GM' && gmVisionMode && selectedTokenIds.size === 0) {
        gmVisionMode = false;
        if (options.onGmVisionModeReset) options.onGmVisionModeReset();
    }

    const visionSources = Object.values(tokens).filter((token) => {
        const grantsVision = Boolean(
            token.hasVision ||
            token.isPlayer ||
            token.isCompanion ||
            token.characterId ||
            (token.characterId && vtt.campaignState?.characters?.[token.characterId]?.isPlayer)
        );
        if (vtt.isPresentationMode || options.isPresentationMode) {
            return grantsVision;
        }
        if (vtt.role === 'GM') {
            if (gmVisionMode && selectedTokenIds.size > 0) return selectedTokenIds.has(token.id);
            return grantsVision;
        }
        return grantsVision && isTokenControlledByPlayer(token, true);
    });

    const staticLights = lightSources.filter((l) => !l.animationType || l.animationType === 'none');
    const animatedLights = lightSources.filter((l) => l.animationType && l.animationType !== 'none');

    const dragToken = dragTargetId ? tokens?.[dragTargetId] : null;
    const dragAffectsFog = Boolean(
        dragToken &&
        (dragToken.hasVision ||
            dragToken.isPlayer ||
            (dragToken.sightRange || 0) > 0 ||
            (dragToken.lightBright || 0) > 0 ||
            (dragToken.lightDim || 0) > 0)
    );

    const canUseStaticCache =
        typeof document !== 'undefined' &&
        typeof ctxFog.drawImage === 'function' &&
        typeof ctxFog.setTransform === 'function' &&
        canvasFog.width > 0 &&
        canvasFog.height > 0 &&
        (!dragAffectsFog || updateOnDrop);

    const staticKey = !canUseStaticCache
        ? null
        : options.animatedTick && staticFogCache.canvas && staticFogCache.key
          ? staticFogCache.key
          : [
                currentMapId || '',
                canvasFog.width,
                canvasFog.height,
                vtt.role || '',
                gmVisionMode ? 1 : 0,
                isDaylightMode ? 1 : 0,
                vtt.isPresentationMode || options.isPresentationMode ? 1 : 0,
                wallsVersion,
                portals
                    .map(
                        (p) =>
                            `${p.id || ''}:${p.viewThrough ? 1 : 0}:${p.seeThrough ? 1 : 0}:${p.reflectMode || ''}:${p.isOneWay ? 1 : 0}:${p.targetPortalId || ''}:${p.facingAngle || 0}:${JSON.stringify(p.geom || {})}`
                    )
                    .join('|'),
                grid.size,
                grid.scale,
                grid.feetPerSquare,
                defaultSightRadius,
                visionSources
                    .map((s) => {
                        let cx, cy;
                        if (
                            updateOnDrop &&
                            dragTargetId &&
                            (dragTargetId === s.id || selectedTokenIds.has(s.id)) &&
                            tokenDragOriginalPositions[s.id]
                        ) {
                            const { drawW, drawH } = getTokenDrawDimensions(s);
                            cx = tokenDragOriginalPositions[s.id].x + drawW / 2;
                            cy = tokenDragOriginalPositions[s.id].y + drawH / 2;
                        } else {
                            const c = getTokenCenter(s);
                            cx = c.x;
                            cy = c.y;
                        }
                        return `${s.id}:${cx.toFixed(1)},${cy.toFixed(1)},${s.sightRange ?? ''},${s.visionAngle ?? ''},${s.rotation ?? ''}`;
                    })
                    .join('|'),
                staticLights
                    .map(
                        (l) =>
                            `${l.id}:${l.x.toFixed(1)},${l.y.toFixed(1)},${l.lightBright},${l.lightDim},${l.lightAngle},${l.lightRotation.toFixed(1)},${l.lightColor}`
                    )
                    .join('|')
            ].join(';');

    ctxFog.save();
    if (useFogLod) {
        ctxFog.scale(fogScale, fogScale);
    }

    let visionPolygons = [];
    let playerLosPolygons = [];
    let litPolygons = [];

    const isRestrictedByPlayerVision = vtt.role !== 'GM' || gmVisionMode;

    function drawLightsToFog(lightsList, cullToViewport = true) {
        if (!scratchLightCanvas || !ctxScratchLight || lightsList.length === 0) return;
        if (isRestrictedByPlayerVision && playerLosPolygons.length === 0) return;

        if (isRestrictedByPlayerVision) {
            ctxFog.save();
            ctxFog.beginPath();
            playerLosPolygons.forEach((poly) => {
                if (poly && poly.length > 2) {
                    ctxFog.moveTo(poly[0].x, poly[0].y);
                    for (let i = 1; i < poly.length; i++) {
                        ctxFog.lineTo(poly[i].x, poly[i].y);
                    }
                    ctxFog.closePath();
                }
            });
            if (typeof ctxFog.clip === 'function') {
                ctxFog.clip();
            }
        }

        lightsList.forEach((light) => {
            const tokenRadius = light.tokenRadius || 0;
            const baseBrightDist =
                (light.lightBright / (grid.feetPerSquare || 5)) * (grid.size || 50) * (grid.scale || 1);
            const baseDimDist = (light.lightDim / (grid.feetPerSquare || 5)) * (grid.size || 50) * (grid.scale || 1);

            const baseRadiusBright =
                baseBrightDist > 0 ? tokenRadius + baseBrightDist : light.isToken && baseDimDist > 0 ? tokenRadius : 0;
            const baseRadiusDim = baseDimDist > 0 ? baseRadiusBright + baseDimDist : baseRadiusBright;
            const nominalMaxRadius = Math.max(baseRadiusBright, baseRadiusDim);

            if (nominalMaxRadius <= 0) return;
            if (
                cullToViewport &&
                !isRectInViewport(
                    light.x - nominalMaxRadius,
                    light.y - nominalMaxRadius,
                    nominalMaxRadius * 2,
                    nominalMaxRadius * 2,
                    200
                )
            ) {
                return;
            }

            let { effectiveColor, radMultiplier } = computeLightAnimationState(light, nowSec);

            const radiusBright =
                baseBrightDist > 0
                    ? tokenRadius + baseBrightDist * radMultiplier
                    : light.isToken && baseDimDist > 0
                      ? tokenRadius
                      : 0;
            const radiusDim = baseDimDist > 0 ? radiusBright + baseDimDist * radMultiplier : radiusBright;
            const maxRadius = Math.max(radiusBright, radiusDim);
            if (maxRadius <= 0) return;

            const isAngular = typeof light.lightAngle === 'number' && light.lightAngle < 360 && light.lightAngle > 0;

            const cacheKey = `${light.x.toFixed(1)}_${light.y.toFixed(1)}_${light.lightAngle}_${light.lightRotation.toFixed(1)}_${nominalMaxRadius.toFixed(1)}_${wallsVersion}_${width}_${height}`;
            let visibilityPolygon;
            if (light.sourceEntity && light.sourceEntity._polyCache && light.sourceEntity._polyCache.key === cacheKey) {
                visibilityPolygon = light.sourceEntity._polyCache.polygon;
            } else {
                visibilityPolygon = computeVisPolyFn(
                    light.x,
                    light.y,
                    nominalMaxRadius,
                    width,
                    height,
                    light.lightAngle,
                    light.lightRotation,
                    null,
                    null,
                    walls,
                    activeSpatialIndex
                );
                if (light.sourceEntity) {
                    light.sourceEntity._polyCache = { key: cacheKey, polygon: visibilityPolygon };
                }
            }
            if (!visibilityPolygon || visibilityPolygon.length < 3) return;

            litPolygons.push(visibilityPolygon);

            const d = Math.max(16, Math.ceil(maxRadius * 2));
            if (scratchLightCanvas.width < d || scratchLightCanvas.height < d) {
                scratchLightCanvas.width = Math.max(1024, Math.ceil(d / 512) * 512);
                scratchLightCanvas.height = Math.max(1024, Math.ceil(d / 512) * 512);
            }
            ctxScratchLight.clearRect(0, 0, d, d);

            const centerX = maxRadius;
            const centerY = maxRadius;

            const grad = ctxScratchLight.createRadialGradient
                ? ctxScratchLight.createRadialGradient(centerX, centerY, 0, centerX, centerY, maxRadius)
                : null;
            const innerStop = Math.min(1.0, Math.max(0.0, tokenRadius / maxRadius));
            const brightStop = Math.min(1.0, Math.max(0.0, radiusBright / maxRadius));

            if (grad) {
                if (baseBrightDist > 0) {
                    grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
                    if (brightStop < 1.0) {
                        grad.addColorStop(brightStop, 'rgba(255, 255, 255, 1.0)');
                        grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
                    } else {
                        grad.addColorStop(1.0, 'rgba(255, 255, 255, 1.0)');
                    }
                } else {
                    grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
                    if (innerStop > 0 && innerStop < 1.0) {
                        grad.addColorStop(innerStop, 'rgba(255, 255, 255, 1.0)');
                        grad.addColorStop(Math.min(1.0, innerStop + 0.01), 'rgba(255, 255, 255, 0.85)');
                    }
                    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
                }
                ctxScratchLight.fillStyle = grad;
                ctxScratchLight.fillRect(0, 0, d, d);
            }

            if (isAngular && typeof ctxScratchLight.createConicGradient === 'function') {
                const facingRad = ((light.lightRotation || 0) * Math.PI) / 180;
                const arcRad = (light.lightAngle * Math.PI) / 180;
                const featherRad = Math.min(arcRad * 0.2, (12 * Math.PI) / 180);

                const conic = ctxScratchLight.createConicGradient(facingRad - Math.PI, centerX, centerY);
                const halfArcNorm = arcRad / 2 / (2 * Math.PI);
                const featherNorm = featherRad / (2 * Math.PI);
                const centerStop = 0.5;

                const startAngleNorm = Math.max(0, centerStop - halfArcNorm);
                const solidStartNorm = Math.min(1, startAngleNorm + featherNorm);
                const solidEndNorm = Math.max(0, centerStop + halfArcNorm - featherNorm);
                const endAngleNorm = Math.min(1, centerStop + halfArcNorm);

                conic.addColorStop(0, 'rgba(0, 0, 0, 0)');
                if (startAngleNorm > 0) conic.addColorStop(startAngleNorm, 'rgba(0, 0, 0, 0)');
                conic.addColorStop(solidStartNorm, 'rgba(255, 255, 255, 1.0)');
                conic.addColorStop(solidEndNorm, 'rgba(255, 255, 255, 1.0)');
                conic.addColorStop(endAngleNorm, 'rgba(0, 0, 0, 0)');
                if (endAngleNorm < 1) conic.addColorStop(1, 'rgba(0, 0, 0, 0)');

                ctxScratchLight.globalCompositeOperation = 'destination-in';
                ctxScratchLight.fillStyle = conic;
                ctxScratchLight.fillRect(0, 0, d, d);
                ctxScratchLight.globalCompositeOperation = 'source-over';
            }

            ctxFog.save();
            ctxFog.beginPath();
            ctxFog.moveTo(visibilityPolygon[0].x, visibilityPolygon[0].y);
            for (let i = 1; i < visibilityPolygon.length; i++) {
                ctxFog.lineTo(visibilityPolygon[i].x, visibilityPolygon[i].y);
            }
            ctxFog.closePath();
            if (typeof ctxFog.clip === 'function') {
                ctxFog.clip();
            }

            ctxFog.globalCompositeOperation = 'destination-out';
            ctxFog.drawImage(scratchLightCanvas, 0, 0, d, d, light.x - maxRadius, light.y - maxRadius, d, d);
            ctxFog.restore();

            if (!options.ctxFloor && effectiveColor && effectiveColor !== '#ffffff') {
                ctxFog.save();
                ctxFog.beginPath();
                ctxFog.moveTo(visibilityPolygon[0].x, visibilityPolygon[0].y);
                for (let i = 1; i < visibilityPolygon.length; i++) {
                    ctxFog.lineTo(visibilityPolygon[i].x, visibilityPolygon[i].y);
                }
                ctxFog.closePath();
                if (typeof ctxFog.clip === 'function') {
                    ctxFog.clip();
                }

                ctxFog.globalCompositeOperation = 'source-over';

                let r = 255,
                    g = 255,
                    b = 255;
                if (effectiveColor.startsWith('rgb')) {
                    const parts = effectiveColor.match(/\d+/g);
                    if (parts && parts.length >= 3) {
                        r = parseInt(parts[0], 10);
                        g = parseInt(parts[1], 10);
                        b = parseInt(parts[2], 10);
                    }
                } else {
                    const hex = effectiveColor.replace('#', '');
                    r = parseInt(hex.substring(0, 2), 16) || 255;
                    g = parseInt(hex.substring(2, 4), 16) || 255;
                    b = parseInt(hex.substring(4, 6), 16) || 255;
                }

                const tintGrad = ctxFog.createRadialGradient
                    ? ctxFog.createRadialGradient(light.x, light.y, 0, light.x, light.y, maxRadius)
                    : null;
                if (tintGrad) {
                    tintGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.35)`);
                    if (baseBrightDist > 0 && brightStop < 1.0) {
                        tintGrad.addColorStop(brightStop, `rgba(${r}, ${g}, ${b}, 0.20)`);
                    }
                    tintGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.0)`);
                    ctxFog.fillStyle = tintGrad;
                    ctxFog.fill();
                }
                ctxFog.restore();
            }
        });

        if (isRestrictedByPlayerVision) {
            ctxFog.restore();
        }
    }

    const cacheHit = Boolean(staticKey && staticFogCache.key === staticKey && staticFogCache.canvas);
    if (cacheHit) {
        ctxFog.save();
        ctxFog.setTransform(1, 0, 0, 1, 0, 0);
        ctxFog.clearRect(0, 0, canvasFog.width, canvasFog.height);
        ctxFog.drawImage(staticFogCache.canvas, 0, 0);
        ctxFog.restore();
        visionPolygons = staticFogCache.visionPolygons.slice();
        playerLosPolygons = staticFogCache.playerLosPolygons;
        litPolygons = staticFogCache.staticLitPolygons.slice();
    } else {
        ctxFog.clearRect(0, 0, width, height);

        if (vtt.role === 'GM') {
            ctxFog.fillStyle = gmVisionMode ? 'rgba(0, 0, 0, 0.7)' : 'rgba(0, 0, 0, 0.25)';
            ctxFog.fillRect(0, 0, width, height);
        } else {
            ctxFog.fillStyle = '#000000';
            ctxFog.fillRect(0, 0, width, height);
        }

        ctxFog.globalCompositeOperation = 'destination-out';

        visionSources.forEach((source) => {
            let cx, cy;
            const { drawW, drawH, tokenRadius } = getTokenDrawDimensions(source);

            if (
                updateOnDrop &&
                dragTargetId &&
                (dragTargetId === source.id || selectedTokenIds.has(source.id)) &&
                tokenDragOriginalPositions[source.id]
            ) {
                cx = tokenDragOriginalPositions[source.id].x + drawW / 2;
                cy = tokenDragOriginalPositions[source.id].y + drawH / 2;
            } else {
                const center = getTokenCenter(source);
                cx = center.x;
                cy = center.y;
            }

            // Calculate token's personal unobstructed Line of Sight (LOS) polygon across the map (stopping at walls)
            const losCacheKey = `${cx.toFixed(1)}_${cy.toFixed(1)}_los_${wallsVersion}_${width}_${height}`;
            const losCacheMap = (renderFogOfWarLayer._losPolyWeakMap =
                renderFogOfWarLayer._losPolyWeakMap || new WeakMap());
            const cachedLos = losCacheMap.get(source);
            let losPolygon;
            if (cachedLos && cachedLos.key === losCacheKey) {
                losPolygon = cachedLos.polygon;
            } else {
                losPolygon = computeVisPolyFn(
                    cx,
                    cy,
                    maxLosRadius,
                    width,
                    height,
                    360,
                    0,
                    null,
                    null,
                    walls,
                    activeSpatialIndex
                );
                losCacheMap.set(source, { key: losCacheKey, polygon: losPolygon });
            }
            if (losPolygon && losPolygon.length > 2) {
                playerLosPolygons.push(losPolygon);
            }

            let sightRange = source.sightRange !== undefined ? parseInt(source.sightRange) : defaultSightRadius;
            if (isDaylightMode) sightRange = 99999;

            const sightDistPx = (sightRange / (grid.feetPerSquare || 5)) * (grid.size || 50) * (grid.scale || 1);
            const radius = sightRange > 0 ? tokenRadius + sightDistPx : isDaylightMode ? 99999 : 0;

            if (radius <= 0) return;

            const cacheKey = `${cx.toFixed(1)}_${cy.toFixed(1)}_${radius.toFixed(1)}_${wallsVersion}_${width}_${height}`;
            const polyCacheMap = (renderFogOfWarLayer._polyWeakMap = renderFogOfWarLayer._polyWeakMap || new WeakMap());
            const cachedPoly = polyCacheMap.get(source);
            let visibilityPolygon;
            if (isDaylightMode || radius >= maxLosRadius) {
                visibilityPolygon = losPolygon;
            } else if (cachedPoly && cachedPoly.key === cacheKey) {
                visibilityPolygon = cachedPoly.polygon;
            } else {
                visibilityPolygon = computeVisPolyFn(
                    cx,
                    cy,
                    radius,
                    width,
                    height,
                    360,
                    0,
                    null,
                    null,
                    walls,
                    activeSpatialIndex
                );
                polyCacheMap.set(source, { key: cacheKey, polygon: visibilityPolygon });
            }

            if (visibilityPolygon && visibilityPolygon.length > 2) {
                visionPolygons.push(visibilityPolygon);

                ctxFog.beginPath();
                ctxFog.moveTo(visibilityPolygon[0].x, visibilityPolygon[0].y);
                for (let i = 1; i < visibilityPolygon.length; i++) {
                    ctxFog.lineTo(visibilityPolygon[i].x, visibilityPolygon[i].y);
                }
                ctxFog.closePath();

                if (isDaylightMode) {
                    ctxFog.fillStyle = 'rgba(255, 255, 255, 1.0)';
                } else {
                    const innerRadius = Math.max(tokenRadius, tokenRadius + sightDistPx * 0.8);
                    const grad = ctxFog.createRadialGradient
                        ? ctxFog.createRadialGradient(cx, cy, innerRadius, cx, cy, radius)
                        : null;
                    if (grad) {
                        grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
                        grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
                        ctxFog.fillStyle = grad;
                    } else {
                        ctxFog.fillStyle = 'rgba(255, 255, 255, 1.0)';
                    }
                }
                ctxFog.fill();
            }

            // Carve active portal line-of-sight frustums and reflect stencils visible to this token
            if (Array.isArray(portals) && portals.length > 0) {
                portals.forEach((portal) => {
                    const isReflect = portal.reflectMode === 'one-way' || portal.reflectMode === 'two-way';
                    const isViewThrough = !!(portal.viewThrough || portal.seeThrough);
                    if (!isReflect && !isViewThrough) return;

                    const centerA = calcPortalCenter(portal);
                    const vInX = centerA.x - cx;
                    const vInY = centerA.y - cy;
                    const distToA = Math.hypot(vInX, vInY);
                    if (distToA > radius && !isDaylightMode) return;

                    let blocked = false;
                    const candidateWalls =
                        activeSpatialIndex && typeof activeSpatialIndex.querySightRadius === 'function'
                            ? activeSpatialIndex.querySightRadius(cx, cy, distToA)
                            : walls;
                    for (let i = 0; i < candidateWalls.length; i++) {
                        const w = candidateWalls[i];
                        if (isWallCoincidentWithPortal(w, portal)) continue;
                        const coords = getWallCoordinatesForRaycasting(w, cx, cy);
                        if (!coords) continue;
                        if (
                            checkLineIntersection(
                                { x: cx, y: cy },
                                centerA,
                                { x: coords.x1, y: coords.y1 },
                                { x: coords.x2, y: coords.y2 }
                            )
                        ) {
                            blocked = true;
                            break;
                        }
                    }
                    if (blocked) return;

                    if (!portal.isRadial && portal.isOneWay) {
                        const normA = getPortalNormalVector(portal);
                        const distNormA = (cx - centerA.x) * normA.dx + (cy - centerA.y) * normA.dy;
                        if (distNormA < -2) return;
                        if (distToA > 25 && vInX * normA.dx + vInY * normA.dy >= 0) return;
                    }

                    if (isReflect) {
                        ctxFog.save();
                        ctxFog.beginPath();
                        const gA = portal.geom;
                        if (portal.shape === 'circle' && gA) {
                            ctxFog.arc(centerA.x, centerA.y, gA.r !== undefined ? gA.r : 25, 0, Math.PI * 2);
                        } else if (portal.shape === 'rect' && gA) {
                            ctxFog.rect(gA.x, gA.y, gA.w, gA.h);
                        } else if (portal.shape === 'polygon' && gA?.points?.length >= 3) {
                            ctxFog.moveTo(gA.points[0].x, gA.points[0].y);
                            for (let pi = 1; pi < gA.points.length; pi++)
                                ctxFog.lineTo(gA.points[pi].x, gA.points[pi].y);
                            ctxFog.closePath();
                        } else {
                            ctxFog.arc(centerA.x, centerA.y, 25, 0, Math.PI * 2);
                        }
                        ctxFog.fillStyle = 'rgba(255, 255, 255, 1.0)';
                        ctxFog.fill();
                        ctxFog.restore();
                    } else if (isViewThrough) {
                        const remainingSight = (isDaylightMode ? 99999 : radius) - distToA;
                        if (remainingSight > 10) {
                            const targetMapId = portal.targetMapId || currentMapId;
                            let targetPortal = null;
                            let targetWalls = walls;
                            if (targetMapId === currentMapId) {
                                targetPortal = portals.find((p) => p.id === portal.targetPortalId);
                            } else if (vtt?.campaignState?.maps?.[targetMapId]) {
                                const tMap = vtt.campaignState.maps[targetMapId];
                                targetPortal = tMap?.portals?.find((p) => p.id === portal.targetPortalId);
                                targetWalls = tMap?.walls || [];
                            }

                            if (targetPortal) {
                                const projData = computeProjectedPortalData(
                                    portal,
                                    targetPortal,
                                    { x: cx, y: cy },
                                    remainingSight,
                                    walls,
                                    targetWalls,
                                    {}
                                );
                                if (projData && projData.frustum && projData.frustum.length >= 3) {
                                    ctxFog.save();
                                    ctxFog.beginPath();
                                    ctxFog.moveTo(projData.frustum[0].x, projData.frustum[0].y);
                                    for (let fi = 1; fi < projData.frustum.length; fi++) {
                                        ctxFog.lineTo(projData.frustum[fi].x, projData.frustum[fi].y);
                                    }
                                    ctxFog.closePath();

                                    // Strictly clip fog clearing to the target room's visible floor
                                    if (Array.isArray(projData.room2VisPoly) && projData.room2VisPoly.length >= 3) {
                                        ctxFog.clip();
                                        ctxFog.translate(centerA.x, centerA.y);
                                        if (projData.thetaRot !== 0) ctxFog.rotate(projData.thetaRot);
                                        ctxFog.translate(-projData.centerB.x, -projData.centerB.y);
                                        ctxFog.beginPath();
                                        ctxFog.moveTo(projData.room2VisPoly[0].x, projData.room2VisPoly[0].y);
                                        for (let pi = 1; pi < projData.room2VisPoly.length; pi++) {
                                            ctxFog.lineTo(projData.room2VisPoly[pi].x, projData.room2VisPoly[pi].y);
                                        }
                                        ctxFog.closePath();
                                        ctxFog.fillStyle = 'rgba(255, 255, 255, 1.0)';
                                        ctxFog.fill();
                                    } else {
                                        ctxFog.fillStyle = 'rgba(255, 255, 255, 1.0)';
                                        ctxFog.fill();
                                    }
                                    ctxFog.restore();
                                }
                            } else {
                                const frustum = computePortalSightFrustum(
                                    portal,
                                    { x: cx, y: cy },
                                    remainingSight,
                                    walls
                                );
                                if (frustum && frustum.length >= 3) {
                                    ctxFog.save();
                                    ctxFog.beginPath();
                                    ctxFog.moveTo(frustum[0].x, frustum[0].y);
                                    for (let fi = 1; fi < frustum.length; fi++) {
                                        ctxFog.lineTo(frustum[fi].x, frustum[fi].y);
                                    }
                                    ctxFog.closePath();
                                    ctxFog.fillStyle = 'rgba(255, 255, 255, 1.0)';
                                    ctxFog.fill();
                                    ctxFog.restore();
                                }
                            }
                        }
                    }
                });
            }
        });

        drawLightsToFog(staticLights, false);

        if (staticKey) {
            if (!staticFogCache.canvas) {
                staticFogCache.canvas = document.createElement('canvas');
                staticFogCache.ctx = staticFogCache.canvas.getContext('2d');
            }
            if (staticFogCache.ctx) {
                if (
                    staticFogCache.canvas.width !== canvasFog.width ||
                    staticFogCache.canvas.height !== canvasFog.height
                ) {
                    staticFogCache.canvas.width = canvasFog.width;
                    staticFogCache.canvas.height = canvasFog.height;
                } else {
                    staticFogCache.ctx.clearRect(0, 0, staticFogCache.canvas.width, staticFogCache.canvas.height);
                }
                staticFogCache.ctx.drawImage(canvasFog, 0, 0);
                staticFogCache.key = staticKey;
                staticFogCache.visionPolygons = visionPolygons.slice();
                staticFogCache.playerLosPolygons = playerLosPolygons;
                staticFogCache.staticLitPolygons = litPolygons.slice();
            }
        }
    }

    drawLightsToFog(animatedLights, true);

    const needsFloorWashRedraw =
        !options.animatedTick ||
        animatedLights.some((l) => {
            const c = (l.lightColor || '').toLowerCase();
            return (c && c !== '#ffffff' && c !== '#fff') || l.animationType === 'color_shift';
        });

    if (options.ctxFloor && needsFloorWashRedraw) {
        options.ctxFloor.save();
        if (typeof options.ctxFloor.setTransform === 'function') {
            options.ctxFloor.setTransform(1, 0, 0, 1, 0, 0);
        }
        options.ctxFloor.clearRect(
            0,
            0,
            options.ctxFloor.canvas ? options.ctxFloor.canvas.width : width,
            options.ctxFloor.canvas ? options.ctxFloor.canvas.height : height
        );
        options.ctxFloor.restore();
        renderLightFloorWashPass(options.ctxFloor, width, height, {
            ...options,
            playerLosPolygons,
            precomputedLightSources: lightSources
        });
    }

    if (anyLightHasAnimation) {
        checkLightingAnimationLoop();
    }

    ctxFog.globalCompositeOperation = 'source-over';
    ctxFog.restore();
    visionPolygons.playerLosPolygons = playerLosPolygons;
    visionPolygons.litPolygons = litPolygons;
    visionPolygons._floorWashUpdated = needsFloorWashRedraw;
    return visionPolygons;
}

export function renderLightFloorWashPass(ctxFloor, width, height, options = {}) {
    if (!ctxFloor) return;
    const {
        vtt = {},
        tokens = {},
        lights = [],
        walls = [],
        wallsVersion = 1,
        grid = { size: 50, scale: 1, feetPerSquare: 5 },
        isRectInViewport = () => true,
        getTokenCenter = (t) => ({ x: t.x + 25, y: t.y + 25 }),
        getTokenDrawDimensions = () => ({ drawW: 50, drawH: 50, tokenRadius: 25 }),
        computeVisPolyFn = computeVisibilityPolygon,
        spatialIndex = null,
        wallSpatialIndex = null,
        playerLosPolygons = null,
        checkLightingAnimationLoop = () => {}
    } = options;

    const activeSpatialIndex = spatialIndex || wallSpatialIndex;
    const isGM = options.isGM !== undefined ? options.isGM : vtt.role === 'GM';
    const lightSources = Array.isArray(options.precomputedLightSources) ? options.precomputedLightSources : [];
    const nowSec = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    let anyLightHasAnimation = false;

    if (!Array.isArray(options.precomputedLightSources)) {
        Object.values(tokens).forEach((t) => {
            if (t.lightEnabled) {
                const center = getTokenCenter(t);
                const { drawW, drawH } = getTokenDrawDimensions(t);
                const tokenRadius = Math.max(drawW, drawH) / 2;
                const animType = t.lightAnimationType || 'none';
                if (animType !== 'none') anyLightHasAnimation = true;
                lightSources.push({
                    id: t.id,
                    x: center.x,
                    y: center.y,
                    isToken: true,
                    tokenRadius: tokenRadius,
                    lightBright: parseFloat(t.lightBright) || 0,
                    lightDim: parseFloat(t.lightDim) || 0,
                    lightColor: t.lightColor || '#ffffff',
                    lightAngle: t.lightAngle !== undefined ? parseFloat(t.lightAngle) : 360,
                    lightRotation: getTokenEffectiveLightFacing(t),
                    animationType: animType,
                    animationSpeed: parseFloat(t.lightAnimationSpeed) || 1.0,
                    animationIntensity: parseFloat(t.lightAnimationIntensity) || 0.1,
                    animationColor2: t.lightAnimationColor2 || '#ffe082',
                    sourceEntity: t
                });
            }
        });

        lights.forEach((l) => {
            const animType = l.animationType || 'none';
            if (animType !== 'none') anyLightHasAnimation = true;
            lightSources.push({
                id: l.id,
                x: l.x,
                y: l.y,
                isToken: false,
                tokenRadius: 0,
                lightBright: parseFloat(l.lightBright) || 0,
                lightDim: parseFloat(l.lightDim) || 0,
                lightColor: l.lightColor || '#ffffff',
                lightAngle: l.lightAngle !== undefined ? parseFloat(l.lightAngle) : 360,
                lightRotation: l.lightRotation !== undefined ? parseFloat(l.lightRotation) : 0,
                animationType: animType,
                animationSpeed: parseFloat(l.animationSpeed) || 1.0,
                animationIntensity: parseFloat(l.animationIntensity) || 0.1,
                animationColor2: l.animationColor2 || '#ffe082',
                sourceEntity: l
            });
        });
    } else {
        anyLightHasAnimation = lightSources.some((l) => l.animationType && l.animationType !== 'none');
    }

    if (lightSources.length === 0) return;

    const isRestrictedByPlayerVision =
        playerLosPolygons && playerLosPolygons.length > 0 && (vtt.role !== 'GM' || options.gmTokenVisionMode);
    if (isRestrictedByPlayerVision) {
        ctxFloor.save();
        ctxFloor.beginPath();
        playerLosPolygons.forEach((poly) => {
            if (poly && poly.length > 2) {
                ctxFloor.moveTo(poly[0].x, poly[0].y);
                for (let i = 1; i < poly.length; i++) {
                    ctxFloor.lineTo(poly[i].x, poly[i].y);
                }
                ctxFloor.closePath();
            }
        });
        if (typeof ctxFloor.clip === 'function') {
            ctxFloor.clip();
        }
    }

    lightSources.forEach((light) => {
        const tokenRadius = light.tokenRadius || 0;
        const baseBrightDist = (light.lightBright / (grid.feetPerSquare || 5)) * (grid.size || 50) * (grid.scale || 1);
        const baseDimDist = (light.lightDim / (grid.feetPerSquare || 5)) * (grid.size || 50) * (grid.scale || 1);

        const baseRadiusBright =
            baseBrightDist > 0 ? tokenRadius + baseBrightDist : light.isToken && baseDimDist > 0 ? tokenRadius : 0;
        const baseRadiusDim = baseDimDist > 0 ? baseRadiusBright + baseDimDist : baseRadiusBright;
        const nominalMaxRadius = Math.max(baseRadiusBright, baseRadiusDim);

        if (nominalMaxRadius <= 0) return;
        if (
            !isRectInViewport(
                light.x - nominalMaxRadius,
                light.y - nominalMaxRadius,
                nominalMaxRadius * 2,
                nominalMaxRadius * 2,
                200
            )
        ) {
            return;
        }

        let { effectiveColor, radMultiplier } = computeLightAnimationState(light, nowSec);
        if (!effectiveColor || effectiveColor === '#ffffff' || effectiveColor.toLowerCase() === '#fff') return;

        const radiusBright =
            baseBrightDist > 0
                ? tokenRadius + baseBrightDist * radMultiplier
                : light.isToken && baseDimDist > 0
                  ? tokenRadius
                  : 0;
        const radiusDim = baseDimDist > 0 ? radiusBright + baseDimDist * radMultiplier : radiusBright;
        const maxRadius = Math.max(radiusBright, radiusDim);
        if (maxRadius <= 0) return;

        const brightStop = Math.min(1.0, Math.max(0.0, radiusBright / maxRadius));
        const cacheKey = `${light.x.toFixed(1)}_${light.y.toFixed(1)}_${light.lightAngle}_${light.lightRotation.toFixed(1)}_${nominalMaxRadius.toFixed(1)}_${wallsVersion}_${width}_${height}`;
        let visibilityPolygon;
        if (light.sourceEntity && light.sourceEntity._polyCache && light.sourceEntity._polyCache.key === cacheKey) {
            visibilityPolygon = light.sourceEntity._polyCache.polygon;
        } else {
            visibilityPolygon = computeVisPolyFn(
                light.x,
                light.y,
                nominalMaxRadius,
                width,
                height,
                light.lightAngle,
                light.lightRotation,
                null,
                null,
                walls,
                activeSpatialIndex
            );
            if (light.sourceEntity) {
                light.sourceEntity._polyCache = { key: cacheKey, polygon: visibilityPolygon };
            }
        }
        if (!visibilityPolygon || visibilityPolygon.length < 3) return;

        let r = 255,
            g = 255,
            b = 255;
        if (effectiveColor.startsWith('rgb')) {
            const parts = effectiveColor.match(/\d+/g);
            if (parts && parts.length >= 3) {
                r = parseInt(parts[0], 10);
                g = parseInt(parts[1], 10);
                b = parseInt(parts[2], 10);
            }
        } else {
            const hex = effectiveColor.replace('#', '');
            r = parseInt(hex.substring(0, 2), 16) || 255;
            g = parseInt(hex.substring(2, 4), 16) || 255;
            b = parseInt(hex.substring(4, 6), 16) || 255;
        }

        ctxFloor.save();
        ctxFloor.beginPath();
        ctxFloor.moveTo(visibilityPolygon[0].x, visibilityPolygon[0].y);
        for (let i = 1; i < visibilityPolygon.length; i++) {
            ctxFloor.lineTo(visibilityPolygon[i].x, visibilityPolygon[i].y);
        }
        ctxFloor.closePath();
        if (typeof ctxFloor.clip === 'function') {
            ctxFloor.clip();
        }

        ctxFloor.globalCompositeOperation = 'source-over';
        const tintGrad = ctxFloor.createRadialGradient
            ? ctxFloor.createRadialGradient(light.x, light.y, 0, light.x, light.y, maxRadius)
            : null;
        if (tintGrad) {
            tintGrad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.35)`);
            if (baseBrightDist > 0 && brightStop < 1.0) {
                tintGrad.addColorStop(brightStop, `rgba(${r}, ${g}, ${b}, 0.20)`);
            }
            tintGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.0)`);
            ctxFloor.fillStyle = tintGrad;
            ctxFloor.fill();
        }
        ctxFloor.restore();
    });

    if (isRestrictedByPlayerVision) {
        ctxFloor.restore();
    }

    if (anyLightHasAnimation && typeof checkLightingAnimationLoop === 'function') {
        checkLightingAnimationLoop();
    }
}
