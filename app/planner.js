(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OffcutPlanner = factory();
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const DEFAULT_INPUT = {
    stockLength: 1000, remnants: [452], kerf: 2, minReusable: 80,
    orders: [{ length: 600, quantity: 2 }, { length: 395, quantity: 2 }, { length: 450, quantity: 1 }]
  };
  const ZERO_INPUT = {
    stockLength: 1000, remnants: [], kerf: 0, minReusable: 80,
    orders: [600, 200, 200, 500, 300, 200].map(length => ({ length, quantity: 1 }))
  };
  const MAX_LENGTH = 1000000;
  const MAX_PIECES = 1000;
  function whole(value, name, minimum, maximum) {
    if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
      throw new Error(`${name} must be a whole number from ${minimum} to ${maximum}.`);
    }
    return value;
  }
  function validate(input) {
    if (!input || typeof input !== 'object') throw new Error('Enter the strip dimensions and at least one cut.');
    whole(input.stockLength, 'New strip length', 1, MAX_LENGTH);
    whole(input.kerf, 'Cut loss', 0, MAX_LENGTH);
    whole(input.minReusable, 'Keep tails from', 0, MAX_LENGTH);
    if (!Array.isArray(input.remnants) || input.remnants.length > MAX_PIECES) throw new Error('Enter up to 1000 shelf offcuts.');
    input.remnants.forEach(length => whole(length, 'Shelf offcut length', 1, MAX_LENGTH));
    if (!Array.isArray(input.orders) || !input.orders.length) throw new Error('Add at least one order line.');
    const pieces = [];
    for (const [line, order] of input.orders.entries()) {
      if (!order || typeof order !== 'object') throw new Error(`Check order line ${line + 1}.`);
      whole(order.length, `Length on line ${line + 1}`, 1, MAX_LENGTH);
      whole(order.quantity, `Quantity on line ${line + 1}`, 1, MAX_PIECES);
      if (pieces.length + order.quantity > MAX_PIECES) throw new Error('A batch can contain up to 1000 pieces.');
      for (let copy = 0; copy < order.quantity; copy++) pieces.push({ length: order.length, line: line + 1 });
    }
    return pieces;
  }
  // Taking an exact remaining length needs no separation. Otherwise reserve a complete cut allowance.
  function lossFor(remaining, length, kerf) {
    if (remaining === length) return 0;
    return remaining >= length + kerf ? kerf : null;
  }
  function stockBar(type, index, length) {
    return { type, index, length, remaining: length, cuts: [] };
  }
  function simulate(input, pieces, useBestFit) {
    const bars = input.remnants.map((length, i) => stockBar('offcut', i + 1, length));
    const ordered = useBestFit ? pieces.slice().sort((a, b) => b.length - a.length || a.line - b.line) : pieces;
    let current = null;
    let newStockCount = 0;
    let kerfLoss = 0;
    let demandLength = 0;
    for (const piece of ordered) {
      const fits = bar => lossFor(bar.remaining, piece.length, input.kerf) !== null;
      let target;
      if (useBestFit) {
        let leastTail = Infinity;
        for (const bar of bars) {
          const loss = lossFor(bar.remaining, piece.length, input.kerf);
          if (loss === null) continue;
          const tail = bar.remaining - piece.length - loss;
          if (tail < leastTail) { target = bar; leastTail = tail; }
        }
      } else {
        target = current && fits(current) ? current : bars.find(bar => bar.type === 'offcut' && !bar.cuts.length && fits(bar));
      }
      if (!target) {
        if (lossFor(input.stockLength, piece.length, input.kerf) === null) {
          return { failed: true, error: `${useBestFit ? 'Best-fit' : 'Input-order'} could not place the ${piece.length} mm piece on line ${piece.line} with the available offcuts and cut loss.` };
        }
        target = stockBar('new', ++newStockCount, input.stockLength);
        bars.push(target);
      }
      const kerf = lossFor(target.remaining, piece.length, input.kerf);
      target.cuts.push({ line: piece.line, length: piece.length, kerf });
      target.remaining -= piece.length + kerf;
      current = target;
      kerfLoss += kerf;
      demandLength += piece.length;
    }
    let scrapLength = 0;
    let reusableLength = 0;
    let inputLength = 0;
    for (const bar of bars) {
      inputLength += bar.length;
      bar.tailType = !bar.cuts.length ? 'untouched' : bar.remaining === 0 ? 'none' : bar.remaining >= input.minReusable ? 'reusable' : 'scrap';
      if (bar.tailType === 'scrap') scrapLength += bar.remaining;
      if (bar.tailType === 'reusable' || bar.tailType === 'untouched') reusableLength += bar.remaining;
    }
    return { bars, newStockCount, inputLength, demandLength, kerfLoss, scrapLength, reusableLength, wasteLength: kerfLoss + scrapLength };
  }
  function plan(input) {
    const pieces = validate(input);
    const baseline = simulate(input, pieces, false);
    const candidate = simulate(input, pieces, true);
    if (baseline.failed && candidate.failed) throw new Error(baseline.error);
    const usedFallback = Boolean(candidate.failed || (!baseline.failed && (candidate.newStockCount > baseline.newStockCount ||
      (candidate.newStockCount === baseline.newStockCount && candidate.wasteLength > baseline.wasteLength))));
    const optimized = usedFallback ? baseline : candidate;
    return { baseline, candidate, optimized, usedFallback, savedStock: baseline.failed ? null : baseline.newStockCount - optimized.newStockCount };
  }
  return { plan, DEFAULT_INPUT, ZERO_INPUT };
});
