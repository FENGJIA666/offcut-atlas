'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { plan, DEFAULT_INPUT } = require('../app/planner.js');

function job(lengths, settings = {}) {
  return {
    stockLength: 100,
    remnants: [],
    kerf: 0,
    minReusable: 10,
    orders: lengths.map(length => ({ length, quantity: 1 })),
    ...settings,
  };
}

// Reconstruct physical balances from the cut instructions, separately from the solver.
function checkPlan(input, result) {
  const copies = input.orders.map(() => 0);
  const shelf = [];
  const newIndices = [];
  let filled = 0;
  let lost = 0;
  let short = 0;
  let kept = 0;

  for (const bar of result.bars) {
    if (bar.type === 'offcut') {
      shelf.push(bar.index);
      assert.equal(bar.length, input.remnants[bar.index - 1]);
    } else {
      assert.equal(bar.type, 'new');
      assert.equal(bar.length, input.stockLength);
      assert.ok(bar.cuts.length > 0);
      newIndices.push(bar.index);
    }

    let available = bar.length;
    for (const cut of bar.cuts) {
      const requested = input.orders[cut.line - 1];
      assert.ok(requested, 'unknown order line');
      assert.equal(cut.length, requested.length);
      copies[cut.line - 1]++;
      const allowance = available === requested.length ? 0 : input.kerf;
      assert.equal(cut.kerf, allowance);
      available -= requested.length + allowance;
      assert.ok(available >= 0, 'cut exceeds remaining strip');
      filled += requested.length;
      lost += allowance;
    }
    assert.equal(bar.remaining, available);
    const kind = !bar.cuts.length ? 'untouched' : available === 0 ? 'none' : available < input.minReusable ? 'scrap' : 'reusable';
    assert.equal(bar.tailType, kind);
    if (kind === 'scrap') short += available;
    if (kind === 'reusable' || kind === 'untouched') kept += available;
  }

  assert.deepEqual(copies, input.orders.map(line => line.quantity));
  shelf.sort((a, b) => a - b);
  newIndices.sort((a, b) => a - b);
  assert.deepEqual(shelf, input.remnants.map((_, i) => i + 1));
  assert.deepEqual(newIndices, Array.from({ length: result.newStockCount }, (_, i) => i + 1));
  const purchased = newIndices.length * input.stockLength;
  const openingShelf = input.remnants.reduce((total, length) => total + length, 0);
  assert.equal(result.inputLength, openingShelf + purchased);
  assert.equal(result.inputLength, filled + lost + short + kept);
  assert.deepEqual(
    [result.demandLength, result.kerfLoss, result.scrapLength, result.reusableLength, result.wasteLength],
    [filled, lost, short, kept, lost + short],
  );
}

function checked(input) {
  const original = JSON.stringify(input);
  const result = plan(input);
  assert.equal(JSON.stringify(input), original);
  for (const option of [result.baseline, result.candidate, result.optimized]) {
    if (!option.failed) checkPlan(input, option);
  }
  assert.ok(!result.optimized.failed);
  if (result.baseline.failed) {
    assert.equal(result.savedStock, null);
    assert.deepEqual(result.optimized, result.candidate);
  } else {
    const baseline = result.baseline;
    const chosen = result.optimized;
    assert.ok(chosen.newStockCount <= baseline.newStockCount);
    if (chosen.newStockCount === baseline.newStockCount) assert.ok(chosen.wasteLength <= baseline.wasteLength);
    assert.equal(result.savedStock, baseline.newStockCount - chosen.newStockCount);
  }
  if (result.usedFallback) assert.deepEqual(result.optimized, result.baseline);
  return result;
}

test('starter order fills five cuts and balances each millimetre under both methods', () => {
  assert.deepEqual(DEFAULT_INPUT, job([], {
    stockLength: 1000, remnants: [452], kerf: 2, minReusable: 80,
    orders: [{ length: 600, quantity: 2 }, { length: 395, quantity: 2 }, { length: 450, quantity: 1 }],
  }));
  const { baseline, optimized, savedStock } = checked(DEFAULT_INPUT);
  const measures = p => [p.newStockCount, p.inputLength, p.demandLength, p.kerfLoss, p.scrapLength, p.reusableLength];
  assert.deepEqual(measures(baseline), [3, 3452, 2440, 10, 56, 946]);
  assert.deepEqual(measures(optimized), [2, 2452, 2440, 10, 2, 0]);
  assert.equal(savedStock, 1);
});

test('two exact pairs prove the two-strip optimum', () => {
  const { baseline, optimized, savedStock } = checked(job([60, 60, 40, 40]));
  assert.equal(baseline.newStockCount, 3);
  assert.equal(optimized.newStockCount, 2);
  assert.equal(savedStock, 1);
});

test('next-fit respects the order of available shelf strips; both options receive both strips', () => {
  const firstLarge = checked(job([50, 75], { remnants: [80, 55] }));
  assert.deepEqual([firstLarge.baseline.newStockCount, firstLarge.optimized.newStockCount], [1, 0]);
  assert.deepEqual(firstLarge.baseline.bars.find(b => b.type === 'offcut' && b.index === 1).cuts.map(c => c.line), [1]);
  const firstSmall = checked(job([50, 75], { remnants: [55, 80] }));
  assert.deepEqual([firstSmall.baseline.newStockCount, firstSmall.optimized.newStockCount], [0, 0]);
});

test('descending best-fit can lose on the very first objective', () => {
  const result = checked(job([60, 20, 20, 50, 30, 20]));
  assert.deepEqual([result.baseline.newStockCount, result.candidate.newStockCount, result.savedStock], [2, 3, 0]);
  assert.equal(result.usedFallback, true);
});

test('a waste tie-break protects the input-order plan', () => {
  const result = checked(job([2, 2, 2, 3], { stockLength: 8, remnants: [10, 12], kerf: 2, minReusable: 4 }));
  assert.deepEqual([result.baseline.newStockCount, result.candidate.newStockCount], [0, 0]);
  assert.deepEqual([result.baseline.wasteLength, result.candidate.wasteLength], [6, 9]);
  assert.equal(result.usedFallback, true);
});

test('using fewer new strips can increase modeled discard', () => {
  const result = checked(job([2, 2, 5, 7], { stockLength: 8, remnants: [10, 12], kerf: 1, minReusable: 4 }));
  assert.deepEqual([result.baseline.newStockCount, result.optimized.newStockCount], [1, 0]);
  assert.deepEqual([result.baseline.wasteLength, result.optimized.wasteLength], [4, 6]);
});

test('zero-opening, duplicate-length and untouched inventory stay traceable', () => {
  const { baseline } = checked(job([70, 30, 30], { remnants: [70, 30, 30, 15, 9], minReusable: 15 }));
  assert.deepEqual([baseline.newStockCount, baseline.scrapLength, baseline.reusableLength], [0, 0, 24]);
  const full = checked(job([100, 100], { kerf: 17 }));
  assert.deepEqual([full.optimized.newStockCount, full.optimized.kerfLoss, full.savedStock], [2, 0, 0]);
});

test('an untouched shelf scrap is carried forward even below the requested keep threshold', () => {
  const { baseline, optimized } = checked(job([100], { remnants: [3], minReusable: 20 }));
  for (const p of [baseline, optimized]) {
    assert.deepEqual([p.demandLength, p.inputLength, p.wasteLength, p.reusableLength], [100, 103, 0, 3]);
    assert.equal(p.bars[0].tailType, 'untouched');
  }
});

test('higher purchase count than a feasible packing bounds any optimality claim', () => {
  const { baseline, candidate, optimized } = checked(job([60, 50, 30, 20, 20, 20]));
  const exactPacking = [[60, 20, 20], [50, 30, 20]];
  assert.ok(exactPacking.every(strip => strip.reduce((sum, length) => sum + length, 0) === 100));
  assert.deepEqual(exactPacking.flat().sort((a, b) => b - a), [60, 50, 30, 20, 20, 20]);
  assert.deepEqual([baseline.newStockCount, candidate.newStockCount, optimized.newStockCount], [3, 3, 3]);
});

test('separation uses a complete kerf unless the piece exactly equals the remaining strip', () => {
  const exact = checked(job([55, 43], { kerf: 2 }));
  assert.deepEqual([exact.optimized.newStockCount, exact.optimized.kerfLoss], [1, 2]);
  const boundary = checked(job([98], { kerf: 2 }));
  assert.deepEqual([boundary.optimized.kerfLoss, boundary.optimized.reusableLength, boundary.optimized.scrapLength], [2, 0, 0]);
  assert.throws(() => plan(job([99], { kerf: 2 })));
});

test('finite shelf offcuts cannot be reused, joined, or silently skipped', () => {
  assert.equal(checked(job([110], { remnants: [120] })).optimized.newStockCount, 0);
  assert.throws(() => plan(job([110, 110], { remnants: [120] })));
  assert.throws(() => plan(job([110], { remnants: [55, 55] })));
  const result = checked(job([40, 70, 110], { remnants: [110] }));
  assert.equal(result.baseline.failed, true);
  assert.equal(result.optimized.newStockCount, 2);
  assert.equal(result.savedStock, null);
});

test('when descending best-fit cannot fill a batch, an available baseline is returned', () => {
  const result = checked(job([2, 7, 8, 8], { stockLength: 8, remnants: [10, 12], kerf: 2, minReusable: 4 }));
  assert.equal(result.candidate.failed, true);
  assert.equal(result.optimized.newStockCount, 2);
  assert.equal(result.usedFallback, true);
});

test('reject invalid input and over-limit batches, accept inclusive limits', () => {
  const invalid = [
    job([]), job([0]), job([-1]), job([2.5]), job(['3']), job([NaN]),
    job([1], { stockLength: 0 }), job([1], { kerf: -1 }), job([1], { minReusable: -1 }),
    job([1], { remnants: [0] }), job([1], { remnants: Array(1001).fill(1) }),
    job([], { orders: [{ length: 1, quantity: 1000 }, { length: 1, quantity: 1 }] }),
    job([], { orders: [{ length: 1, quantity: 0 }] }),
    job([], { orders: [{ length: 1, quantity: 1.5 }] }),
    job([1], { stockLength: 1000001 }),
  ];
  for (const bad of invalid) assert.throws(() => plan(bad), JSON.stringify(bad));
  const max = checked(job([], {
    stockLength: 1000000, minReusable: 0, remnants: Array(1000).fill(1),
    orders: [{ length: 1, quantity: 1000 }],
  }));
  assert.equal(max.optimized.newStockCount, 0);
});

test('243 enumerated five-piece jobs conserve material and are deterministic', () => {
  for (let id = 0; id < 243; id++) {
    let number = id;
    const lengths = Array.from({ length: 5 }, () => {
      const length = [2, 4, 6][number % 3];
      number = Math.floor(number / 3);
      return length;
    });
    const input = job(lengths, { stockLength: 8, remnants: [7, 5], kerf: id % 3, minReusable: 3 });
    const result = checked(input);
    assert.deepEqual(result, plan(input));
  }
});
