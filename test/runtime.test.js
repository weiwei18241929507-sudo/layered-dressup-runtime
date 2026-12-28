import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  smoothstep, rotatePoint, createWardrobe,
  armVertex, legVertex, gaitPose, idleWavePose, drawMesh,
} from '../src/runtime.js';

const items = {
  tee: { slot: 'top' }, shirt: { slot: 'top' },
  skirt: { slot: 'bottom' }, shorts: { slot: 'bottom' },
  gown: { slot: 'dress' }, cardigan: { slot: 'outer' },
};
const order = ['base', 'skirt', 'shorts', 'gown', 'tee', 'shirt', 'cardigan'];
const make = () => createWardrobe({
  items, order, exclusive: [['dress', 'top', 'bottom']],
  initial: { top: 'tee', bottom: 'skirt' },
});

test('smoothstep clamps and eases', () => {
  assert.equal(smoothstep(-1), 0);
  assert.equal(smoothstep(2), 1);
  assert.equal(smoothstep(0.5), 0.5);
});

test('rotatePoint rotates about a pivot', () => {
  const [x, y] = rotatePoint(10, 0, 0, 0, Math.PI / 2);
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(y - 10) < 1e-9);
  assert.deepEqual(rotatePoint(3, 4, 3, 4, 1.23), [3, 4]);
});

test('wardrobe: dress excludes top+bottom and vice versa', () => {
  const w = make();
  w.equip('gown');
  assert.deepEqual(w.fit, { top: null, bottom: null, dress: 'gown', outer: null });
  w.equip('tee');
  assert.equal(w.fit.dress, null);
  assert.equal(w.fit.top, 'tee');
});

test('wardrobe: toggling equipped item unequips; outer is independent', () => {
  const w = make();
  w.equip('cardigan');
  w.equip('gown');
  assert.equal(w.fit.outer, 'cardigan');
  w.equip('gown');
  assert.equal(w.fit.dress, null);
  assert.throws(() => w.equip('nope'), /unknown item/);
});

test('wardrobe: activeIds are in draw order with base first', () => {
  const w = make();
  w.equip('cardigan');
  assert.deepEqual(w.activeIds(), ['base', 'skirt', 'tee', 'cardigan']);
});

test('armVertex: identity at rest, hand rises when waving', () => {
  const bone = { shoulder: [618, 330], elbow: [642, 545] };
  const rest = armVertex(656, 725, bone, { upperRot: 0, foreRot: 0, torsoY: 0 });
  assert.ok(Math.abs(rest[0] - 656) < 1e-6 && Math.abs(rest[1] - 725) < 1e-6);
  const pose = idleWavePose(0, 1.5);
  const hand = armVertex(656, 725, bone, pose);
  assert.ok(hand[1] < 725 - 100, `hand should rise, got y=${hand[1]}`);
});

test('gaitPose: stance sole locked to ground, swing sole lifts', () => {
  const legs = [
    { name: 'back', sole: [470, 1528], off: 0.5, dir: -1 },
    { name: 'front', sole: [554, 1528], off: 0, dir: 1 },
  ];
  let sawStance = false, sawLift = false;
  for (let e = 0.4; e < 3.6; e += 0.05) {
    const g = gaitPose(e, legs);
    for (const L of g.legs) {
      if (L.stance && g.amp > 0.99) {
        sawStance = true;
        assert.ok(Math.abs(L.targetY - L.groundY) < 1e-6,
          `stance sole y ${L.targetY} != ground ${L.groundY}`);
        assert.equal(L.lift, 0);
      }
      if (!L.stance && L.lift > 20) sawLift = true;
    }
  }
  assert.ok(sawStance && sawLift);
  // Envelope returns to standing pose at the ends.
  assert.equal(gaitPose(0, legs).amp, 0);
  assert.equal(gaitPose(4, legs).amp, 0);
});

test('legVertex: identity at rest; knee bend shortens shin', () => {
  const leg = {
    hip: [570, 795], knee: [560, 1067], ankle: [554, 1318],
    scale: 1, swing: 0, bend: 0, corr: [0, 0],
  };
  const rest = legVertex(554, 1528, leg);
  assert.ok(Math.abs(rest[0] - 554) < 1e-6 && Math.abs(rest[1] - 1528) < 1e-6);
  const bent = legVertex(554, 1528, { ...leg, bend: 1 });
  assert.ok(bent[1] < 1528 - 30, `bent sole should rise, got ${bent[1]}`);
});

test('idleWavePose: wave envelope rises then falls', () => {
  assert.equal(idleWavePose(0, null).wave, 0);
  assert.ok(idleWavePose(0, 1.5).wave > 0.99);
  assert.ok(idleWavePose(0, 3.9).wave < 0.1);
});

test('drawMesh: identity deformation reproduces source transform', () => {
  const calls = [];
  const ctx = {
    save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {},
    closePath() {}, clip() {}, drawImage() {},
    transform(a, b, c, d, e, f) { calls.push([a, b, c, d, e, f]); },
  };
  drawMesh(ctx, {}, 0, 100, 0, 100, 2, 2, (x, y) => [x, y]);
  assert.equal(calls.length, 8);
  for (const [a, b, c, d, e, f] of calls) {
    assert.ok(Math.abs(a - 1) < 1e-9 && Math.abs(d - 1) < 1e-9);
    assert.ok(Math.abs(b) < 1e-9 && Math.abs(c) < 1e-9);
    assert.ok(Math.abs(e) < 1e-9 && Math.abs(f) < 1e-9);
  }
  // Pure translation shifts e/f only.
  calls.length = 0;
  drawMesh(ctx, {}, 0, 100, 0, 100, 1, 1, (x, y) => [x + 10, y + 20]);
  for (const [a, b, c, d, e, f] of calls) {
    assert.ok(Math.abs(a - 1) < 1e-9 && Math.abs(e - 10) < 1e-9 && Math.abs(f - 20) < 1e-9);
  }
});
