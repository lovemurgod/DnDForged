// DnDForged Weather Effects Engine (vtt-weather.js)
// Zero-allocation, high-performance 2D Canvas multi-layer particle simulation
// Optimized for low-end mobile devices, integrated GPUs, and budget laptops.

import { createNoise2D } from '../vendor/simplex-noise.js';

export const BASELINE_CELL_PX = 70;

export function computeGridScale(cellWidth = BASELINE_CELL_PX) {
    const valid = typeof cellWidth === 'number' && cellWidth > 0 ? cellWidth : BASELINE_CELL_PX;
    return Math.max(0.3, Math.min(3.2, valid / BASELINE_CELL_PX));
}

export function computeAreaScale(width, height, cellWidth = BASELINE_CELL_PX) {
    const cell = Math.max(10, typeof cellWidth === 'number' && cellWidth > 0 ? cellWidth : BASELINE_CELL_PX);
    const cols = Math.max(0, width) / cell;
    const rows = Math.max(0, height) / cell;
    return Math.max(0.6, Math.min(2.5, (cols * rows) / 560));
}

export function computeRainTail(x, y, vx, vy, length) {
    const mag = Math.hypot(vx, vy);
    const ux = mag > 1e-4 ? vx / mag : 0;
    const uy = mag > 1e-4 ? vy / mag : 1;
    return {
        tailX: x - ux * length,
        tailY: y - uy * length
    };
}

export function initVttWeather(vtt) {
    const canvas = document.getElementById('vtt-canvas-weather');
    if (!canvas) {
        console.warn('[VttWeather] Canvas element #vtt-canvas-weather not found.');
        return null;
    }

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
        console.warn('[VttWeather] Unable to get 2D context for weather canvas.');
        return null;
    }

    // Client Quality Setting ('high', 'low', 'off')
    let currentQuality = localStorage.getItem('vtt_weather_quality') || 'high';

    // Active Weather Configuration supporting up to 3 simultaneous layers
    let activeConfig = {
        effects: [],
        saturation: 100 // 0% (monochrome) to 200% (vivid)
    };

    let animFrameId = null;
    let width = 0;
    let height = 0;
    let bufferScale = 1.0;
    let lastTime = 0;
    let lastRenderTime = 0;
    let simTime = 0;
    const WEATHER_FRAME_INTERVAL = 1000 / 30;

    // 2D Simplex Noise flow-field sampler (bypassed on 'low' quality)
    const noise2D = createNoise2D();
    function sampleFlow(x, y, freq = 0.0022, amp = 36) {
        if (currentQuality === 'low') return { fx: 0, fy: 0 };
        const scale = freq / Math.max(0.35, getGridScale());
        const nx = noise2D(x * scale + simTime * 0.14, y * scale);
        const ny = noise2D(x * scale, y * scale + simTime * 0.14 + 41.7);
        const scaledAmp = amp * getGridScale();
        return { fx: nx * scaledAmp, fy: ny * scaledAmp };
    }

    // Strictly screen-space scaling: particles stay uniform pixel size regardless of map grid or camera zoom
    let gridCellWidth = BASELINE_CELL_PX;

    function getGridScale() {
        return 1.0;
    }

    function getAreaScale() {
        if (width <= 0 || height <= 0) return 1.0;
        return Math.max(0.75, Math.min(2.5, (width * height) / (1280 * 800)));
    }

    // Maximum particle capacities per preset
    const PARTICLE_BUDGETS = {
        rain: { high: 180, low: 70 },
        storm: { high: 210, low: 85 },
        snow: { high: 150, low: 65 },
        hail: { high: 140, low: 60 },
        fog: { high: 45, low: 20 },
        sandstorm: { high: 160, low: 70 },
        sunlight: { high: 50, low: 25 },
        leaves: { high: 45, low: 20 },
        fireflies: { high: 40, low: 20 },
        spores: { high: 75, low: 35 },
        underwater: { high: 60, low: 25 },
        embers: { high: 80, low: 35 },
        ash: { high: 130, low: 55 },
        arcane: { high: 60, low: 28 },
        aurora: { high: 35, low: 18 },
        void: { high: 40, low: 20 },
        // Top-Down Battlemap presets
        td_rain: { high: 160, low: 65 },
        td_storm: { high: 195, low: 80 },
        td_hail: { high: 130, low: 55 },
        td_snow: { high: 145, low: 60 },
        td_leaves: { high: 55, low: 24 },
        td_embers: { high: 85, low: 36 },
        td_clouds: { high: 18, low: 8 },
        td_canopy: { high: 36, low: 16 },
        td_caustics: { high: 45, low: 20 },
        td_mist: { high: 55, low: 24 },
        td_swarm: { high: 65, low: 28 }
    };

    // Splash pool for rain/storm/hail ground ripples
    const MAX_SPLASHES = 120;
    const splashes = [];
    for (let i = 0; i < MAX_SPLASHES; i++) {
        splashes.push({ active: false, x: 0, y: 0, r: 0, maxR: 12, alpha: 0, color: '#c8e1ff', isHail: false });
    }

    // Pre-allocated particle pool partitioned across up to 3 active layers
    const MAX_POOL = 900;
    let activeParticleCount = 0;
    const particles = [];
    for (let i = 0; i < MAX_POOL; i++) {
        particles.push({
            active: false,
            layerIdx: 0,
            x: 0,
            y: 0,
            vx: 0,
            vy: 0,
            size: 1,
            length: 1,
            alpha: 1,
            maxAlpha: 1,
            life: 0,
            maxLife: 100,
            rot: 0,
            vRot: 0,
            phase: Math.random() * Math.PI * 2,
            spriteIdx: 0,
            tint: '#ffffff',
            bounces: 0
        });
    }

    // Color conversion helpers
    function hexToRgba(hex, alpha) {
        if (!hex || typeof hex !== 'string') return `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
        let clean = hex.replace('#', '').trim();
        if (clean.length === 3)
            clean = clean
                .split('')
                .map((c) => c + c)
                .join('');
        const r = parseInt(clean.substring(0, 2), 16) || 255;
        const g = parseInt(clean.substring(2, 4), 16) || 255;
        const b = parseInt(clean.substring(4, 6), 16) || 255;
        return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
    }

    function blendColorRgb(hex1, hex2, ratio) {
        let c1 = (hex1 || '#ffffff').replace('#', '').trim();
        let c2 = (hex2 || '#ffffff').replace('#', '').trim();
        if (c1.length === 3)
            c1 = c1
                .split('')
                .map((c) => c + c)
                .join('');
        if (c2.length === 3)
            c2 = c2
                .split('')
                .map((c) => c + c)
                .join('');
        const r1 = parseInt(c1.substring(0, 2), 16) || 255;
        const g1 = parseInt(c1.substring(2, 4), 16) || 255;
        const b1 = parseInt(c1.substring(4, 6), 16) || 255;
        const r2 = parseInt(c2.substring(0, 2), 16) || 255;
        const g2 = parseInt(c2.substring(2, 4), 16) || 255;
        const b2 = parseInt(c2.substring(4, 6), 16) || 255;
        const r = Math.round(r1 + (r2 - r1) * ratio);
        const g = Math.round(g1 + (g2 - g1) * ratio);
        const b = Math.round(b1 + (b2 - b1) * ratio);
        return { r, g, b };
    }

    // =========================================================================
    // Pre-rendered Procedural Sprites (Cached per Layer)
    // Avoids expensive radial gradients & vector paths in each animation frame.
    // =========================================================================
    function createLayerSpriteCollection() {
        return {
            fog: [],
            snow: [],
            embers: [],
            leaves: [],
            underwater: [],
            sand: [],
            hail: [],
            sunlight: [],
            fireflies: [],
            spores: [],
            ash: [],
            arcane: [],
            void: [],
            swarm: [],
            clouds: [],
            tdCloud: null,
            tdCanopyShadow: null,
            tdCanopySun: null
        };
    }

    const spritesByLayer = [
        createLayerSpriteCollection(),
        createLayerSpriteCollection(),
        createLayerSpriteCollection()
    ];

    // Local packaged CC0 PNG sprites in vtt/img/weather/ (primary and only source)
    const LOCAL_WEATHER_SPRITES = {
        fog: ['img/weather/mist_01.png', 'img/weather/mist_02.png'],
        leaves: ['img/weather/leaf_01.png', 'img/weather/leaf_02.png'],
        snow: ['img/weather/snow_01.png', 'img/weather/snow_02.png'],
        swarm: ['img/weather/swarm_01.png', 'img/weather/swarm_02.png'],
        clouds: ['img/weather/cloud_01.png']
    };
    const cc0LoadedImages = { fog: [], leaves: [], snow: [], swarm: [], clouds: [] };

    function preloadLocalWeatherSprites() {
        if (typeof Image === 'undefined') return;
        let refreshScheduled = false;
        const scheduleRefresh = () => {
            if (refreshScheduled) return;
            refreshScheduled = true;
            const flush = () => {
                refreshScheduled = false;
                for (let k = 0; k < activeConfig.effects.length && k < 3; k++) {
                    initLayerSprites(k, activeConfig.effects[k].color, activeConfig.effects[k].colorStrength);
                }
                reseedPool();
            };
            if (typeof requestAnimationFrame === 'function') {
                requestAnimationFrame(flush);
            } else {
                setTimeout(flush, 0);
            }
        };

        for (const [key, paths] of Object.entries(LOCAL_WEATHER_SPRITES)) {
            paths.forEach((src) => {
                const img = new Image();
                img.onload = () => {
                    if (img.naturalWidth > 0) {
                        cc0LoadedImages[key].push(img);
                        scheduleRefresh();
                    }
                };
                img.src = src;
            });
        }
    }
    preloadLocalWeatherSprites();

    function buildTintedSpriteFromImage(img, baseHex, tintColor, effectiveStrength, targetSize = 128) {
        const c = createOffscreen(targetSize, targetSize);
        const cx = c.getContext('2d');
        cx.drawImage(img, 0, 0, targetSize, targetSize);
        if (effectiveStrength > 0.02 || baseHex !== '#ffffff') {
            const rgb = blendColorRgb(baseHex, tintColor, effectiveStrength);
            cx.globalCompositeOperation = 'source-atop';
            cx.fillStyle = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
            cx.globalAlpha = baseHex !== '#ffffff' ? 0.94 : Math.min(0.95, 0.35 + effectiveStrength * 0.6);
            cx.fillRect(0, 0, targetSize, targetSize);
            cx.globalCompositeOperation = 'source-over';
            cx.globalAlpha = 1.0;
        }
        return c;
    }

    function createOffscreen(w, h) {
        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        return off;
    }

    function initLayerSprites(layerIdx, tintColor = '#ffffff', tintStrength = 0) {
        if (layerIdx < 0 || layerIdx >= 3) return;
        const spr = spritesByLayer[layerIdx];
        spr.fog.length = 0;
        spr.snow.length = 0;
        spr.embers.length = 0;
        spr.leaves.length = 0;
        spr.underwater.length = 0;
        spr.sand.length = 0;
        spr.hail.length = 0;
        spr.sunlight.length = 0;
        spr.fireflies.length = 0;
        spr.spores.length = 0;
        spr.ash.length = 0;
        spr.arcane.length = 0;
        spr.void.length = 0;
        spr.swarm.length = 0;
        spr.clouds.length = 0;

        const effectiveStrength = Math.max(0, Math.min(1, tintStrength || 0));

        // Pre-baked Top-Down Cloud Shadow sprite (avoids per-frame createRadialGradient)
        {
            const cw = 256;
            const ch = 166;
            const c = createOffscreen(cw, ch);
            const cx = c.getContext('2d');
            const shadowColor = effectiveStrength > 0.05 ? tintColor : '#0c1322';
            const rx = cw / 2;
            const ry = ch / 2;
            cx.save();
            cx.translate(rx, ry);
            cx.scale(1, ry / rx);
            const grad = cx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
            grad.addColorStop(0, hexToRgba(shadowColor, 1));
            grad.addColorStop(0.55, hexToRgba(shadowColor, 0.55));
            grad.addColorStop(1, hexToRgba(shadowColor, 0));
            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(0, 0, rx, 0, Math.PI * 2);
            cx.fill();
            cx.restore();
            spr.tdCloud = c;
        }

        // Pre-baked Top-Down Canopy Shadow Ring & Sunbeam Core sprites
        {
            const sSz = 192;
            const sHalf = sSz / 2;
            const sc = createOffscreen(sSz, sSz);
            const scx = sc.getContext('2d');
            const sGrad = scx.createRadialGradient(sHalf, sHalf, sHalf * 0.39, sHalf, sHalf, sHalf);
            sGrad.addColorStop(0, 'rgba(10, 25, 14, 0)');
            sGrad.addColorStop(0.65, 'rgba(12, 34, 20, 0.7)');
            sGrad.addColorStop(1, 'rgba(10, 25, 14, 0)');
            scx.fillStyle = sGrad;
            scx.beginPath();
            scx.arc(sHalf, sHalf, sHalf, 0, Math.PI * 2);
            scx.fill();
            spr.tdCanopyShadow = sc;

            const lSz = 128;
            const lHalf = lSz / 2;
            const lc = createOffscreen(lSz, lSz);
            const lcx = lc.getContext('2d');
            const sunColor = effectiveStrength > 0.05 ? tintColor : '#ffe599';
            const lGrad = lcx.createRadialGradient(lHalf, lHalf, 0, lHalf, lHalf, lHalf);
            lGrad.addColorStop(0, hexToRgba(sunColor, 0.85));
            lGrad.addColorStop(1, hexToRgba(sunColor, 0));
            lcx.fillStyle = lGrad;
            lcx.beginPath();
            lcx.arc(lHalf, lHalf, lHalf, 0, Math.PI * 2);
            lcx.fill();
            spr.tdCanopySun = lc;
        }

        // 1. Fog / Volumetric Mist Clouds (from local vtt/img/weather/)
        cc0LoadedImages.fog.forEach((img) => {
            spr.fog.push(buildTintedSpriteFromImage(img, '#dce6f5', tintColor, effectiveStrength, 256));
        });

        // 2. Snow Flakes (from local vtt/img/weather/)
        cc0LoadedImages.snow.forEach((img) => {
            spr.snow.push(buildTintedSpriteFromImage(img, '#ffffff', tintColor, effectiveStrength, 32));
        });

        // 3. Embers (Fiery glowing particles with incandescent cores)
        [16, 24].forEach((sz) => {
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const grad = cx.createRadialGradient(half, half, 0, half, half, half);

            if (effectiveStrength > 0.15) {
                const eRgb = blendColorRgb('#ffaa44', tintColor, effectiveStrength);
                grad.addColorStop(0, `rgba(${eRgb.r}, ${eRgb.g}, ${eRgb.b}, 1.0)`);
                grad.addColorStop(0.4, `rgba(${eRgb.r}, ${eRgb.g}, ${eRgb.b}, 0.8)`);
                grad.addColorStop(1, `rgba(${eRgb.r}, ${eRgb.g}, ${eRgb.b}, 0)`);
            } else {
                if (sz === 16) {
                    grad.addColorStop(0, 'rgba(255, 255, 220, 1.0)');
                    grad.addColorStop(0.35, 'rgba(255, 170, 40, 0.85)');
                    grad.addColorStop(0.75, 'rgba(230, 60, 20, 0.35)');
                    grad.addColorStop(1, 'rgba(180, 20, 10, 0)');
                } else {
                    grad.addColorStop(0, 'rgba(255, 230, 180, 1.0)');
                    grad.addColorStop(0.3, 'rgba(255, 140, 30, 0.9)');
                    grad.addColorStop(0.7, 'rgba(200, 40, 10, 0.4)');
                    grad.addColorStop(1, 'rgba(120, 10, 5, 0)');
                }
            }
            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(half, half, half, 0, Math.PI * 2);
            cx.fill();
            spr.embers.push(c);
        });

        // 4. Autumn Leaves (from local vtt/img/weather/)
        const leafColors = ['#c0392b', '#d35400', '#f39c12', '#a04000'];
        if (cc0LoadedImages.leaves.length > 0) {
            leafColors.forEach((col, idx) => {
                const img = cc0LoadedImages.leaves[idx % cc0LoadedImages.leaves.length];
                spr.leaves.push(buildTintedSpriteFromImage(img, col, tintColor, effectiveStrength * 0.7, 32));
            });
        }

        // 4b. Swarm Sprites (from local vtt/img/weather/)
        cc0LoadedImages.swarm.forEach((img) => {
            spr.swarm.push(buildTintedSpriteFromImage(img, '#1b1921', tintColor, effectiveStrength, 32));
        });

        // 4c. Top-Down Cloud Shadow Sprite (from local vtt/img/weather/)
        cc0LoadedImages.clouds.forEach((img) => {
            spr.clouds.push(buildTintedSpriteFromImage(img, '#070b14', tintColor, effectiveStrength, 256));
        });

        // 5. Underwater Bubbles / Spores
        [20, 32].forEach((sz) => {
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const bRgb = blendColorRgb('#50b4f0', tintColor, effectiveStrength);

            const grad = cx.createRadialGradient(half, half, 0, half, half, half);
            grad.addColorStop(0, `rgba(${bRgb.r}, ${bRgb.g}, ${bRgb.b}, 0.1)`);
            grad.addColorStop(0.7, `rgba(${bRgb.r}, ${bRgb.g}, ${bRgb.b}, 0.3)`);
            grad.addColorStop(0.92, `rgba(255, 255, 255, 0.75)`);
            grad.addColorStop(1, `rgba(${bRgb.r}, ${bRgb.g}, ${bRgb.b}, 0.1)`);

            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(half, half, half, 0, Math.PI * 2);
            cx.fill();

            // Specular reflection highlight
            cx.fillStyle = 'rgba(255, 255, 255, 0.85)';
            cx.beginPath();
            cx.arc(half - sz * 0.2, half - sz * 0.2, sz * 0.12, 0, Math.PI * 2);
            cx.fill();
            spr.underwater.push(c);
        });

        // 6. Sandstorm specks (soft dusty ovals)
        [16, 24].forEach((sz) => {
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const dRgb = blendColorRgb('#d7af6e', tintColor, effectiveStrength);

            const grad = cx.createRadialGradient(half, half, 0, half, half, half);
            grad.addColorStop(0, `rgba(${dRgb.r}, ${dRgb.g}, ${dRgb.b}, 0.85)`);
            grad.addColorStop(0.5, `rgba(${dRgb.r}, ${dRgb.g}, ${dRgb.b}, 0.45)`);
            grad.addColorStop(1, `rgba(${dRgb.r}, ${dRgb.g}, ${dRgb.b}, 0)`);

            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(half, half, half, 0, Math.PI * 2);
            cx.fill();
            spr.sand.push(c);
        });

        // 7. Hail (Faceted translucent ice pellets)
        [12, 20].forEach((sz) => {
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const hRgb = blendColorRgb('#d8f0ff', tintColor, effectiveStrength);
            const grad = cx.createRadialGradient(half * 0.7, half * 0.7, 0, half, half, half);
            grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
            grad.addColorStop(0.55, `rgba(${hRgb.r}, ${hRgb.g}, ${hRgb.b}, 0.85)`);
            grad.addColorStop(0.9, `rgba(${hRgb.r}, ${hRgb.g}, ${hRgb.b}, 0.4)`);
            grad.addColorStop(1.0, `rgba(${hRgb.r}, ${hRgb.g}, ${hRgb.b}, 0)`);
            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(half, half, half * 0.85, 0, Math.PI * 2);
            cx.fill();
            spr.hail.push(c);
        });

        // 8. Sunlight Dust Motes (Warm golden glow)
        [16, 24].forEach((sz) => {
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const sRgb = blendColorRgb('#ffe08a', tintColor, effectiveStrength);
            const grad = cx.createRadialGradient(half, half, 0, half, half, half);
            grad.addColorStop(0, 'rgba(255, 255, 235, 1.0)');
            grad.addColorStop(0.35, `rgba(${sRgb.r}, ${sRgb.g}, ${sRgb.b}, 0.75)`);
            grad.addColorStop(0.75, `rgba(${sRgb.r}, ${sRgb.g}, ${sRgb.b}, 0.2)`);
            grad.addColorStop(1, `rgba(${sRgb.r}, ${sRgb.g}, ${sRgb.b}, 0)`);
            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(half, half, half, 0, Math.PI * 2);
            cx.fill();
            spr.sunlight.push(c);
        });

        // 9. Fireflies (Bioluminescent chartreuse glowing bodies with soft radiant bloom)
        [20, 32].forEach((sz) => {
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const fRgb = blendColorRgb('#d4ff55', tintColor, effectiveStrength);
            const grad = cx.createRadialGradient(half, half, 0, half, half, half);
            grad.addColorStop(0, 'rgba(255, 255, 230, 1.0)');
            grad.addColorStop(0.25, `rgba(${fRgb.r}, ${fRgb.g}, ${fRgb.b}, 0.95)`);
            grad.addColorStop(0.65, `rgba(${fRgb.r}, ${fRgb.g}, ${fRgb.b}, 0.35)`);
            grad.addColorStop(1, `rgba(${fRgb.r}, ${fRgb.g}, ${fRgb.b}, 0)`);
            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(half, half, half, 0, Math.PI * 2);
            cx.fill();
            spr.fireflies.push(c);
        });

        // 10. Underdark Fungal Spores (Bioluminescent teal/green spore disks)
        [16, 26].forEach((sz) => {
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const spRgb = blendColorRgb('#45e8b2', tintColor, effectiveStrength);
            const grad = cx.createRadialGradient(half, half, 0, half, half, half);
            grad.addColorStop(0, 'rgba(235, 255, 245, 0.95)');
            grad.addColorStop(0.35, `rgba(${spRgb.r}, ${spRgb.g}, ${spRgb.b}, 0.8)`);
            grad.addColorStop(0.75, `rgba(${spRgb.r}, ${spRgb.g}, ${spRgb.b}, 0.25)`);
            grad.addColorStop(1, `rgba(${spRgb.r}, ${spRgb.g}, ${spRgb.b}, 0)`);
            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(half, half, half, 0, Math.PI * 2);
            cx.fill();
            spr.spores.push(c);
        });

        // 11. Volcanic Ash (Dark jagged soot flakes + incandescent micro-cinders)
        [16, 24].forEach((sz) => {
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const aRgb = blendColorRgb('#2e2e34', tintColor, effectiveStrength);
            cx.fillStyle = `rgba(${aRgb.r}, ${aRgb.g}, ${aRgb.b}, 0.85)`;
            cx.beginPath();
            cx.moveTo(half, 2);
            cx.lineTo(sz - 2, half * 0.7);
            cx.lineTo(sz * 0.8, sz - 2);
            cx.lineTo(half * 0.4, sz * 0.85);
            cx.lineTo(2, half);
            cx.closePath();
            cx.fill();
            spr.ash.push(c);
        });
        {
            const sz = 16;
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const cRgb = blendColorRgb('#ff5522', tintColor, effectiveStrength);
            const grad = cx.createRadialGradient(half, half, 0, half, half, half);
            grad.addColorStop(0, 'rgba(255, 230, 180, 1.0)');
            grad.addColorStop(0.4, `rgba(${cRgb.r}, ${cRgb.g}, ${cRgb.b}, 0.85)`);
            grad.addColorStop(1, `rgba(${cRgb.r}, ${cRgb.g}, ${cRgb.b}, 0)`);
            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(half, half, half, 0, Math.PI * 2);
            cx.fill();
            spr.ash.push(c);
        }

        // 12. Arcane Wisps (Mystic violet/cyan motes with outer shimmer aura)
        [24, 44].forEach((sz) => {
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const mRgb = blendColorRgb('#a855f7', tintColor, effectiveStrength);
            const grad = cx.createRadialGradient(half, half, 0, half, half, half);
            grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
            grad.addColorStop(0.28, `rgba(${mRgb.r}, ${mRgb.g}, ${mRgb.b}, 0.85)`);
            grad.addColorStop(0.7, `rgba(${mRgb.r}, ${mRgb.g}, ${mRgb.b}, 0.25)`);
            grad.addColorStop(1, `rgba(${mRgb.r}, ${mRgb.g}, ${mRgb.b}, 0)`);
            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(half, half, half, 0, Math.PI * 2);
            cx.fill();
            spr.arcane.push(c);
        });

        // 13. Void Wisps (Eerie violet luminescence with feathered obsidian fringe)
        [96, 160].forEach((sz) => {
            const c = createOffscreen(sz, sz);
            const cx = c.getContext('2d');
            const half = sz / 2;
            const coreColor = blendColorRgb('#a855f7', tintColor, effectiveStrength);
            const gloomColor = blendColorRgb('#140728', tintColor, effectiveStrength);
            const grad = cx.createRadialGradient(half, half, 0, half, half, half);
            grad.addColorStop(0, `rgba(${coreColor.r}, ${coreColor.g}, ${coreColor.b}, 0.75)`);
            grad.addColorStop(0.3, `rgba(${gloomColor.r}, ${gloomColor.g}, ${gloomColor.b}, 0.6)`);
            grad.addColorStop(0.65, `rgba(${gloomColor.r}, ${gloomColor.g}, ${gloomColor.b}, 0.25)`);
            grad.addColorStop(1, `rgba(${gloomColor.r}, ${gloomColor.g}, ${gloomColor.b}, 0)`);
            cx.fillStyle = grad;
            cx.beginPath();
            cx.arc(half, half, half, 0, Math.PI * 2);
            cx.fill();
            spr.void.push(c);
        });
    }

    // Initialize default sprites for all 3 slots
    for (let i = 0; i < 3; i++) {
        initLayerSprites(i);
    }

    // =========================================================================
    // Thunderstorm Lightning Simulation State
    // =========================================================================
    let lightningState = {
        active: false,
        alpha: 0,
        nextTrigger: Date.now() + (10000 + Math.random() * 12000),
        step: 0,
        stepTimer: 0
    };

    function triggerLightning() {
        lightningState.active = true;
        lightningState.step = 0;
        lightningState.stepTimer = 0;
        lightningState.alpha = 0.65;
        lightningState.nextTrigger = Date.now() + (10000 + Math.random() * 15000);
    }

    function updateLightning(dt) {
        if (!lightningState.active) {
            const hasStorm = activeConfig.effects.some((e) => e.preset === 'storm');
            if (hasStorm && Date.now() >= lightningState.nextTrigger) {
                triggerLightning();
            }
            return;
        }

        lightningState.stepTimer += dt;
        if (lightningState.step === 0) {
            lightningState.alpha -= dt * 6.5;
            if (lightningState.alpha <= 0.1) {
                lightningState.step = 1;
                lightningState.stepTimer = 0;
                lightningState.alpha = 0.85;
            }
        } else if (lightningState.step === 1) {
            lightningState.alpha -= dt * 4.0;
            if (lightningState.alpha <= 0.15) {
                lightningState.step = 2;
                lightningState.stepTimer = 0;
                lightningState.alpha = 0.95;
            }
        } else if (lightningState.step === 2) {
            lightningState.alpha -= dt * 3.2;
            if (lightningState.alpha <= 0) {
                lightningState.alpha = 0;
                lightningState.active = false;
            }
        }
    }

    // =========================================================================
    // Canvas Sizing (Viewport-Sized Overlay inside #canvas-container)
    // =========================================================================
    let hasSyncedViewport = false;
    function syncViewport(rectInfo) {
        if (!rectInfo) return;
        hasSyncedViewport = true;
        const { visLeft, visTop, visW, viewW, viewH } = rectInfo;
        const newW = Math.max(100, Math.floor(viewW || window.innerWidth));
        const newH = Math.max(100, Math.floor(viewH || window.innerHeight));
        const nextScale = Math.max(0.35, Math.min(1.0, 1920 / Math.max(newW, newH)));
        const targetBufW = Math.max(100, Math.round(newW * nextScale));
        const targetBufH = Math.max(100, Math.round(newH * nextScale));

        const sizeChanged =
            width !== newW || height !== newH || canvas.width !== targetBufW || canvas.height !== targetBufH;
        if (sizeChanged) {
            canvas.width = targetBufW;
            canvas.height = targetBufH;
            bufferScale = nextScale;
            width = newW;
            height = newH;
            canvas.style.left = '0px';
            canvas.style.top = '0px';
            canvas.style.transformOrigin = '0 0';
            canvas.style.width = `${newW}px`;
            canvas.style.height = `${newH}px`;
            reseedPool();
        }
        const safeScale = newW > 0 && visW > 0 ? visW / newW : 1;
        canvas.style.transform = `translate3d(${visLeft}px, ${visTop}px, 0) scale(${safeScale})`;
        if (!animFrameId && currentQuality !== 'off' && activeConfig.effects.length > 0 && width > 0 && height > 0) {
            lastTime = 0;
            lastRenderTime = 0;
            animFrameId = requestAnimationFrame(step);
        }
    }

    function resize(customW, customH, cellWidth) {
        let cellChanged = false;
        if (typeof cellWidth === 'number' && cellWidth > 0 && Math.abs(gridCellWidth - cellWidth) >= 0.5) {
            gridCellWidth = cellWidth;
            cellChanged = true;
        }
        if (hasSyncedViewport) {
            if (cellChanged) reseedPool();
            return;
        }
        const viewportEl = typeof document !== 'undefined' ? document.getElementById('canvas-viewport') : null;
        let newW = viewportEl ? viewportEl.clientWidth || window.innerWidth : customW || window.innerWidth;
        let newH = viewportEl ? viewportEl.clientHeight || window.innerHeight : customH || window.innerHeight;

        newW = Math.max(100, Math.floor(newW));
        newH = Math.max(100, Math.floor(newH));

        const nextScale = Math.max(0.35, Math.min(1.0, 1920 / Math.max(newW, newH)));
        const targetBufW = Math.max(100, Math.round(newW * nextScale));
        const targetBufH = Math.max(100, Math.round(newH * nextScale));

        const sizeChanged =
            width !== newW || height !== newH || canvas.width !== targetBufW || canvas.height !== targetBufH;
        if (sizeChanged) {
            canvas.width = targetBufW;
            canvas.height = targetBufH;
            canvas.style.width = `${newW}px`;
            canvas.style.height = `${newH}px`;
            bufferScale = nextScale;
            width = newW;
            height = newH;
        }
        if (sizeChanged || cellChanged) {
            reseedPool();
        }

        if (!animFrameId && currentQuality !== 'off' && activeConfig.effects.length > 0 && width > 0 && height > 0) {
            lastTime = 0;
            lastRenderTime = 0;
            animFrameId = requestAnimationFrame(step);
        }
    }

    function setCellWidth(cellWidth) {
        if (typeof cellWidth !== 'number' || cellWidth <= 0) return;
        if (Math.abs(gridCellWidth - cellWidth) < 0.5) return;
        gridCellWidth = cellWidth;
        reseedPool();
    }

    // =========================================================================
    // Ground Splash Spawning
    // =========================================================================
    function spawnSplash(x, y, zoomScale = 1.0, color = '#c8e1ff', isHail = false) {
        if (currentQuality === 'low' && Math.random() < 0.6) return;
        const scale = Math.max(0.25, Math.min(6.0, zoomScale));
        for (let i = 0; i < MAX_SPLASHES; i++) {
            if (!splashes[i].active) {
                splashes[i].active = true;
                splashes[i].x = x;
                splashes[i].y = y;
                splashes[i].r = isHail ? 2 * scale : 1;
                splashes[i].maxR = (isHail ? 14 + Math.random() * 8 : 8 + Math.random() * 10) * scale;
                splashes[i].alpha = isHail ? 0.9 : 0.55;
                splashes[i].color = color;
                splashes[i].isHail = !!isHail;
                break;
            }
        }
    }

    // =========================================================================
    // Dual-Border Flux Ingress Particle Spawning (Guarantees 100% Uniform Coverage)
    // Eliminates all dead zones (such as bottom-left corners) at any wind angle.
    // =========================================================================
    function initParticle(p, isInitial) {
        p.active = true;
        const layer = activeConfig.effects[p.layerIdx];
        if (!layer || !layer.preset || layer.preset === 'none') {
            p.active = false;
            return;
        }

        const preset = layer.preset;
        const rad = ((layer.direction !== undefined ? layer.direction : 65) * Math.PI) / 180;
        const gScale = getGridScale();
        const speedMultiplier = Math.max(0.1, (layer.speed || 1.0) * gScale);
        const zoomScale = Math.max(0.25, Math.min(6.0, (layer.zoom || 1.0) * gScale));
        const intensityMultiplier = Math.max(0.1, Math.min(1.0, layer.intensity || 0.7));

        if (isInitial) {
            p.x = Math.random() * width;
            p.y = Math.random() * height;
        } else {
            if (preset === 'underwater' || preset === 'embers' || preset === 'arcane') {
                p.x = Math.random() * width;
                p.y = height + 10 + Math.random() * 20;
            } else if (
                preset === 'fireflies' ||
                preset === 'spores' ||
                preset === 'td_rain' ||
                preset === 'td_storm' ||
                preset === 'td_hail' ||
                preset === 'td_embers' ||
                preset === 'td_canopy' ||
                preset === 'td_caustics'
            ) {
                p.x = Math.random() * width;
                p.y = Math.random() * height;
            } else {
                const cosA = Math.cos(rad);
                const sinA = Math.sin(rad);
                const absVx = Math.abs(cosA);
                const absVy = Math.abs(sinA);

                // Cross-sectional flux through horizontal border = |vy| * width
                // Cross-sectional flux through vertical border = |vx| * height
                const fluxH = absVy * (width + 120);
                const fluxV = absVx * (height + 120);
                const totalFlux = fluxH + fluxV || 1.0;
                const pHorizontal = fluxH / totalFlux;

                const isLargeDrift = preset === 'td_clouds' || preset === 'fog' || preset === 'td_mist';
                const margin = isLargeDrift ? 220 * zoomScale : 40 + Math.random() * 50;

                if (Math.random() < pHorizontal) {
                    // Ingress through horizontal boundary (Top if sinA >= 0, Bottom if sinA < 0)
                    p.x = Math.random() * (width + 200) - 100;
                    p.y = sinA >= 0 ? -margin : height + margin;
                } else {
                    // Ingress through vertical boundary (Left if cosA >= 0, Right if cosA < 0)
                    p.x = cosA >= 0 ? -margin : width + margin;
                    p.y = Math.random() * (height + 200) - 100;
                }
            }
        }

        p.phase = Math.random() * Math.PI * 2;

        const sprColl = spritesByLayer[p.layerIdx] || spritesByLayer[0];

        switch (preset) {
            case 'rain': {
                const spd = (550 + Math.random() * 250) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (1.2 + Math.random() * 0.8) * zoomScale;
                p.length = (16 + Math.random() * 14) * zoomScale;
                p.maxAlpha = (0.35 + Math.random() * 0.35) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.maxLife = 9999;
                break;
            }
            case 'storm': {
                const spd = (800 + Math.random() * 350) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (1.5 + Math.random() * 1.0) * zoomScale;
                p.length = (24 + Math.random() * 20) * zoomScale;
                p.maxAlpha = (0.5 + Math.random() * 0.35) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.maxLife = 9999;
                break;
            }
            case 'snow': {
                const spd = (45 + Math.random() * 55) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (8 + Math.random() * 12) * zoomScale;
                p.maxAlpha = (0.5 + Math.random() * 0.4) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.spriteIdx = sprColl.snow.length > 0 ? Math.floor(Math.random() * sprColl.snow.length) : 0;
                p.maxLife = 9999;
                break;
            }
            case 'hail': {
                const spd = (550 + Math.random() * 250) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (9 + Math.random() * 9) * zoomScale;
                p.maxAlpha = (0.75 + Math.random() * 0.25) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.bounces = 0;
                p.spriteIdx = sprColl.hail.length > 0 ? Math.floor(Math.random() * sprColl.hail.length) : 0;
                p.maxLife = 9999;
                break;
            }
            case 'fog': {
                const spd = (18 + Math.random() * 24) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd * 0.4;
                p.size = (450 + Math.random() * 400) * zoomScale;
                p.maxAlpha = (0.4 + Math.random() * 0.35) * intensityMultiplier;
                p.alpha = 0;
                p.life = 0;
                p.maxLife = 16 + Math.random() * 14;
                p.rot = Math.random() * Math.PI * 2;
                p.vRot = (Math.random() - 0.5) * 0.06;
                p.spriteIdx = sprColl.fog.length > 0 ? Math.floor(Math.random() * sprColl.fog.length) : 0;
                break;
            }
            case 'embers': {
                const spd = (35 + Math.random() * 50) * speedMultiplier;
                p.vx = (Math.random() - 0.5) * 25;
                p.vy = -spd;
                p.size = (8 + Math.random() * 12) * zoomScale;
                p.maxAlpha = (0.65 + Math.random() * 0.35) * intensityMultiplier;
                p.alpha = 0;
                p.life = 0;
                p.maxLife = 4 + Math.random() * 5;
                p.spriteIdx = sprColl.embers.length > 0 ? Math.floor(Math.random() * sprColl.embers.length) : 0;
                break;
            }
            case 'leaves': {
                const spd = (50 + Math.random() * 65) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (18 + Math.random() * 14) * zoomScale;
                p.maxAlpha = (0.75 + Math.random() * 0.25) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.rot = Math.random() * Math.PI * 2;
                p.vRot = (Math.random() - 0.5) * 3.5;
                p.spriteIdx = sprColl.leaves.length > 0 ? Math.floor(Math.random() * sprColl.leaves.length) : 0;
                p.maxLife = 9999;
                break;
            }
            case 'sandstorm': {
                const spd = (300 + Math.random() * 220) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd * 0.5;
                p.size = (10 + Math.random() * 12) * zoomScale;
                p.maxAlpha = (0.4 + Math.random() * 0.4) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.spriteIdx = sprColl.sand.length > 0 ? Math.floor(Math.random() * sprColl.sand.length) : 0;
                p.maxLife = 9999;
                break;
            }
            case 'underwater': {
                const spd = (25 + Math.random() * 40) * speedMultiplier;
                p.vx = (Math.random() - 0.5) * 15;
                p.vy = -spd;
                p.size = (10 + Math.random() * 18) * zoomScale;
                p.maxAlpha = (0.45 + Math.random() * 0.4) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.spriteIdx = sprColl.underwater.length > 0 ? Math.floor(Math.random() * sprColl.underwater.length) : 0;
                p.maxLife = 9999;
                break;
            }
            case 'sunlight': {
                const spd = (20 + Math.random() * 30) * speedMultiplier;
                p.vx = Math.cos(rad) * spd + (Math.random() - 0.5) * 12;
                p.vy = Math.sin(rad) * spd * 0.6 + (Math.random() - 0.5) * 8;
                p.size = (12 + Math.random() * 16) * zoomScale;
                p.maxAlpha = (0.45 + Math.random() * 0.45) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.spriteIdx = sprColl.sunlight.length > 0 ? Math.floor(Math.random() * sprColl.sunlight.length) : 0;
                p.maxLife = 9999;
                break;
            }
            case 'fireflies': {
                const spd = (16 + Math.random() * 22) * speedMultiplier;
                p.vx = Math.cos(rad) * spd * 0.4;
                p.vy = Math.sin(rad) * spd * 0.4;
                p.size = (16 + Math.random() * 20) * zoomScale;
                p.maxAlpha = (0.75 + Math.random() * 0.25) * intensityMultiplier;
                p.alpha = 0;
                p.life = 0;
                p.maxLife = 7 + Math.random() * 6;
                p.spriteIdx = sprColl.fireflies.length > 0 ? Math.floor(Math.random() * sprColl.fireflies.length) : 0;
                break;
            }
            case 'spores': {
                const spd = (16 + Math.random() * 24) * speedMultiplier;
                p.vx = Math.cos(rad) * spd * 0.4 + (Math.random() - 0.5) * 10;
                p.vy = -spd * 0.5 + (Math.random() - 0.5) * 8;
                p.size = (12 + Math.random() * 16) * zoomScale;
                p.maxAlpha = (0.6 + Math.random() * 0.35) * intensityMultiplier;
                p.alpha = 0;
                p.life = 0;
                p.maxLife = 8 + Math.random() * 8;
                p.spriteIdx = sprColl.spores.length > 0 ? Math.floor(Math.random() * sprColl.spores.length) : 0;
                break;
            }
            case 'ash': {
                const spd = (40 + Math.random() * 55) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (10 + Math.random() * 16) * zoomScale;
                p.maxAlpha = (0.65 + Math.random() * 0.3) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.rot = Math.random() * Math.PI * 2;
                p.vRot = (Math.random() - 0.5) * 2.2;
                p.spriteIdx = sprColl.ash.length > 0 ? Math.floor(Math.random() * sprColl.ash.length) : 0;
                p.maxLife = 9999;
                break;
            }
            case 'arcane': {
                const spd = (24 + Math.random() * 36) * speedMultiplier;
                p.vx = Math.cos(rad) * spd * 0.5 + (Math.random() - 0.5) * 16;
                p.vy = -spd;
                p.size = (18 + Math.random() * 22) * zoomScale;
                p.maxAlpha = (0.7 + Math.random() * 0.3) * intensityMultiplier;
                p.alpha = 0;
                p.life = 0;
                p.maxLife = 5 + Math.random() * 5;
                p.spriteIdx = sprColl.arcane.length > 0 ? Math.floor(Math.random() * sprColl.arcane.length) : 0;
                break;
            }
            case 'aurora': {
                const spd = (14 + Math.random() * 20) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = (Math.random() - 0.5) * 8;
                p.size = (50 + Math.random() * 70) * zoomScale;
                p.maxAlpha = (0.35 + Math.random() * 0.35) * intensityMultiplier;
                p.alpha = 0;
                p.life = 0;
                p.maxLife = 6 + Math.random() * 6;
                break;
            }
            case 'void': {
                const spd = (20 + Math.random() * 28) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd * 0.5;
                p.size = (110 + Math.random() * 120) * zoomScale;
                p.maxAlpha = (0.55 + Math.random() * 0.35) * intensityMultiplier;
                p.maxLife = 8 + Math.random() * 8;
                p.life = isInitial ? Math.random() * p.maxLife : 0;
                const halfLife = p.maxLife / 2;
                p.alpha = isInitial
                    ? (p.life < halfLife ? p.life / halfLife : Math.max(0, 1 - (p.life - halfLife) / halfLife)) *
                      p.maxAlpha
                    : 0;
                p.rot = Math.random() * Math.PI * 2;
                p.vRot = (Math.random() - 0.5) * 0.25;
                p.spriteIdx = sprColl.void.length > 0 ? Math.floor(Math.random() * sprColl.void.length) : 0;
                break;
            }
            case 'td_rain':
            case 'td_storm': {
                const isStorm = preset === 'td_storm';
                // Overhead rain: drops fall nearly straight down into expanding puddle ripples
                const windDrift = (layer.speed || 1.0) * 18;
                p.vx = Math.cos(rad) * windDrift + (Math.random() - 0.5) * 12;
                p.vy = Math.sin(rad) * windDrift + (Math.random() - 0.5) * 12;
                p.size = (isStorm ? 14 + Math.random() * 14 : 10 + Math.random() * 10) * zoomScale;
                p.length = (isStorm ? 4 + Math.random() * 4 : 3 + Math.random() * 3) * zoomScale;
                p.maxAlpha = (isStorm ? 0.55 + Math.random() * 0.3 : 0.42 + Math.random() * 0.28) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.maxLife =
                    (isStorm ? 0.45 + Math.random() * 0.45 : 0.6 + Math.random() * 0.55) /
                    Math.max(0.35, speedMultiplier * 0.7);
                p.life = isInitial ? Math.random() * p.maxLife : 0;
                break;
            }
            case 'td_hail': {
                const windDrift = (layer.speed || 1.0) * 28;
                p.vx = Math.cos(rad) * windDrift + (Math.random() - 0.5) * 24;
                p.vy = Math.sin(rad) * windDrift + (Math.random() - 0.5) * 24;
                p.size = (6 + Math.random() * 6) * zoomScale;
                p.maxAlpha = (0.75 + Math.random() * 0.25) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.maxLife = (0.35 + Math.random() * 0.35) / Math.max(0.35, speedMultiplier * 0.7);
                p.life = isInitial ? Math.random() * p.maxLife : 0;
                p.spriteIdx = sprColl.hail.length > 0 ? Math.floor(Math.random() * sprColl.hail.length) : 0;
                break;
            }
            case 'td_snow': {
                const driftAngle = rad + (Math.random() - 0.5) * 1.4;
                const spd = (14 + Math.random() * 24) * speedMultiplier;
                p.vx = Math.cos(driftAngle) * spd;
                p.vy = Math.sin(driftAngle) * spd;
                p.size = (10 + Math.random() * 10) * zoomScale;
                p.maxAlpha = (0.55 + Math.random() * 0.35) * intensityMultiplier;
                p.maxLife = 2.8 + Math.random() * 2.8;
                p.life = isInitial ? Math.random() * p.maxLife : 0;
                p.alpha = p.maxAlpha;
                p.spriteIdx = sprColl.snow.length > 0 ? Math.floor(Math.random() * sprColl.snow.length) : 0;
                break;
            }
            case 'td_leaves': {
                const driftAngle = rad + (Math.random() - 0.5) * 1.2;
                const spd = (25 + Math.random() * 40) * speedMultiplier;
                p.vx = Math.cos(driftAngle) * spd;
                p.vy = Math.sin(driftAngle) * spd;
                p.size = (18 + Math.random() * 14) * zoomScale;
                p.maxAlpha = (0.65 + Math.random() * 0.3) * intensityMultiplier;
                p.maxLife = 3.2 + Math.random() * 2.8;
                p.life = isInitial ? Math.random() * p.maxLife : 0;
                p.alpha = p.maxAlpha;
                p.rot = Math.random() * Math.PI * 2;
                p.vRot = (Math.random() - 0.5) * 2.4;
                p.spriteIdx = sprColl.leaves.length > 0 ? Math.floor(Math.random() * sprColl.leaves.length) : 0;
                break;
            }
            case 'td_embers': {
                const spd = (18 + Math.random() * 32) * speedMultiplier;
                p.vx = Math.cos(rad) * spd + (Math.random() - 0.5) * 22 * speedMultiplier;
                p.vy = Math.sin(rad) * spd + (Math.random() - 0.5) * 22 * speedMultiplier;
                p.size = (8 + Math.random() * 12) * zoomScale;
                p.maxAlpha = (0.7 + Math.random() * 0.3) * intensityMultiplier;
                p.maxLife = 2.0 + Math.random() * 2.2;
                p.life = isInitial ? Math.random() * p.maxLife : 0;
                p.alpha = 0;
                p.spriteIdx = sprColl.embers.length > 0 ? Math.floor(Math.random() * sprColl.embers.length) : 0;
                break;
            }
            case 'td_clouds': {
                const spd = (24 + Math.random() * 26) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (280 + Math.random() * 280) * zoomScale;
                p.maxAlpha = (0.28 + Math.random() * 0.22) * intensityMultiplier;
                p.life = isInitial ? 10 : 0;
                p.alpha = p.maxAlpha;
                p.rot = rad + (Math.random() - 0.5) * 0.4;
                p.maxLife = 9999;
                break;
            }
            case 'td_canopy': {
                const spd = (6 + Math.random() * 8) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (90 + Math.random() * 110) * zoomScale;
                p.maxAlpha = (0.2 + Math.random() * 0.18) * intensityMultiplier;
                p.maxLife = 6 + Math.random() * 6;
                p.life = isInitial ? Math.random() * p.maxLife : 0;
                p.alpha = p.maxAlpha;
                p.spriteIdx = sprColl.sunlight.length > 0 ? Math.floor(Math.random() * sprColl.sunlight.length) : 0;
                break;
            }
            case 'td_caustics': {
                const spd = (16 + Math.random() * 20) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (75 + Math.random() * 85) * zoomScale;
                p.maxAlpha = (0.18 + Math.random() * 0.16) * intensityMultiplier;
                p.maxLife = 5 + Math.random() * 5;
                p.life = isInitial ? Math.random() * p.maxLife : 0;
                p.alpha = p.maxAlpha;
                p.rot = Math.random() * Math.PI * 2;
                p.vRot = (Math.random() - 0.5) * 0.25;
                break;
            }
            case 'td_mist': {
                const spd = (22 + Math.random() * 24) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (220 + Math.random() * 200) * zoomScale;
                p.maxAlpha = (0.26 + Math.random() * 0.2) * intensityMultiplier;
                p.maxLife = 10 + Math.random() * 10;
                p.life = isInitial ? Math.random() * p.maxLife : 0;
                p.alpha = p.maxAlpha;
                p.rot = Math.random() * Math.PI * 2;
                p.vRot = (Math.random() - 0.5) * 0.15;
                p.spriteIdx = sprColl.fog.length > 0 ? Math.floor(Math.random() * sprColl.fog.length) : 0;
                break;
            }
            case 'td_swarm': {
                const spd = (95 + Math.random() * 85) * speedMultiplier;
                p.vx = Math.cos(rad) * spd;
                p.vy = Math.sin(rad) * spd;
                p.size = (4 + Math.random() * 4.5) * zoomScale;
                p.maxAlpha = (0.65 + Math.random() * 0.3) * intensityMultiplier;
                p.alpha = p.maxAlpha;
                p.rot = rad;
                p.maxLife = 9999;
                break;
            }
            default:
                p.active = false;
                break;
        }
    }

    // =========================================================================
    // Pool Partitioning & Reseed
    // =========================================================================
    function reseedPool() {
        const numLayers = activeConfig.effects.length;
        if (numLayers === 0 || currentQuality === 'off') {
            for (let i = 0; i < MAX_POOL; i++) particles[i].active = false;
            for (let i = 0; i < MAX_SPLASHES; i++) splashes[i].active = false;
            activeParticleCount = 0;
            return;
        }

        let currentIdx = 0;
        const areaScale = getAreaScale();
        const perLayerCap = Math.floor(MAX_POOL / numLayers);
        for (let k = 0; k < numLayers; k++) {
            const layer = activeConfig.effects[k];
            const budget = PARTICLE_BUDGETS[layer.preset] || { high: 100, low: 40 };
            const base = currentQuality === 'low' ? budget.low : budget.high;
            const intensity = Math.max(0.1, Math.min(1.0, layer.intensity || 0.7));
            const multiScale = numLayers === 1 ? 1.0 : numLayers === 2 ? 0.75 : 0.6;
            const layerBudget = Math.min(
                perLayerCap,
                Math.max(5, Math.round(base * intensity * multiScale * areaScale))
            );

            for (let i = 0; i < layerBudget && currentIdx < MAX_POOL; i++, currentIdx++) {
                const p = particles[currentIdx];
                p.layerIdx = k;
                initParticle(p, true);
            }
        }

        activeParticleCount = currentIdx;

        // Deactivate unused particles in pool
        for (let i = currentIdx; i < MAX_POOL; i++) {
            particles[i].active = false;
        }
        for (let i = 0; i < MAX_SPLASHES; i++) {
            splashes[i].active = false;
        }
    }

    // =========================================================================
    // Core Animation & Render Loop
    // =========================================================================
    let isPaused = false;

    function step(timestamp) {
        if (isPaused) {
            animFrameId = null;
            return;
        }
        if (lastRenderTime && timestamp - lastRenderTime < WEATHER_FRAME_INTERVAL - 2) {
            animFrameId = requestAnimationFrame(step);
            return;
        }
        lastRenderTime = timestamp;
        if (!lastTime) lastTime = timestamp;
        const dt = Math.min((timestamp - lastTime) / 1000, 0.1);
        lastTime = timestamp;
        simTime += dt;

        ctx.setTransform(bufferScale, 0, 0, bufferScale, 0, 0);

        if (currentQuality === 'off' || activeConfig.effects.length === 0 || width <= 0 || height <= 0) {
            ctx.clearRect(0, 0, width, height);
            animFrameId = null;
            return;
        }

        ctx.clearRect(0, 0, width, height);

        // 1. Ambient Atmospheric Washes & Tints
        for (let k = 0; k < activeConfig.effects.length; k++) {
            const layer = activeConfig.effects[k];
            if (layer.ambientWash === false) continue;

            const intensity = Math.max(0.1, Math.min(1.0, layer.intensity || 0.7));
            let washColor = null;
            let washAlpha = 0;

            switch (layer.preset) {
                case 'rain':
                case 'td_rain':
                    washColor = '#24354a';
                    washAlpha = 0.12 * intensity;
                    break;
                case 'storm':
                case 'td_storm':
                    washColor = '#0f1726';
                    washAlpha = 0.22 * intensity;
                    break;
                case 'snow':
                case 'td_snow':
                    washColor = '#cce3f5';
                    washAlpha = 0.08 * intensity;
                    break;
                case 'hail':
                case 'td_hail':
                    washColor = '#7a96b8';
                    washAlpha = 0.14 * intensity;
                    break;
                case 'fog':
                case 'td_mist':
                    washColor = '#cbd7e6';
                    washAlpha = 0.18 * intensity;
                    break;
                case 'sandstorm':
                    washColor = '#b88c4a';
                    washAlpha = 0.18 * intensity;
                    break;
                case 'sunlight':
                case 'td_canopy':
                    washColor = '#f5c862';
                    washAlpha = 0.14 * intensity;
                    break;
                case 'leaves':
                case 'td_leaves':
                    washColor = '#a65e28';
                    washAlpha = 0.08 * intensity;
                    break;
                case 'fireflies':
                    washColor = '#0a1424';
                    washAlpha = 0.22 * intensity;
                    break;
                case 'spores':
                    washColor = '#0f382e';
                    washAlpha = 0.16 * intensity;
                    break;
                case 'underwater':
                case 'td_caustics':
                    washColor = '#0d4775';
                    washAlpha = 0.2 * intensity;
                    break;
                case 'embers':
                case 'td_embers':
                    washColor = '#5e1d0c';
                    washAlpha = 0.14 * intensity;
                    break;
                case 'ash':
                    washColor = '#1c1c22';
                    washAlpha = 0.24 * intensity;
                    break;
                case 'arcane':
                    washColor = '#3c185c';
                    washAlpha = 0.16 * intensity;
                    break;
                case 'aurora':
                    washColor = '#0a1d2e';
                    washAlpha = 0.18 * intensity;
                    break;
                case 'void':
                    washColor = '#0c0617';
                    washAlpha = 0.28 * intensity;
                    break;
            }

            // Blend preset wash with layer's custom Color Tint if specified
            if (washColor) {
                if (layer.colorStrength > 0.05 && layer.color) {
                    const blended = blendColorRgb(washColor, layer.color, layer.colorStrength);
                    washColor = `rgb(${blended.r}, ${blended.g}, ${blended.b})`;
                }
                ctx.save();
                ctx.fillStyle = washColor;
                ctx.globalAlpha = Math.min(0.55, washAlpha);
                ctx.fillRect(0, 0, width, height);
                ctx.restore();
            }

            // Additional custom color/tint overlay if GM configured extra strength
            if (layer.colorStrength > 0 && layer.color) {
                ctx.save();
                ctx.fillStyle = layer.color;
                ctx.globalAlpha = Math.min(0.35, layer.colorStrength * 0.25);
                ctx.fillRect(0, 0, width, height);
                ctx.restore();
            }
            if (layer.tintOpacity > 0 && layer.tint) {
                ctx.save();
                ctx.globalAlpha = Math.max(0, Math.min(0.85, layer.tintOpacity));
                ctx.fillStyle = layer.tint;
                ctx.fillRect(0, 0, width, height);
                ctx.restore();
            }
        }

        // 2. Render Layers
        let hasStorm = false;
        for (let k = 0; k < activeConfig.effects.length; k++) {
            const layer = activeConfig.effects[k];
            if (layer.preset === 'storm' || layer.preset === 'td_storm') hasStorm = true;
            renderLayer(dt, k, layer);
        }

        // 3. Render Ground Splashes (from rain/storm/hail)
        renderSplashes(dt);

        // 4. Thunderstorm Lightning Overlay
        if (hasStorm) {
            updateLightning(dt);
            if (lightningState.alpha > 0) {
                ctx.save();
                ctx.fillStyle = `rgba(235, 245, 255, ${lightningState.alpha.toFixed(2)})`;
                ctx.fillRect(0, 0, width, height);
                ctx.restore();
            }
        }

        animFrameId = requestAnimationFrame(step);
    }

    function renderLayer(dt, layerIdx, layer) {
        switch (layer.preset) {
            case 'rain':
                renderRainStorm(dt, layerIdx, layer, false);
                break;
            case 'storm':
                renderRainStorm(dt, layerIdx, layer, true);
                break;
            case 'snow':
                renderSnow(dt, layerIdx, layer);
                break;
            case 'hail':
                renderHail(dt, layerIdx, layer);
                break;
            case 'fog':
                renderFog(dt, layerIdx, layer);
                break;
            case 'embers':
                renderEmbers(dt, layerIdx, layer);
                break;
            case 'leaves':
                renderLeaves(dt, layerIdx, layer);
                break;
            case 'sandstorm':
                renderSandstorm(dt, layerIdx, layer);
                break;
            case 'underwater':
                renderUnderwater(dt, layerIdx, layer);
                break;
            case 'sunlight':
                renderSunlight(dt, layerIdx, layer);
                break;
            case 'fireflies':
                renderFireflies(dt, layerIdx, layer);
                break;
            case 'spores':
                renderSpores(dt, layerIdx, layer);
                break;
            case 'ash':
                renderAsh(dt, layerIdx, layer);
                break;
            case 'arcane':
                renderArcane(dt, layerIdx, layer);
                break;
            case 'aurora':
                renderAurora(dt, layerIdx, layer);
                break;
            case 'void':
                renderVoid(dt, layerIdx, layer);
                break;
            case 'td_rain':
                renderTopDownRainStorm(dt, layerIdx, layer, false);
                break;
            case 'td_storm':
                renderTopDownRainStorm(dt, layerIdx, layer, true);
                break;
            case 'td_hail':
                renderTopDownHail(dt, layerIdx, layer);
                break;
            case 'td_snow':
                renderTopDownDepthParticles(dt, layerIdx, layer, 'snow', false);
                break;
            case 'td_leaves':
                renderTopDownDepthParticles(dt, layerIdx, layer, 'leaves', false);
                break;
            case 'td_embers':
                renderTopDownDepthParticles(dt, layerIdx, layer, 'embers', true);
                break;
            case 'td_clouds':
                renderTopDownClouds(dt, layerIdx, layer);
                break;
            case 'td_canopy':
                renderTopDownCanopy(dt, layerIdx, layer);
                break;
            case 'td_caustics':
                renderTopDownCaustics(dt, layerIdx, layer);
                break;
            case 'td_mist':
                renderFog(dt, layerIdx, layer);
                break;
            case 'td_swarm':
                renderTopDownSwarm(dt, layerIdx, layer);
                break;
        }
    }

    // --- Rain & Storm Renderer ---
    function renderRainStorm(dt, layerIdx, layer, isStorm) {
        ctx.save();
        const baseColor = layer.colorStrength > 0.05 ? layer.color : isStorm ? '#d7ebff' : '#c8e1ff';
        ctx.lineCap = 'round';
        ctx.beginPath();

        const zoomScale = Math.max(0.25, Math.min(6.0, (layer.zoom || 1.0) * getGridScale()));

        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.x += p.vx * dt;
            p.y += p.vy * dt;

            const { tailX, tailY } = computeRainTail(p.x, p.y, p.vx, p.vy, p.length);

            ctx.lineWidth = p.size;
            ctx.moveTo(tailX, tailY);
            ctx.lineTo(p.x, p.y);

            if (p.y > height + 50 || p.y < -60 || p.x > width + 120 || p.x < -120) {
                if (p.y >= height - 40 && Math.random() < 0.3) {
                    spawnSplash(p.x, height - 10 - Math.random() * 20, zoomScale, baseColor);
                }
                initParticle(p, false);
            }
        }
        ctx.strokeStyle = hexToRgba(baseColor, isStorm ? 0.75 : 0.65);
        ctx.stroke();
        ctx.restore();
    }

    // --- Ground Splashes Renderer ---
    function renderSplashes(dt) {
        ctx.save();
        for (let i = 0; i < MAX_SPLASHES; i++) {
            const s = splashes[i];
            if (!s.active) continue;
            s.r += dt * (s.isHail ? 36 : 26);
            s.alpha -= dt * (s.isHail ? 2.4 : 1.8);
            if (s.alpha <= 0 || s.r >= s.maxR) {
                s.active = false;
                continue;
            }
            ctx.strokeStyle = hexToRgba(s.color || (s.isHail ? '#eaf6ff' : '#c8e1ff'), Math.max(0, s.alpha));
            if (s.isHail) {
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(s.x - s.r, s.y);
                ctx.lineTo(s.x + s.r, s.y);
                ctx.moveTo(s.x, s.y - s.r * 0.55);
                ctx.lineTo(s.x, s.y + s.r * 0.55);
                ctx.stroke();
            } else {
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.ellipse(s.x, s.y, s.r, s.r * 0.45, 0, 0, Math.PI * 2);
                ctx.stroke();
            }
        }
        ctx.restore();
    }

    // --- Snow Renderer ---
    function renderSnow(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.phase += dt * 2.2;
            const gScale = getGridScale();
            const sway = Math.sin(p.phase) * 22 * gScale;
            const flow = sampleFlow(p.x, p.y, 0.0022, 28);

            p.x += (p.vx + sway + flow.fx) * dt;
            p.y += (p.vy + flow.fy * 0.4) * dt;

            const spr = sprColl.snow[p.spriteIdx] || sprColl.snow[0];
            if (spr) {
                ctx.globalAlpha = p.alpha;
                ctx.drawImage(spr, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            }

            if (p.y > height + 50 || p.y < -60 || p.x > width + 80 || p.x < -80) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Volumetric Fog Renderer ---
    function renderFog(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            const flow = sampleFlow(p.x, p.y, 0.0012, 24);
            p.x += (p.vx + flow.fx) * dt;
            p.y += (p.vy + flow.fy) * dt;
            p.rot += p.vRot * dt;

            const halfLife = p.maxLife / 2;
            if (p.life < halfLife) {
                p.alpha = (p.life / halfLife) * p.maxAlpha;
            } else {
                p.alpha = Math.max(0, (1 - (p.life - halfLife) / halfLife) * p.maxAlpha);
            }

            const spr = sprColl.fog[p.spriteIdx] || sprColl.fog[0];
            if (spr && p.alpha > 0.005) {
                ctx.save();
                ctx.globalAlpha = p.alpha;
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot);
                ctx.drawImage(spr, -p.size / 2, -p.size / 2, p.size, p.size);
                ctx.restore();
            }

            if (
                p.life >= p.maxLife ||
                p.x > width + p.size ||
                p.x < -p.size ||
                p.y > height + p.size ||
                p.y < -p.size
            ) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Embers Renderer ---
    function renderEmbers(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            p.phase += dt * 3.5;
            const gScale = getGridScale();
            const flow = sampleFlow(p.x, p.y, 0.003, 38);
            p.x += (p.vx + Math.sin(p.phase) * 18 * gScale + flow.fx) * dt;
            p.y += (p.vy + flow.fy * 0.6) * dt;

            const progress = p.life / p.maxLife;
            const flicker = 0.85 + Math.sin(p.phase * 2) * 0.15;
            p.alpha = Math.max(0, 1 - progress) * p.maxAlpha * flicker;

            const spr = sprColl.embers[p.spriteIdx] || sprColl.embers[0];
            if (spr && p.alpha > 0.01) {
                ctx.globalAlpha = p.alpha;
                ctx.drawImage(spr, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            }

            if (p.life >= p.maxLife || p.y < -20 || p.y > height + 30 || p.x > width + 50 || p.x < -50) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Autumn Leaves Renderer ---
    function renderLeaves(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.phase += dt * 2.8;
            const gScale = getGridScale();
            const flutter = Math.sin(p.phase) * 45 * gScale;
            const flow = sampleFlow(p.x, p.y, 0.002, 46);
            p.x += (p.vx + flutter + flow.fx) * dt;
            p.y += (p.vy + flow.fy * 0.5) * dt;
            p.rot += (p.vRot + Math.cos(p.phase) * 1.5) * dt;

            const spr = sprColl.leaves[p.spriteIdx] || sprColl.leaves[0];
            if (spr) {
                ctx.save();
                ctx.globalAlpha = p.alpha;
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot);
                const scaleX = Math.cos(p.phase);
                ctx.scale(scaleX, 1);
                ctx.drawImage(spr, -p.size / 2, -p.size / 2, p.size, p.size);
                ctx.restore();
            }

            if (p.y > height + 50 || p.y < -50 || p.x > width + 70 || p.x < -70) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Sandstorm Renderer ---
    function renderSandstorm(dt, layerIdx, layer) {
        ctx.save();
        ctx.fillStyle = layer.colorStrength > 0.05 ? hexToRgba(layer.color, 0.08) : 'rgba(215, 175, 110, 0.08)';
        ctx.fillRect(0, 0, width, height);
        ctx.restore();

        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.x += p.vx * dt;
            p.y += p.vy * dt;

            const spr = sprColl.sand[p.spriteIdx] || sprColl.sand[0];
            if (spr) {
                ctx.globalAlpha = p.alpha;
                ctx.drawImage(spr, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            }

            if (p.x > width + 60 || p.y > height + 60 || p.x < -60 || p.y < -60) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Underwater Renderer ---
    function renderUnderwater(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.phase += dt * 2.0;
            const wobble = Math.sin(p.phase) * 14;
            p.x += (p.vx + wobble) * dt;
            p.y += p.vy * dt;

            const spr = sprColl.underwater[p.spriteIdx] || sprColl.underwater[0];
            if (spr) {
                ctx.globalAlpha = p.alpha;
                ctx.drawImage(spr, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            }

            if (p.y < -30 || p.y > height + 40 || p.x > width + 40 || p.x < -40) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Hail Renderer ---
    function renderHail(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        const zoomScale = Math.max(0.25, Math.min(6.0, (layer.zoom || 1.0) * getGridScale()));
        const baseColor = layer.colorStrength > 0.05 ? layer.color : '#e2f4ff';

        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.x += p.vx * dt;
            p.y += p.vy * dt;

            const spr = sprColl.hail[p.spriteIdx] || sprColl.hail[0];
            if (spr) {
                ctx.globalAlpha = p.alpha;
                ctx.drawImage(spr, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            }

            // Ground impact ricochet
            if (p.y >= height - 35 && p.bounces === 0 && Math.random() < 0.35) {
                p.bounces = 1;
                spawnSplash(p.x, height - 10 - Math.random() * 20, zoomScale, baseColor, true);
            }

            if (p.y > height + 40 || p.y < -50 || p.x > width + 70 || p.x < -70) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Bright Sunlight & God Rays Renderer ---
    let sunlightPhase = 0;
    function renderSunlight(dt, layerIdx, layer) {
        sunlightPhase += dt * (layer.speed || 1.0) * 0.6;
        const rad = (layer.direction ?? 65) * (Math.PI / 180);
        const cosA = Math.cos(rad);
        const sinA = Math.sin(rad);
        const intensity = Math.max(0.1, Math.min(1.0, layer.intensity || 0.7));
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];

        // 1. Draw God Rays (angled crepuscular sunbeams)
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const beamColor = layer.colorStrength > 0.05 ? layer.color : '#ffecb3';
        const numBeams = 4;
        const beamWidth = width / numBeams;

        for (let b = 0; b < numBeams; b++) {
            const beamOsc = Math.sin(sunlightPhase + b * 1.6) * 0.5 + 0.5;
            const beamAlpha = (0.04 + beamOsc * 0.08) * intensity;
            if (beamAlpha <= 0.005) continue;

            const startX = b * beamWidth * 1.2 - width * 0.1;
            const slantOffset = (height + 100) * (cosA / (Math.abs(sinA) || 0.5));

            const grad = ctx.createLinearGradient(startX, 0, startX + slantOffset * 0.5, height);
            grad.addColorStop(0, hexToRgba(beamColor, beamAlpha * 1.5));
            grad.addColorStop(0.5, hexToRgba(beamColor, beamAlpha));
            grad.addColorStop(1, hexToRgba(beamColor, 0));

            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(startX, -50);
            ctx.lineTo(startX + beamWidth * 0.7, -50);
            ctx.lineTo(startX + slantOffset + beamWidth * 1.2, height + 50);
            ctx.lineTo(startX + slantOffset, height + 50);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();

        // 2. Draw drifting illuminated golden dust motes
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.phase += dt * 1.5;
            const sway = Math.sin(p.phase) * 12;
            p.x += (p.vx + sway) * dt;
            p.y += p.vy * dt;

            const spr = sprColl.sunlight[p.spriteIdx] || sprColl.sunlight[0];
            if (spr) {
                const pulse = 0.75 + Math.sin(p.phase * 2) * 0.25;
                ctx.globalAlpha = p.alpha * pulse;
                ctx.drawImage(spr, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            }

            if (p.x > width + 40 || p.x < -40 || p.y > height + 40 || p.y < -40) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Night Fireflies Renderer ---
    function renderFireflies(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            p.phase += dt * 2.2;

            // Organic meandering flight
            p.x += (p.vx + Math.sin(p.phase) * 22) * dt;
            p.y += (p.vy + Math.cos(p.phase * 0.8) * 18) * dt;

            // Breathing bioluminescent pulse
            const pulse = 0.35 + 0.65 * (Math.sin(p.phase * 3.0) * 0.5 + 0.5);
            const halfLife = p.maxLife / 2;
            let envelope = 1.0;
            if (p.life < halfLife) {
                envelope = p.life / halfLife;
            } else {
                envelope = Math.max(0, 1 - (p.life - halfLife) / halfLife);
            }

            p.alpha = envelope * p.maxAlpha * pulse;

            const spr = sprColl.fireflies[p.spriteIdx] || sprColl.fireflies[0];
            if (spr && p.alpha > 0.01) {
                ctx.globalAlpha = p.alpha;
                ctx.drawImage(spr, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            }

            if (p.life >= p.maxLife || p.x > width + 30 || p.x < -30 || p.y > height + 30 || p.y < -30) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Underdark Fungal Spores Renderer ---
    function renderSpores(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            p.phase += dt * 1.8;

            // Buoyant brownian motion drift
            p.x += (p.vx + Math.sin(p.phase) * 16) * dt;
            p.y += (p.vy + Math.sin(p.phase * 0.7) * 10) * dt;

            const halfLife = p.maxLife / 2;
            let envelope = 1.0;
            if (p.life < halfLife) {
                envelope = p.life / halfLife;
            } else {
                envelope = Math.max(0, 1 - (p.life - halfLife) / halfLife);
            }

            const pulse = 0.7 + 0.3 * Math.sin(p.phase * 2);
            p.alpha = envelope * p.maxAlpha * pulse;

            const spr = sprColl.spores[p.spriteIdx] || sprColl.spores[0];
            if (spr && p.alpha > 0.01) {
                ctx.globalAlpha = p.alpha;
                ctx.drawImage(spr, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            }

            if (p.life >= p.maxLife || p.y < -30 || p.y > height + 30 || p.x > width + 40 || p.x < -40) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Volcanic Ashfall Renderer ---
    function renderAsh(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.phase += dt * 2.4;
            const sway = Math.sin(p.phase) * 18;
            p.x += (p.vx + sway) * dt;
            p.y += p.vy * dt;
            p.rot += p.vRot * dt;

            const spr = sprColl.ash[p.spriteIdx] || sprColl.ash[0];
            if (spr) {
                ctx.save();
                ctx.globalAlpha = p.alpha;
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot);
                ctx.drawImage(spr, -p.size / 2, -p.size / 2, p.size, p.size);
                ctx.restore();
            }

            if (p.y > height + 40 || p.y < -40 || p.x > width + 60 || p.x < -60) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Arcane Wisps Renderer ---
    function renderArcane(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            p.phase += dt * 2.8;

            // Oscillating orbital float
            p.x += (p.vx + Math.sin(p.phase) * 20) * dt;
            p.y += p.vy * dt;

            const halfLife = p.maxLife / 2;
            let envelope = 1.0;
            if (p.life < halfLife) {
                envelope = p.life / halfLife;
            } else {
                envelope = Math.max(0, 1 - (p.life - halfLife) / halfLife);
            }

            const shimmer = 0.8 + 0.2 * Math.sin(p.phase * 4);
            p.alpha = envelope * p.maxAlpha * shimmer;

            const spr = sprColl.arcane[p.spriteIdx] || sprColl.arcane[0];
            if (spr && p.alpha > 0.01) {
                ctx.globalAlpha = p.alpha;
                ctx.drawImage(spr, p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
            }

            if (p.life >= p.maxLife || p.y < -30 || p.y > height + 30 || p.x > width + 40 || p.x < -40) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // --- Aurora Borealis & Astral Ribbons Renderer ---
    let auroraWaveTimer = 0;
    function renderAurora(dt, layerIdx, layer) {
        auroraWaveTimer += dt * (layer.speed || 1.0) * 0.75;
        const intensity = Math.max(0.1, Math.min(1.0, layer.intensity || 0.7));
        const rad = (layer.direction ?? 65) * (Math.PI / 180);
        const cosA = Math.cos(rad);

        // Undulating Northern Lights wave ribbons in upper atmosphere
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        const ribbons = [
            { col: '#34f5a4', yBase: height * 0.18, amp: 45, freq: 0.003, speedMult: 1.0, alpha: 0.22 * intensity },
            { col: '#3cb6ff', yBase: height * 0.26, amp: 55, freq: 0.0025, speedMult: 1.3, alpha: 0.18 * intensity },
            { col: '#b84dff', yBase: height * 0.34, amp: 40, freq: 0.0035, speedMult: 0.8, alpha: 0.16 * intensity }
        ];

        // Override color if custom layer color is specified
        if (layer.colorStrength > 0.05 && layer.color) {
            ribbons[0].col = layer.color;
            ribbons[1].col = layer.color;
        }

        ribbons.forEach((rib) => {
            ctx.beginPath();
            const stepX = 30;
            ctx.moveTo(-50, rib.yBase);

            for (let x = -50; x <= width + 50; x += stepX) {
                const wave = Math.sin(x * rib.freq + auroraWaveTimer * rib.speedMult + cosA * 2) * rib.amp;
                const wave2 = Math.cos(x * rib.freq * 1.8 - auroraWaveTimer * 0.5) * (rib.amp * 0.4);
                ctx.lineTo(x, rib.yBase + wave + wave2);
            }

            ctx.lineTo(width + 50, -50);
            ctx.lineTo(-50, -50);
            ctx.closePath();

            const gradKey = `${rib.yBase}|${rib.amp}|${rib.col}|${rib.alpha}`;
            if (!rib._grad || rib._gradKey !== gradKey) {
                const grad = ctx.createLinearGradient(0, rib.yBase - rib.amp * 1.5, 0, rib.yBase + rib.amp * 2);
                grad.addColorStop(0, hexToRgba(rib.col, 0));
                grad.addColorStop(0.4, hexToRgba(rib.col, rib.alpha));
                grad.addColorStop(0.85, hexToRgba(rib.col, rib.alpha * 0.4));
                grad.addColorStop(1, hexToRgba(rib.col, 0));
                rib._grad = grad;
                rib._gradKey = gradKey;
            }

            ctx.fillStyle = rib._grad;
            ctx.fill();
        });

        ctx.restore();
    }

    // --- Void Tendrils & Shadowfell Gloom Renderer ---
    let voidAnimTimer = 0;
    function renderVoid(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        const intensity = Math.max(0.1, Math.min(1.0, layer.intensity || 0.7));
        const speedMultiplier = Math.max(0.2, layer.speed || 1.0);
        const zoomScale = Math.max(0.25, Math.min(6.0, (layer.zoom || 1.0) * getGridScale()));
        const rad = ((layer.direction !== undefined ? layer.direction : 65) * Math.PI) / 180;

        voidAnimTimer += dt * speedMultiplier;

        // 1. Procedural Writhing Void Tendrils
        const tendrilCount =
            currentQuality === 'low' ? Math.max(2, Math.round(4 * intensity)) : Math.max(3, Math.round(7 * intensity));

        // Colors: ethereal violet glow outer, obsidian shadow core inner
        let glowRgb = { r: 168, g: 85, b: 247 }; // #a855f7
        let coreRgb = { r: 10, g: 3, b: 20 }; // #0a0314
        if (layer.colorStrength > 0.05 && layer.color) {
            glowRgb = blendColorRgb('#a855f7', layer.color, layer.colorStrength);
            coreRgb = blendColorRgb('#0a0314', layer.color, layer.colorStrength * 0.4);
        }

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Animate multiple serpentine tendrils creeping through the realm
        for (let t = 0; t < tendrilCount; t++) {
            const phase = t * 1.618;
            // Lissajous organic drift across viewport
            const driftX = width * 0.15 + width * 0.7 * (0.5 + 0.45 * Math.sin(voidAnimTimer * 0.25 + phase * 2));
            const driftY = height * 0.15 + height * 0.7 * (0.5 + 0.45 * Math.cos(voidAnimTimer * 0.2 + phase * 1.5));

            const tendrilLen = (200 + (t % 4) * 85) * zoomScale;
            const segments = 12;
            const stepLen = tendrilLen / segments;

            // Generate points along the writhing spline
            const points = [];
            let curX = driftX;
            let curY = driftY;
            points.push({ x: curX, y: curY });

            let heading = rad + Math.sin(voidAnimTimer * 0.6 + phase) * 0.5;

            for (let s = 1; s <= segments; s++) {
                const sFrac = s / segments;
                // Harmonic undulating sine waves
                const wave1 = Math.sin(sFrac * 4.5 + voidAnimTimer * 2.2 + phase) * (0.45 * intensity);
                const wave2 = Math.cos(sFrac * 2.5 - voidAnimTimer * 1.3 + phase * 0.7) * (0.35 * intensity);
                heading += wave1 + wave2;

                curX += Math.cos(heading) * stepLen;
                curY += Math.sin(heading) * stepLen;
                points.push({ x: curX, y: curY });
            }

            // Draw Tendril Pass 1: Outer Luminous Violet Glow
            ctx.beginPath();
            ctx.moveTo(points[0].x, points[0].y);
            for (let pIdx = 1; pIdx < points.length; pIdx++) {
                ctx.lineTo(points[pIdx].x, points[pIdx].y);
            }
            const glowAlpha = Math.min(0.65, 0.42 * intensity);
            ctx.strokeStyle = `rgba(${glowRgb.r}, ${glowRgb.g}, ${glowRgb.b}, ${glowAlpha})`;
            ctx.lineWidth = (10 + (t % 3) * 4) * zoomScale;
            ctx.stroke();

            // Draw Tendril Pass 2: Obsidian Shadow Core
            ctx.beginPath();
            ctx.moveTo(points[0].x, points[0].y);
            for (let pIdx = 1; pIdx < points.length; pIdx++) {
                ctx.lineTo(points[pIdx].x, points[pIdx].y);
            }
            const coreAlpha = Math.min(0.9, 0.75 * intensity);
            ctx.strokeStyle = `rgba(${coreRgb.r}, ${coreRgb.g}, ${coreRgb.b}, ${coreAlpha})`;
            ctx.lineWidth = (4 + (t % 2) * 2) * zoomScale;
            ctx.stroke();

            // Tip motes / pulsating ethereal beads at the tip of each tendril
            const tip = points[points.length - 1];
            const pulse = 0.5 + 0.5 * Math.sin(voidAnimTimer * 3 + phase);
            ctx.beginPath();
            ctx.arc(tip.x, tip.y, (3 + pulse * 4) * zoomScale, 0, Math.PI * 2);
            ctx.fillStyle = `rgba(${glowRgb.r}, ${glowRgb.g}, ${glowRgb.b}, ${0.6 * intensity})`;
            ctx.fill();
        }

        ctx.restore();

        // 2. Drifting Shadow Wisps & Gloom Smoke Particles
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            const flow = sampleFlow(p.x, p.y, 0.0012, 24);
            p.x += (p.vx + flow.fx) * dt;
            p.y += (p.vy + flow.fy) * dt;
            p.rot += p.vRot * dt;

            const halfLife = p.maxLife / 2;
            let envelope = 1.0;
            if (p.life < halfLife) {
                envelope = p.life / halfLife;
            } else {
                envelope = Math.max(0, 1 - (p.life - halfLife) / halfLife);
            }

            p.alpha = envelope * p.maxAlpha;

            const spr = sprColl.void[p.spriteIdx] || sprColl.void[0];
            if (spr && p.alpha > 0.005) {
                ctx.save();
                ctx.globalAlpha = p.alpha;
                ctx.translate(p.x, p.y);
                ctx.rotate(p.rot);
                ctx.drawImage(spr, -p.size / 2, -p.size / 2, p.size, p.size);
                ctx.restore();
            }

            if (
                p.life >= p.maxLife ||
                p.x > width + p.size ||
                p.x < -p.size ||
                p.y > height + p.size ||
                p.y < -p.size
            ) {
                initParticle(p, false);
            }
        }
        ctx.globalAlpha = 1.0;
    }

    // =========================================================================
    // =========================================================================
    // Top-Down Battlemap Renderers (Bird's-Eye Overhead Perspective)
    // =========================================================================
    function renderTopDownRainStorm(dt, layerIdx, layer, isStorm) {
        ctx.save();
        const baseColor = layer.colorStrength > 0.05 ? layer.color : isStorm ? '#d7ebff' : '#b8dcff';
        const zoomScale = Math.max(0.4, Math.min(4.0, layer.zoom || 1.0));

        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            const progress = Math.min(1, p.life / p.maxLife);

            if (progress < 0.28) {
                // Phase 1: Drop descending straight toward the ground (foreshortened dot/micro-streak)
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                const fallT = progress / 0.28;
                const dotRadius = Math.max(1.1, (1.8 - fallT * 0.7) * zoomScale);
                ctx.fillStyle = hexToRgba(baseColor, p.maxAlpha * (0.45 + 0.55 * fallT));
                ctx.beginPath();
                ctx.arc(p.x, p.y, dotRadius, 0, Math.PI * 2);
                ctx.fill();
            } else {
                // Phase 2: Expanding concentric puddle ripple on the ground plane
                const rippleT = (progress - 0.28) / 0.72;
                const radius = Math.max(2, p.size * rippleT);
                const alpha = p.maxAlpha * (1 - rippleT) * 0.85;
                ctx.strokeStyle = hexToRgba(baseColor, alpha);
                ctx.lineWidth = Math.max(1.0, (1.5 - rippleT * 0.6) * zoomScale);
                ctx.beginPath();
                ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
                ctx.stroke();

                if (isStorm && rippleT > 0.2) {
                    const innerR = radius * 0.55;
                    ctx.strokeStyle = hexToRgba(baseColor, alpha * 0.55);
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, innerR, 0, Math.PI * 2);
                    ctx.stroke();
                }
            }

            if (p.life >= p.maxLife || p.x < -60 || p.x > width + 60 || p.y < -60 || p.y > height + 60) {
                initParticle(p, false);
            }
        }
        ctx.restore();
    }

    function renderTopDownHail(dt, layerIdx, layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        const baseColor = layer.colorStrength > 0.05 ? layer.color : '#eaf6ff';
        const zoomScale = Math.max(0.4, Math.min(4.0, layer.zoom || 1.0));

        ctx.save();
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            const progress = Math.min(1, p.life / p.maxLife);

            if (progress < 0.45) {
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                const fallT = progress / 0.45;
                // Shrinking overhead ice pellet as it falls away from the camera toward the ground
                const drawSize = p.size * (1.5 - fallT * 0.75);
                ctx.globalAlpha = p.alpha;
                if (sprColl.hail && sprColl.hail.length > 0) {
                    const img = sprColl.hail[p.spriteIdx % sprColl.hail.length];
                    ctx.drawImage(img, p.x - drawSize / 2, p.y - drawSize / 2, drawSize, drawSize);
                } else {
                    ctx.fillStyle = baseColor;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, drawSize / 2, 0, Math.PI * 2);
                    ctx.fill();
                }
            } else {
                // Crisp impact bounce ring
                const ringT = (progress - 0.45) / 0.55;
                const radius = Math.max(2, p.size * (0.6 + ringT * 1.6));
                ctx.globalAlpha = 1.0;
                ctx.strokeStyle = hexToRgba(baseColor, p.alpha * (1 - ringT));
                ctx.lineWidth = Math.max(1.2, 1.8 * zoomScale * (1 - ringT * 0.5));
                ctx.beginPath();
                ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
                ctx.stroke();
            }

            if (p.life >= p.maxLife || p.x < -60 || p.x > width + 60 || p.y < -60 || p.y > height + 60) {
                initParticle(p, false);
            }
        }
        ctx.restore();
    }

    function renderTopDownDepthParticles(dt, layerIdx, layer, sprKey, rising) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        const sprites = sprColl[sprKey] || [];
        const hasRot = sprKey === 'leaves';

        ctx.save();
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            p.phase += dt * (rising ? 2.6 : 1.8);
            const t = Math.min(1, p.life / p.maxLife);

            // Leaves settle briefly on the ground during the final 25% of their life
            const settleFactor = sprKey === 'leaves' && t > 0.75 ? 0.15 : 1.0;
            const flow = sampleFlow(p.x, p.y, 0.0024, rising ? 36 : 32);
            p.x += ((p.vx + flow.fx) * dt + Math.sin(p.phase) * dt * 14) * settleFactor;
            p.y += ((p.vy + flow.fy) * dt + Math.cos(p.phase * 0.8) * dt * 12) * settleFactor;
            if (hasRot && settleFactor > 0.5) p.rot += p.vRot * dt;

            // Rising embers grow closer to camera; falling snow/leaves shrink toward ground plane
            const depthScale = rising ? 0.4 + t * 1.25 : Math.max(0.35, 1.45 - t * 0.95);
            const fade = t < 0.12 ? t / 0.12 : t > 0.72 ? Math.max(0, (1 - t) / 0.28) : 1;
            const drawSize = p.size * depthScale;

            ctx.globalAlpha = p.maxAlpha * fade;
            if (sprites.length > 0) {
                const img = sprites[p.spriteIdx % sprites.length];
                if (hasRot) {
                    ctx.save();
                    ctx.translate(p.x, p.y);
                    ctx.rotate(p.rot);
                    ctx.drawImage(img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
                    ctx.restore();
                } else {
                    ctx.drawImage(img, p.x - drawSize / 2, p.y - drawSize / 2, drawSize, drawSize);
                }
            }

            if (p.life >= p.maxLife || p.x < -120 || p.x > width + 120 || p.y < -120 || p.y > height + 120) {
                initParticle(p, false);
            }
        }
        ctx.restore();
    }

    function renderTopDownClouds(dt, layerIdx, _layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        const cloudSpr = sprColl.tdCloud;
        if (!cloudSpr) return;
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';

        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            const flow = sampleFlow(p.x, p.y, 0.0008, 14);
            p.x += (p.vx + flow.fx) * dt;
            p.y += (p.vy + flow.fy) * dt;

            const drawW = p.size * 1.3;
            const drawH = p.size * 0.84;
            const fadeIn = Math.min(1, p.life / 0.8);

            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.globalAlpha = p.maxAlpha * fadeIn;
            ctx.drawImage(cloudSpr, -drawW / 2, -drawH / 2, drawW, drawH);
            ctx.restore();

            const margin = p.size * 0.9;
            if (p.x < -margin || p.x > width + margin || p.y < -margin || p.y > height + margin) {
                initParticle(p, false);
            }
        }
        ctx.restore();
    }

    function renderTopDownCanopy(dt, layerIdx, _layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        const shadowSpr = sprColl.tdCanopyShadow;
        const sunSpr = sprColl.tdCanopySun;
        if (!shadowSpr || !sunSpr) return;

        ctx.save();
        // Pass 1: Advance physics and draw all dappled foliage shadow rings under 'multiply'
        ctx.globalCompositeOperation = 'multiply';
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            p.phase += dt * 0.9;
            const flow = sampleFlow(p.x, p.y, 0.002, 16);
            p.x += (p.vx + flow.fx) * dt + Math.sin(p.phase) * dt * 8;
            p.y += (p.vy + flow.fy) * dt + Math.cos(p.phase * 0.7) * dt * 6;

            const t = Math.min(1, p.life / p.maxLife);
            const pulse = t < 0.25 ? t / 0.25 : t > 0.7 ? Math.max(0, (1 - t) / 0.3) : 1;
            const alpha = p.maxAlpha * pulse;
            const shadowDiam = p.size * 1.15;

            ctx.globalAlpha = alpha;
            ctx.drawImage(shadowSpr, p.x - shadowDiam / 2, p.y - shadowDiam / 2, shadowDiam, shadowDiam);
        }

        // Pass 2: Draw all warm sunbeam center patches under 'screen'
        ctx.globalCompositeOperation = 'screen';
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            const t = Math.min(1, p.life / p.maxLife);
            const pulse = t < 0.25 ? t / 0.25 : t > 0.7 ? Math.max(0, (1 - t) / 0.3) : 1;
            const sunDiam = p.size * 0.65;

            ctx.globalAlpha = p.maxAlpha * pulse;
            ctx.drawImage(sunSpr, p.x - sunDiam / 2, p.y - sunDiam / 2, sunDiam, sunDiam);

            if (p.life >= p.maxLife) {
                initParticle(p, false);
            }
        }
        ctx.restore();
    }

    function renderTopDownCaustics(dt, layerIdx, layer) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        const baseColor = layer.colorStrength > 0.05 ? layer.color : '#8ae6ff';
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.life += dt;
            p.phase += dt * 1.6;
            p.rot += p.vRot * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;

            const t = Math.min(1, p.life / p.maxLife);
            const fade = t < 0.2 ? t / 0.2 : t > 0.75 ? Math.max(0, (1 - t) / 0.25) : 1;
            const r = p.size * 0.5 * (0.85 + 0.18 * Math.sin(p.phase));
            const alpha = p.maxAlpha * fade;

            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.strokeStyle = hexToRgba(baseColor, alpha);
            ctx.lineWidth = Math.max(1.4, p.size * 0.035);
            // Draw interconnected overlapping caustic cell lobes
            for (let lobe = 0; lobe < 3; lobe++) {
                const ang = (lobe * Math.PI * 2) / 3 + Math.sin(p.phase * 0.7 + lobe) * 0.25;
                const ox = Math.cos(ang) * r * 0.32;
                const oy = Math.sin(ang) * r * 0.32;
                ctx.beginPath();
                ctx.ellipse(ox, oy, r * 0.62, r * 0.42, ang, 0, Math.PI * 2);
                ctx.stroke();
            }
            ctx.restore();

            if (p.life >= p.maxLife || p.x < -120 || p.x > width + 120 || p.y < -120 || p.y > height + 120) {
                initParticle(p, false);
            }
        }
        ctx.restore();
    }

    function renderTopDownSwarm(dt, layerIdx, _layer) {
        const sprColl = spritesByLayer[layerIdx] || spritesByLayer[0];
        if (!sprColl.swarm || sprColl.swarm.length === 0) return;
        ctx.save();
        for (let i = 0; i < activeParticleCount; i++) {
            const p = particles[i];
            if (!p.active || p.layerIdx !== layerIdx) continue;

            p.phase += dt * 7.5;
            const flow = sampleFlow(p.x, p.y, 0.0032, 70);
            const bankAngle = p.rot + Math.sin(p.phase * 0.35) * 0.45;
            const perpX = -Math.sin(bankAngle);
            const perpY = Math.cos(bankAngle);
            const jitter = Math.sin(p.phase) * 42 * dt;
            p.x += (p.vx + flow.fx) * dt + perpX * jitter;
            p.y += (p.vy + flow.fy) * dt + perpY * jitter;

            const img = sprColl.swarm[p.spriteIdx % sprColl.swarm.length];
            const flapScale = 0.85 + 0.25 * Math.sin(p.phase * 2.2);
            const drawSz = p.size * 2.2;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(bankAngle + Math.PI / 2);
            ctx.scale(flapScale, 1);
            ctx.globalAlpha = p.maxAlpha;
            ctx.drawImage(img, -drawSz / 2, -drawSz / 2, drawSz, drawSz);
            ctx.restore();

            if (p.x < -80 || p.x > width + 80 || p.y < -80 || p.y > height + 80) {
                initParticle(p, false);
            }
        }
        ctx.restore();
    }

    // =========================================================================
    // Public Weather Engine Controller
    // =========================================================================
    function setWeather(config) {
        lightningState.active = false;
        lightningState.alpha = 0;

        let normalizedEffects = [];
        let globalSat = 100;

        if (config) {
            if (Array.isArray(config.effects)) {
                normalizedEffects = config.effects;
            } else if (config.preset && config.preset !== 'none') {
                normalizedEffects = [
                    {
                        id: 'layer_0',
                        preset: config.preset,
                        intensity: config.intensity,
                        speed: config.speed,
                        direction: config.direction,
                        zoom: config.zoom,
                        color: config.color,
                        colorStrength: config.colorStrength,
                        tint: config.tint,
                        tintOpacity: config.tintOpacity,
                        ambientWash: config.ambientWash !== false
                    }
                ];
            }
            if (config.saturation !== undefined) {
                const s = parseFloat(config.saturation);
                if (!isNaN(s)) globalSat = Math.max(0, Math.min(200, s));
            }
        }

        // Sanitize layers, filtering out 'none' and capping at 3 active layers
        const sanitized = [];
        for (let i = 0; i < normalizedEffects.length && sanitized.length < 3; i++) {
            const eff = normalizedEffects[i];
            if (!eff || !eff.preset || eff.preset === 'none') continue;
            const rawIntensity = parseFloat(eff.intensity);
            const rawSpeed = parseFloat(eff.speed);
            const rawDir = parseFloat(eff.direction);
            const rawZoom = parseFloat(eff.zoom);
            const rawColorStr = parseFloat(eff.colorStrength);
            const rawTintOp = parseFloat(eff.tintOpacity);

            sanitized.push({
                id: eff.id || `layer_${sanitized.length}`,
                preset: eff.preset,
                intensity: !isNaN(rawIntensity) ? Math.max(0.05, Math.min(1.0, rawIntensity)) : 0.7,
                speed: !isNaN(rawSpeed) ? Math.max(0.1, Math.min(3.0, rawSpeed)) : 1.0,
                direction: !isNaN(rawDir) ? rawDir : 65,
                zoom: !isNaN(rawZoom) ? Math.max(0.5, Math.min(3.0, rawZoom)) : 1.0,
                color: typeof eff.color === 'string' && eff.color.trim() ? eff.color : eff.tint || '#ffffff',
                colorStrength: !isNaN(rawColorStr) ? Math.max(0.0, Math.min(1.0, rawColorStr)) : rawTintOp || 0.0,
                tint: typeof eff.tint === 'string' && eff.tint.trim() ? eff.tint : '#000000',
                tintOpacity: !isNaN(rawTintOp) ? Math.max(0.0, Math.min(0.85, rawTintOp)) : 0.0,
                ambientWash: eff.ambientWash !== false
            });
        }

        activeConfig = {
            effects: sanitized,
            saturation: globalSat
        };

        // Apply saturation via CSS filter on canvas element (hardware-composited, avoids per-draw ctx.filter)
        const sat = Math.max(0, Math.min(200, Math.round(globalSat)));
        canvas.style.filter = sat !== 100 ? `saturate(${sat}%)` : '';

        // Re-generate tinted procedural sprites for each active layer
        for (let k = 0; k < 3; k++) {
            if (k < sanitized.length) {
                initLayerSprites(k, sanitized[k].color, sanitized[k].colorStrength);
            }
        }

        reseedPool();

        if (currentQuality !== 'off' && activeConfig.effects.length > 0) {
            if (!animFrameId) {
                lastTime = 0;
                lastRenderTime = 0;
                animFrameId = requestAnimationFrame(step);
            }
        } else {
            if (animFrameId) {
                cancelAnimationFrame(animFrameId);
                animFrameId = null;
            }
            ctx.setTransform(bufferScale, 0, 0, bufferScale, 0, 0);
            ctx.clearRect(0, 0, width, height);
        }
    }

    function setQuality(quality) {
        if (quality !== 'high' && quality !== 'low' && quality !== 'off') quality = 'high';
        currentQuality = quality;
        localStorage.setItem('vtt_weather_quality', quality);
        setWeather(activeConfig);
    }

    function getQuality() {
        return currentQuality;
    }

    function pause() {
        if (isPaused) return;
        isPaused = true;
        if (animFrameId) {
            cancelAnimationFrame(animFrameId);
            animFrameId = null;
        }
    }

    function resume() {
        if (!isPaused) return;
        isPaused = false;
        if (currentQuality !== 'off' && activeConfig.effects.length > 0 && width > 0 && height > 0) {
            if (!animFrameId) {
                lastTime = 0;
                animFrameId = requestAnimationFrame(step);
            }
        }
    }

    // Handle container resize
    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
            resize();
        });
        if (canvas.parentElement) {
            resizeObserver.observe(canvas.parentElement);
        }
    }
    const onWindowResize = () => resize();
    window.addEventListener('resize', onWindowResize);
    resize();

    // Initial check
    if (currentQuality !== 'off' && activeConfig.effects.length > 0) {
        reseedPool();
        animFrameId = requestAnimationFrame(step);
    }

    return {
        setWeather,
        setQuality,
        getQuality,
        resize,
        syncViewport,
        setCellWidth,
        pause,
        resume,
        isPaused: () => isPaused,
        destroy: () => {
            if (animFrameId) cancelAnimationFrame(animFrameId);
            if (resizeObserver) resizeObserver.disconnect();
            window.removeEventListener('resize', onWindowResize);
        }
    };
}
