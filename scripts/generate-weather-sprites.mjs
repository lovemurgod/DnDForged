// Zero-dependency generator for local CC0 white/grayscale weather PNG sprites.
// Outputs into vtt/img/weather/ so weather sprites are packaged offline with the app.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.join(__dirname, '..', 'vtt', 'img', 'weather');

// Precompute CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
        c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcInput = Buffer.concat([typeBuf, data]);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(crcInput), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
    const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // color type RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        const rowStart = y * (stride + 1);
        raw[rowStart] = 0; // filter type 0
        rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
    }

    const idat = zlib.deflateSync(raw, { level: 9 });
    return Buffer.concat([sig, makeChunk('IHDR', ihdr), makeChunk('IDAT', idat), makeChunk('IEND', Buffer.alloc(0))]);
}

function createCanvasBuffer(size, painter) {
    const rgba = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const [r, g, b, a] = painter(x, y, size);
            const idx = (y * size + x) * 4;
            rgba[idx] = Math.max(0, Math.min(255, Math.round(r)));
            rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
            rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
            rgba[idx + 3] = Math.max(0, Math.min(255, Math.round(a)));
        }
    }
    return encodePng(size, size, rgba);
}

function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
}

function paintMist(lobes) {
    return (x, y, size) => {
        const u = x / size;
        const v = y / size;
        let alpha = 0;
        for (const lobe of lobes) {
            const dx = u - lobe.x;
            const dy = v - lobe.y;
            const d = Math.hypot(dx, dy) / lobe.r;
            if (d < 1) {
                const falloff = Math.pow(1 - d * d, 2.2) * lobe.a;
                alpha = 1 - (1 - alpha) * (1 - falloff);
            }
        }
        return [245, 248, 255, alpha * 230];
    };
}

function paintCloud() {
    return (x, y, size) => {
        const u = (x / size - 0.5) * 2;
        const v = (y / size - 0.5) * 2;
        const d = Math.hypot(u, v);
        if (d >= 1) return [255, 255, 255, 0];
        const a = Math.pow(1 - d * d, 2.0) * 255;
        return [255, 255, 255, a];
    };
}

function paintSnowPuff() {
    return (x, y, size) => {
        const u = (x / size - 0.5) * 2;
        const v = (y / size - 0.5) * 2;
        const d = Math.hypot(u, v);
        if (d >= 1) return [255, 255, 255, 0];
        const a = Math.pow(1 - d, 1.5) * 255;
        return [255, 255, 255, a];
    };
}

function paintSnowCrystal() {
    return (x, y, size) => {
        const u = (x / size - 0.5) * 2;
        const v = (y / size - 0.5) * 2;
        const r = Math.hypot(u, v);
        if (r >= 0.95) return [255, 255, 255, 0];
        const ang = Math.atan2(v, u);
        const spoke = Math.pow(Math.abs(Math.cos(ang * 3)), 10);
        const core = Math.max(0, 1 - r / 0.35);
        const arm = spoke * (1 - smoothstep(0.65, 0.92, r));
        const a = Math.min(1, core * 0.85 + arm * 0.9) * 255;
        return [255, 255, 255, a];
    };
}

function paintLeaf(lobed) {
    return (x, y, size) => {
        const u = (x / size - 0.5) * 2;
        const v = (y / size - 0.5) * 2;
        // Stem at bottom (v > 0.72)
        if (v > 0.68 && Math.abs(u) < 0.06 && v < 0.92) {
            return [210, 210, 210, 230];
        }
        const halfWidth = lobed
            ? 0.58 * (1 - v * v) * (0.7 + 0.3 * Math.cos(v * 7.5))
            : 0.48 * Math.pow(Math.max(0, 1 - v * v), 0.75);
        if (v < -0.85 || v > 0.72 || Math.abs(u) > halfWidth) {
            return [255, 255, 255, 0];
        }
        const edgeDist = halfWidth - Math.abs(u);
        const aa = smoothstep(0, 0.08, edgeDist);
        const vein = Math.abs(u) < 0.04 ? 0.75 : 1.0;
        const shade = Math.round(255 * vein);
        return [shade, shade, shade, aa * 245];
    };
}

function paintBat() {
    return (x, y, size) => {
        const u = (x / size - 0.5) * 2;
        const v = (y / size - 0.5) * 2;
        const ax = Math.abs(u);
        // Body
        const inBody = ax < 0.14 && v > -0.35 && v < 0.45;
        // Wings: arched upper edge, scalloped lower edge
        const wingTop = -0.3 + 0.45 * Math.pow(ax, 1.4);
        const wingBot = 0.25 - 0.18 * Math.abs(Math.sin(ax * Math.PI * 3));
        const inWing = ax >= 0.1 && ax < 0.92 && v > wingTop && v < wingBot;
        if (!inBody && !inWing) return [255, 255, 255, 0];
        return [240, 240, 245, 245];
    };
}

function paintInsect() {
    return (x, y, size) => {
        const u = (x / size - 0.5) * 2;
        const v = (y / size - 0.5) * 2;
        const inBody = Math.hypot(u * 2.2, v * 0.9) < 0.45;
        const inWingL = Math.hypot((u + 0.35) * 1.1, (v + 0.08) * 1.8) < 0.42;
        const inWingR = Math.hypot((u - 0.35) * 1.1, (v + 0.08) * 1.8) < 0.42;
        if (!inBody && !inWingL && !inWingR) return [255, 255, 255, 0];
        const a = inBody ? 245 : 185;
        return [240, 240, 245, a];
    };
}

fs.mkdirSync(outDir, { recursive: true });

const sprites = [
    {
        name: 'mist_01.png',
        size: 256,
        fn: paintMist([
            { x: 0.5, y: 0.5, r: 0.45, a: 0.85 },
            { x: 0.36, y: 0.44, r: 0.3, a: 0.6 },
            { x: 0.65, y: 0.54, r: 0.31, a: 0.6 },
            { x: 0.48, y: 0.64, r: 0.28, a: 0.5 }
        ])
    },
    {
        name: 'mist_02.png',
        size: 256,
        fn: paintMist([
            { x: 0.48, y: 0.48, r: 0.42, a: 0.8 },
            { x: 0.64, y: 0.4, r: 0.28, a: 0.55 },
            { x: 0.34, y: 0.58, r: 0.32, a: 0.6 },
            { x: 0.56, y: 0.65, r: 0.26, a: 0.45 }
        ])
    },
    { name: 'cloud_01.png', size: 256, fn: paintCloud() },
    { name: 'snow_01.png', size: 64, fn: paintSnowPuff() },
    { name: 'snow_02.png', size: 64, fn: paintSnowCrystal() },
    { name: 'leaf_01.png', size: 64, fn: paintLeaf(true) },
    { name: 'leaf_02.png', size: 64, fn: paintLeaf(false) },
    { name: 'swarm_01.png', size: 64, fn: paintBat() },
    { name: 'swarm_02.png', size: 64, fn: paintInsect() }
];

for (const s of sprites) {
    const buf = createCanvasBuffer(s.size, s.fn);
    fs.writeFileSync(path.join(outDir, s.name), buf);
    console.log(`Generated ${s.name} (${buf.length} bytes)`);
}
