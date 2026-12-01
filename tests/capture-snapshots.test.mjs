import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const slice = (start, end) => {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first);
  return source.slice(first, last);
};
const roles = slice('const eppFunctions = [', '\nconst eppReportRoles');
const eppHelpers = slice('function calculateEppSummary(', '\nconst flightLitersPerHaByLabor');
const flightHelpers = slice('const flightLitersPerHaByLabor', '\nfunction formatFlightVariationPercent');
const serialize = slice('async function serializeForm(', '\nfunction setFormValue');

function setup(attendance = [], items = []) {
  const root = {};
  const context = {
    state: {},
    $: selector => selector === '#form-fields' ? root : null,
    $$: (selector, container) => {
      if (container === root && selector === '.attendance-count') return attendance;
      if (container === root && selector === '.epp-item-count') return items;
      return [];
    },
    FormData: class {
      constructor(form) { this.form = form; }
      entries() { return Object.entries(this.form.values)[Symbol.iterator](); }
    }
  };
  return runInNewContext([roles, eppHelpers, flightHelpers, serialize, 'serializeForm'].join('\n'), context);
}

test('changing a flight context saves a new labor snapshot without altering saved or pending flights', async () => {
  const serializeForm = setup();
  const oldSaved = { labor: 'Madurante', contexto_vuelos_id: 'a', litros: '28', area_ha: '2' };
  const oldPending = { labor: 'Madurante', contexto_vuelos_id: 'a' };
  const next = await serializeForm({ values: { labor: 'Premadurante', contexto_vuelos_id: 'a', litros: '40', area_ha: '2' } }, 'new', null, 'vuelos');
  assert.equal(next.labor, 'Premadurante');
  assert.equal(next.litros_por_hectarea_objetivo, 20);
  assert.equal(oldSaved.labor, 'Madurante');
  assert.equal(oldPending.labor, 'Madurante');
  const edited = await serializeForm({ values: { ...oldSaved, area_ha: '3' } }, 'old', oldSaved, 'vuelos');
  assert.equal(edited.labor, 'Madurante');
  assert.equal(oldSaved.area_ha, '2');
  assert.doesNotMatch(source, /queueFlightActivityLaborUpdate|flightActivityLaborUpdates/);
  assert.match(source, /syncOrigin === 'activity-update'/);
});

test('saving or editing a flight writes only that flight, not other flights in the activity', async () => {
  const saved = { id: 'saved', tipo: 'vuelos', syncStatus: 'synced', datos: { labor: 'Madurante', contexto_vuelos_id: 'a' } };
  const pending = { id: 'pending', tipo: 'vuelos', syncStatus: 'pending', datos: { labor: 'Madurante', contexto_vuelos_id: 'a' } };
  const writes = [];
  let submit;
  const form = {
    reportValidity: () => true,
    reset() {},
    addEventListener(type, handler) { submit = handler; }
  };
  const fields = { innerHTML: '' };
  const state = { currentModule: 'vuelos', editingRecord: null, user: { id: 'u', username: 'user' } };
  const contextInput = { value: 'a' };
  runInNewContext(slice("$('#capture-form').addEventListener('submit'", "\n$('#login-form').addEventListener"), {
    state, navigator: { onLine: false },
    $: selector => selector === '#capture-form' ? form : selector === '#form-fields' ? fields :
      selector === '[name="contexto_vuelos_id"]' ? contextInput : { textContent: '' },
    $$: () => [],
    captureTimestamp: () => ({ createdAt: '2026-01-01', horaRegistro: '12:00' }),
    updateLotLocations: async () => true,
    invalidLotsInForm: () => [],
    crypto: { randomUUID: () => 'new' },
    serializeForm: async (target, id, previous) => ({ ...(previous || {}), ...target.values }),
    putRecord: async record => { writes.push(record); },
    refreshLists: async () => {},
    clearFlightEntryFields() {},
    updateFlightMetricsReadouts() {},
    saveWorkContextDraft: () => true,
    setWorkContextStatus() {},
    toast() {},
    navigate() {},
    console
  });
  form.values = { labor: 'Premadurante', contexto_vuelos_id: 'a' };
  await submit({ preventDefault() {}, currentTarget: form });
  assert.deepEqual(writes.map(record => record.id), ['new']);
  assert.equal(writes[0].datos.labor, 'Premadurante');
  state.currentModule = 'vuelos';
  state.editingRecord = pending;
  form.values = { labor: 'Madurante', contexto_vuelos_id: 'a', litros: '10' };
  await submit({ preventDefault() {}, currentTarget: form });
  assert.deepEqual(writes.map(record => record.id), ['new', 'pending']);
  assert.equal(saved.datos.labor, 'Madurante');
  assert.equal(pending.datos.labor, 'Madurante');
});

test('EPP serializes computed values from manual counts, including edits and zero attendance', async () => {
  const attendance = [{ dataset: { function: '7_ ENVASES' }, value: '4' }];
  const items = [
    { dataset: { function: '7_ ENVASES', item: 'Guantes' }, value: '3' },
    { dataset: { function: '7_ ENVASES', item: 'Lentes' }, value: '2' }
  ];
  const serializeForm = setup(attendance, items);
  const old = { personas_llegaron: 100, cumplimiento_epp_general_pct: 100, observacion: 'conservar' };
  const data = await serializeForm({ values: {} }, 'id', old, 'epp');
  assert.equal(data.personas_llegaron, 4);
  assert.equal(data.personas_completamente_equipadas_por_funcion['7_ ENVASES'], 2);
  assert.equal(data.personas_completamente_equipadas, 2);
  assert.equal(data.cumplimiento_epp_general_pct, 50);
  assert.equal(data.observacion, 'conservar');
  assert.equal(old.personas_llegaron, 100);
  attendance[0].value = '0';
  items.forEach(item => { item.value = '0'; });
  const zero = await serializeForm({ values: {} }, 'id', data, 'epp');
  assert.equal(zero.asistencia_general, 0);
  assert.equal(zero.personas_completamente_equipadas, 0);
  assert.equal(zero.cumplimiento_epp_general_pct, null);
});

test('calculated EPP fields are hidden but manual counts remain visible', () => {
  const markup = slice('function eppFields()', '\nfunction calculateEppSummary(');
  assert.match(markup, /<div hidden>.*personas_llegaron/);
  assert.match(markup, /class="field full" hidden.*attendance-total-output/);
  assert.match(markup, /<section class="form-section" hidden><h2>Personas que cumplen/);
  assert.match(markup, /class="text-input attendance-count"/);
  assert.match(markup, /class="text-input epp-item-count"/);
});
