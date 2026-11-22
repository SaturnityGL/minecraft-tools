import test from 'node:test';
import assert from 'node:assert/strict';
import { fitPlan, estimateGifBytes } from '../../assets/bannerstudio/js/core/fit.js';

test('fitPlan steps colours then lower fps', () => {
  assert.deepEqual(fitPlan({ fps: 25, colors: 256 }), [
    { fps: 25, colors: 256 }, { fps: 25, colors: 128 }, { fps: 25, colors: 64 },
    { fps: 20, colors: 64 }, { fps: 10, colors: 64 },
  ]);
});

test('fitPlan at the floor is a single attempt', () => {
  assert.deepEqual(fitPlan({ fps: 10, colors: 64 }), [{ fps: 10, colors: 64 }]);
});

test('fitPlan from 50 fps lists every lower rate', () => {
  const plan = fitPlan({ fps: 50, colors: 256 });
  assert.deepEqual(plan.map(p => p.fps), [50, 50, 50, 30, 25, 20, 10]);
});

test('estimateGifBytes follows the formula', () => {
  assert.equal(estimateGifBytes(468, 60, 10, 256), 468 * 60 * 10 * 8 / 8 * 0.55);
  assert.equal(estimateGifBytes(100, 100, 1, 2), 100 * 100 * 1 * 1 / 8 * 0.55);
});
