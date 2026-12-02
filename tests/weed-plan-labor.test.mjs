import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const start = source.indexOf('function applyWeedLaborFromPlan(row, plans) {');
const end = source.indexOf('\nfunction refreshWeedPlanLabor(', start);
assert.ok(start >= 0 && end > start);
const apply = runInNewContext(source.slice(start, end) + '\napplyWeedLaborFromPlan', {
  lotFollowupLabor(plans, lotCode) {
    const plan = plans.find(item => item.lot_code === lotCode.padStart(7, '0'));
    return String(plan && plan.crop_state || '').trim();
  }
});
const loadStart = source.indexOf('async function loadLotFollowupPlansForMalezas() {');
const loadEnd = source.indexOf('\nasync function fetchAllLotWeeklyPrograms()', loadStart);
assert.ok(loadStart >= 0 && loadEnd > loadStart);

function planLoaderHarness({ online, plans, snapshot }) {
  const state = {
    configured: true,
    lotFollowupLoaded: false,
    lotFollowupLoadPromise: null,
    lotFollowupPlans: [],
    user: { id: 'user', allowedZones: [] }
  };
  const loader = runInNewContext(
    source.slice(loadStart, loadEnd) + '\nloadLotFollowupPlansForMalezas',
    {
      state,
      navigator: { onLine: online },
      canAccessLotFollowup: () => true,
      offlineSnapshotKey: () => 'snapshot-key',
      fetchAllLotFollowupPlans: async () => plans,
      getOfflineSnapshot: async () => snapshot,
      sameOfflineScope: () => true
    }
  );
  return { loader, state };
}

test('fills the Malezas labor from the selected lot plan and clears it for a lot without ESTADO', () => {
  const lot = { value: '850103' };
  const labor = { value: '' };
  const row = {
    querySelector(selector) {
      return selector === '[data-child-field="LOTE"]' ? lot :
        selector === '[data-child-field="LABOR"]' ? labor : null;
    }
  };
  const plans = [{ lot_code: '0850103', crop_state: 'SOCA' }];

  assert.equal(apply(row, plans), 'SOCA');
  assert.equal(labor.value, 'SOCA');

  lot.value = '850104';
  assert.equal(apply(row, plans), '');
  assert.equal(labor.value, '');
});

test('loads only lot plans for Malezas and restores them from the scoped offline snapshot', async () => {
  const remotePlans = [{ lot_code: '17', crop_state: 'PLANTILLA' }];
  const online = planLoaderHarness({ online: true, plans: remotePlans });
  await online.loader();
  assert.deepEqual(Array.from(online.state.lotFollowupPlans), remotePlans);
  assert.equal(online.state.lotFollowupLoaded, true);

  const cachedPlans = [{ lot_code: '17', crop_state: 'SOCA' }];
  const offline = planLoaderHarness({
    online: false,
    snapshot: { savedAt: '2026-12-01T00:00:00.000Z', plans: cachedPlans }
  });
  await offline.loader();
  assert.deepEqual(Array.from(offline.state.lotFollowupPlans), cachedPlans);
  assert.equal(offline.state.lotFollowupLoaded, true);
});
