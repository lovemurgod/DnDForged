// Lightweight 2D Simplex Noise (MIT License)
// Self-contained ES module for organic VTT weather flow fields.

const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

const GRAD3 = [
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
];

/**
 * Create a 2D Simplex Noise sampler returning values in [-1, 1].
 * @param {() => number} [randomFn=Math.random] Optional PRNG for deterministic noise.
 * @returns {(x: number, y: number) => number}
 */
export function createNoise2D(randomFn = Math.random) {
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
        const j = Math.floor(randomFn() * (i + 1));
        const tmp = p[i];
        p[i] = p[j];
        p[j] = tmp;
    }

    const perm = new Uint8Array(512);
    const permMod8 = new Uint8Array(512);
    for (let i = 0; i < 512; i++) {
        perm[i] = p[i & 255];
        permMod8[i] = perm[i] % 8;
    }

    return function noise2D(xin, yin) {
        let n0 = 0;
        let n1 = 0;
        let n2 = 0;

        const s = (xin + yin) * F2;
        const i = Math.floor(xin + s);
        const j = Math.floor(yin + s);
        const t = (i + j) * G2;
        const X0 = i - t;
        const Y0 = j - t;
        const x0 = xin - X0;
        const y0 = yin - Y0;

        const i1 = x0 > y0 ? 1 : 0;
        const j1 = x0 > y0 ? 0 : 1;

        const x1 = x0 - i1 + G2;
        const y1 = y0 - j1 + G2;
        const x2 = x0 - 1 + 2 * G2;
        const y2 = y0 - 1 + 2 * G2;

        const ii = i & 255;
        const jj = j & 255;

        let t0 = 0.5 - x0 * x0 - y0 * y0;
        if (t0 >= 0) {
            const g0 = GRAD3[permMod8[ii + perm[jj]]];
            t0 *= t0;
            n0 = t0 * t0 * (g0[0] * x0 + g0[1] * y0);
        }

        let t1 = 0.5 - x1 * x1 - y1 * y1;
        if (t1 >= 0) {
            const g1 = GRAD3[permMod8[ii + i1 + perm[jj + j1]]];
            t1 *= t1;
            n1 = t1 * t1 * (g1[0] * x1 + g1[1] * y1);
        }

        let t2 = 0.5 - x2 * x2 - y2 * y2;
        if (t2 >= 0) {
            const g2 = GRAD3[permMod8[ii + 1 + perm[jj + 1]]];
            t2 *= t2;
            n2 = t2 * t2 * (g2[0] * x2 + g2[1] * y2);
        }

        // Scale to [-1, 1]
        return Math.max(-1, Math.min(1, 70 * (n0 + n1 + n2)));
    };
}
