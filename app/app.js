'use strict';
const { plan, DEFAULT_INPUT, ZERO_INPUT } = window.OffcutPlanner;
const byId = id => document.getElementById(id);
const amount = value => Number(value).toLocaleString('en-US');
const form = byId('settings');
const rows = byId('order-rows');
let report;
let applied;
let chosen = 'optimized';

function node(tag, className, value) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (value !== undefined) el.textContent = value;
  return el;
}
function appendRow(length = '', quantity = 1) {
  const row = node('div', 'order-row');
  for (const [key, val] of [['length', length], ['quantity', quantity]]) {
    const input = node('input');
    input.type = 'number'; input.min = '1'; input.step = '1'; input.required = true;
    input.value = val; input.dataset.field = key;
    row.append(input);
  }
  const remove = node('button', 'remove', '×'); remove.type = 'button';
  remove.addEventListener('click', () => {
    const next = row.nextElementSibling || row.previousElementSibling;
    row.remove(); labelRows(); edited();
    (next ? next.querySelector('input') : byId('add')).focus();
  });
  row.append(remove); rows.append(row); return row;
}
function labelRows() {
  [...rows.children].forEach((row, i) => {
    row.children[0].setAttribute('aria-label', `Length in millimetres for order line ${i + 1}`);
    row.children[1].setAttribute('aria-label', `Quantity for order line ${i + 1}`);
    row.children[2].setAttribute('aria-label', `Remove order line ${i + 1}`);
  });
}
function readForm() {
  const text = byId('offcuts').value.trim();
  const tokens = text ? text.split(',').map(value => value.trim()) : [];
  if (tokens.some(value => !/^\d+$/.test(value))) throw new Error('Enter shelf offcuts as whole millimetres separated by commas, or leave the field blank.');
  return {
    stockLength: byId('stock').valueAsNumber, kerf: byId('kerf').valueAsNumber,
    minReusable: byId('threshold').valueAsNumber, remnants: tokens.map(Number),
    orders: [...rows.children].map(row => ({ length: row.children[0].valueAsNumber, quantity: row.children[1].valueAsNumber }))
  };
}
function loadExample(input) {
  byId('stock').value = input.stockLength; byId('kerf').value = input.kerf;
  byId('threshold').value = input.minReusable; byId('offcuts').value = input.remnants.join(', ');
  rows.replaceChildren(); input.orders.forEach(order => appendRow(order.length, order.quantity));
  labelRows(); calculate();
}
function edited() {
  byId('error').hidden = true; byId('print').disabled = true;
  byId('pending').hidden = false;
  byId('pending').textContent = report ? 'Inputs changed. Calculate again to update the preview.' : 'Calculate a plan to preview these inputs.';
}
function calculate() {
  try {
    const input = readForm();
    const next = plan(input);
    report = next; applied = input; chosen = 'optimized';
    byId('print-error').hidden = true;
    byId('pending').hidden = true; byId('error').hidden = true; byId('result').hidden = false; byId('print').disabled = false;
    renderSummary(); renderLayout(); renderBalance();
    byId('status').textContent = `Plan calculated. ${byId('forecast-detail').textContent}`;
  } catch (error) {
    byId('pending').hidden = true; byId('result').hidden = true; byId('print').disabled = true;
    byId('error').textContent = error.message; byId('error').hidden = false;
    byId('print-error').textContent = `No cut plan available. ${error.message}`; byId('print-error').hidden = false;
    report = null;
  }
}
function renderSummary() {
  const { baseline, optimized, usedFallback, candidate, savedStock } = report;
  const pieces = applied.orders.reduce((total, order) => total + order.quantity, 0);
  byId('saved').textContent = baseline.failed ? optimized.newStockCount : savedStock;
  byId('saved-label').textContent = baseline.failed ? `new ${optimized.newStockCount === 1 ? 'strip' : 'strips'} needed` : `new ${savedStock === 1 ? 'strip' : 'strips'} saved`;
  let detail;
  if (baseline.failed) detail = 'Only best-fit could complete this order. A savings comparison is unavailable.';
  else if (usedFallback && candidate.failed) detail = 'Input order completes the batch. Best-fit could not place every part.';
  else if (usedFallback) detail = `Input order wins. The best-fit attempt needed ${candidate.newStockCount} fresh ${candidate.newStockCount === 1 ? 'strip' : 'strips'} with ${amount(candidate.wasteLength)} mm of waste.`;
  else if (savedStock) detail = `${Number((100 * savedStock / baseline.newStockCount).toFixed(1))}% fewer fresh strips than cutting in input order.`;
  else detail = baseline.newStockCount ? 'Both cutting orders need the same number of fresh strips.' : 'Shelf offcuts cover every ordered part in both layouts.';
  byId('forecast-detail').textContent = detail;
  byId('stock-stat').textContent = baseline.failed ? amount(optimized.newStockCount) : `${amount(baseline.newStockCount)} → ${amount(optimized.newStockCount)}`;
  byId('waste-stat').textContent = baseline.failed ? amount(optimized.wasteLength) : `${amount(baseline.wasteLength)} → ${amount(optimized.wasteLength)}`;
  byId('piece-stat').textContent = amount(pieces);
  byId('base').disabled = Boolean(baseline.failed);
}
function segment(length, total, kind, text, tone, showText) {
  const el = node('span', `segment ${kind}`, showText ? text : '');
  el.style.width = `${100 * length / total}%`;
  if (tone !== undefined) el.dataset.tone = tone;
  el.title = text;
  return el;
}
function renderLayout() {
  const result = report[chosen];
  byId('best').setAttribute('aria-pressed', String(chosen === 'optimized'));
  byId('base').setAttribute('aria-pressed', String(chosen === 'baseline'));
  const fragment = document.createDocumentFragment();
  const longest = Math.max(...result.bars.map(bar => bar.length));
  for (const bar of result.bars) {
    const strip = node('div', 'strip');
    const heading = node('div', 'strip-heading');
    heading.append(node('strong', '', `${bar.type === 'new' ? 'Fresh strip' : 'Shelf offcut'} ${bar.index}`), node('span', '', `${amount(bar.length)} mm`));
    const track = node('div', 'track'); track.setAttribute('aria-hidden', 'true');
    const outer = node('div', 'strip-outer'); outer.style.width = `${100 * bar.length / longest}%`;
    const labels = [];
    for (const cut of bar.cuts) {
      outer.append(segment(cut.length, bar.length, 'part', amount(cut.length), (cut.line - 1) % 4, cut.length / longest > .15));
      if (cut.kerf) outer.append(segment(cut.kerf, bar.length, 'kerf', `${cut.kerf} mm cut loss`));
      labels.push(`${amount(cut.length)} mm`);
    }
    if (bar.remaining) {
      const keep = bar.tailType === 'reusable' || bar.tailType === 'untouched';
      outer.append(segment(bar.remaining, bar.length, keep ? 'reusable' : 'scrap', `${amount(bar.remaining)} ${keep ? 'keep' : 'scrap'}`, undefined, bar.remaining / longest > .23));
    }
    const loss = bar.cuts.reduce((sum, part) => sum + part.kerf, 0);
    const tail = bar.tailType === 'untouched' ? `${amount(bar.remaining)} mm untouched` : bar.remaining ? `${amount(bar.remaining)} mm ${bar.tailType === 'reusable' ? 'to keep' : 'scrap'}` : 'no tail';
    const caption = bar.cuts.length ? `${labels.join(' + ')} · ${amount(loss)} mm cut loss · ${tail}` : tail;
    track.append(outer); strip.append(heading, track, node('p', 'strip-caption', caption)); fragment.append(strip);
  }
  byId('bars').replaceChildren(fragment);
  const method = chosen === 'baseline' || report.usedFallback ? 'Input-order layout' : 'Longest-first best-fit layout';
  byId('layout-note').textContent = `${method} · Strips share a length scale. Cut from the left end in the order shown.`;
}
function renderBalance() {
  const fragment = document.createDocumentFragment();
  for (const [label, key] of [['Total stock on bench','inputLength'],['Ordered parts','demandLength'],['Cut loss','kerfLoss'],['Short tails (scrap)','scrapLength'],['Kept stock','reusableLength']]) {
    const row = node('tr'); const title = node('th', '', label); title.scope = 'row'; row.append(title);
    for (const layout of [report.baseline, report.optimized]) row.append(node('td', '', layout.failed ? '—' : amount(layout[key])));
    fragment.append(row);
  }
  byId('totals').replaceChildren(fragment);
}
form.addEventListener('input', edited);
form.addEventListener('submit', event => { event.preventDefault(); calculate(); if (report && window.matchMedia('(max-width:700px)').matches) byId('result').scrollIntoView({block:'start'}); });
byId('add').addEventListener('click', () => { const row = appendRow(); labelRows(); edited(); row.children[0].focus(); });
byId('reset').addEventListener('click', () => loadExample(DEFAULT_INPUT));
byId('zero').addEventListener('click', () => { loadExample(ZERO_INPUT); if (window.matchMedia('(max-width:700px)').matches) byId('result').scrollIntoView({block:'start'}); });
byId('best').addEventListener('click', () => { chosen = 'optimized'; renderLayout(); });
byId('base').addEventListener('click', () => { chosen = 'baseline'; renderLayout(); });
window.addEventListener('beforeprint', () => {
  if (!byId('pending').hidden || !report) calculate();
});
byId('print').addEventListener('click', () => window.print());
byId('method-link').addEventListener('click', () => { byId('method').open = true; });
loadExample(DEFAULT_INPUT);
