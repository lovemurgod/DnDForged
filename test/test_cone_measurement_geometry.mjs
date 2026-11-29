import assert from 'node:assert';
import { isPointInsideShape, isTokenIntersectingShape } from '../vtt/js/canvas/vtt-canvas-shapes.js';

console.log('--- Running Cone Measurement & Geometry Test Suite ---');

const grid5ft = {
    size: 50,
    scale: 1.0,
    feetPerSquare: 5,
    distancePerSquare: 5,
    distanceUnit: 'ft',
    type: 'square',
    diagonalRule: '5ft'
};

const grid5105 = {
    size: 50,
    scale: 1.0,
    feetPerSquare: 5,
    distancePerSquare: 5,
    distanceUnit: 'ft',
    type: 'square',
    diagonalRule: '5-10-5'
};

const cone5e = {
    id: 'cone_test_1',
    shape: 'cone',
    startPoint: { x: 0, y: 0 },
    endPoint: { x: 100, y: 0 }, // 100px East
    coneAngle: 53.13 // 5e rule: width = length
};

const cone90 = {
    id: 'cone_test_2',
    shape: 'cone',
    startPoint: { x: 0, y: 0 },
    endPoint: { x: 100, y: 0 },
    coneAngle: 90
};

// 1. Point Inside Cone in 5-5-5 Mode (Triangle)
console.log('Test: 5-5-5 Triangle cone point inclusion');
// (100, 0) is right in the center of the flat base -> INSIDE
assert.strictEqual(
    isPointInsideShape({ x: 100, y: 0 }, cone5e, { grid: grid5ft }),
    true,
    'Center of flat base should be inside'
);

// (50, 20) is inside the triangle (slope is 0.5, at x=50, max y is 25) -> INSIDE
assert.strictEqual(
    isPointInsideShape({ x: 50, y: 20 }, cone5e, { grid: grid5ft }),
    true,
    'Point within triangle should be inside'
);

// (50, 30) is outside the triangle (at x=50, max y is 25) -> OUTSIDE
assert.strictEqual(
    isPointInsideShape({ x: 50, y: 30 }, cone5e, { grid: grid5ft }),
    false,
    'Point outside triangle slope should be outside'
);

// (102, 0) is past the flat base at x=100 -> OUTSIDE
assert.strictEqual(
    isPointInsideShape({ x: 102, y: 0 }, cone5e, { grid: grid5ft }),
    false,
    'Point past flat base should be outside'
);

// Point near the outer corner of the flat base: (100, 48)
// For 5e rule: base extends to (100, 50).
// In 5-5-5 triangle: (100, 48) is INSIDE.
assert.strictEqual(
    isPointInsideShape({ x: 100, y: 48 }, cone5e, { grid: grid5ft }),
    true,
    'Point near flat base corner should be inside in 5-5-5'
);

// In 5-10-5 curved arc: (100, 48) has hypot = sqrt(100^2 + 48^2) = 110.9 > 100 -> OUTSIDE!
assert.strictEqual(
    isPointInsideShape({ x: 100, y: 48 }, cone5e, { grid: grid5105 }),
    false,
    'Point beyond circular arc radius should be outside in 5-10-5'
);

// 2. 90-degree Cone Verification
console.log('Test: 90-degree cone');
// For 90 degree cone, half angle is 45 deg, so tan(45) = 1.0. At x=100, max y is 100.
// (100, 80) is inside 90 deg cone in 5-5-5 mode
assert.strictEqual(
    isPointInsideShape({ x: 100, y: 80 }, cone90, { grid: grid5ft }),
    true,
    'Point at (100, 80) should be inside 90° cone'
);

// (100, 110) is outside 90 deg cone in 5-5-5 mode
assert.strictEqual(
    isPointInsideShape({ x: 100, y: 110 }, cone90, { grid: grid5ft }),
    false,
    'Point at (100, 110) should be outside 90° cone'
);

// 3. Token Collision Detection
console.log('Test: Token collision with cone');
const tokenCenter = { x: 95, y: 0, size: 1 };
assert.strictEqual(
    isTokenIntersectingShape(tokenCenter, cone5e, { grid: grid5ft }),
    true,
    'Token at (95, 0) should intersect cone'
);

const tokenFar = { x: 150, y: 0, size: 1 };
assert.strictEqual(
    isTokenIntersectingShape(tokenFar, cone5e, { grid: grid5ft }),
    false,
    'Token at (150, 0) should not intersect cone'
);

console.log('All cone measurement & geometry tests passed successfully!');
