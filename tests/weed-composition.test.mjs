import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const start = source.indexOf('function updateWeedComposition(row) {');
const end = source.indexOf('\nfunction syncWeedsDetailDates(', start);
assert.ok(start >= 0 && end > start);
const update = runInNewContext(source.slice(start, end) + '\nupdateWeedComposition', {
  malezasCoveragePercent: value => value === '' ? null : 100 - Number(value)
});

function harness(controlValue, percentages) {
  const control = { value: controlValue, setCustomValidity(value) { this.error = value; } };
  const entries = percentages.map(value => {
    const input = { value, setCustomValidity(message) { this.error = message; } };
    const type = { value: 'Pasto', setCustomValidity(message) { this.error = message; } };
    const output = {};
    return {
      input, type, output,
      querySelector(selector) {
        return selector === '[data-weed-percent]' ? input : selector === '[data-weed-type]' ? type : output;
      }
    };
  });
  const question = {}, total = { dataset: {} };
  const root = {
    querySelector(selector) { return selector === '[data-weed-question]' ? question : total; },
    querySelectorAll() { return entries; }
  };
  const row = { querySelector(selector) { return selector === '[data-weed-composition]' ? root : control; } };
  return { row, entries, question, total, control };
}

test('computes each type as a percentage of coverage, not of the entire lot', () => {
  const h = harness('80', ['60', '40']);
  update(h.row);
  assert.match(h.question.textContent, /20%/);
  assert.match(h.entries[0].output.textContent, /12% del lote/);
  assert.match(h.entries[1].output.textContent, /8% del lote/);
  assert.equal(h.entries[0].input.error, '');
  assert.match(h.total.textContent, /Restante: 0%/);
});

test('rejects totals above 100 and requires control when a type is entered', () => {
  const h = harness('', ['70', '31']);
  update(h.row);
  assert.match(h.control.error, /control/);
  assert.match(h.entries[0].input.error, /100%/);
  assert.equal(h.total.dataset.invalid, 'true');
  assert.match(h.total.textContent, /no puede superar/);
  h.entries[1].input.value = '30';
  h.control.value = '80';
  update(h.row);
  assert.equal(h.control.error, '');
  assert.equal(h.entries[0].input.error, '');
  assert.equal(h.total.dataset.invalid, 'false');
});
