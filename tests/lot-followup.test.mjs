import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const appSource = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const helperStart = appSource.indexOf('function normalizeVisitMapLotCode(value) {');
const helperEnd = appSource.indexOf('\nfunction visitMapControlPercent(', helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, 'Lot follow-up helpers must exist in app.js');
const helpers = runInNewContext(
  appSource.slice(helperStart, helperEnd) +
  '\n({ parseXlsxWorkbook, parseLotFollowupRows, excelDateToIso, lotFollowupLabor, evaluateLotFollowup, ' +
  'lotWeeklyProgramWeekStart, lotWeeklyProgramDay, filterLotWeeklyPrograms, ' +
  'lotWeeklyProgramCandidates, lotWeeklyProgramDateBounds, buildLotWeeklyVisitItems, filterLotWeeklyVisits, ' +
  'groupLotWeeklyVisits, filterLotWeeklyVisitGroups, filterWeeklyScheduleGroups, lotWeeklyVisitAssignedDate })',
  { Blob, Response, TextDecoder, DecompressionStream }
);

function makeXlsx(entries) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  for (const [path, content] of Object.entries(entries)) {
    const name = Buffer.from(path);
    const raw = Buffer.from(content);
    const compressed = deflateRawSync(raw);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    localParts.push(local, compressed);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(localOffset, 42);
    name.copy(central, 46);
    centralParts.push(central);
    localOffset += local.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(centralParts.length, 8);
  end.writeUInt16LE(centralParts.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

function sampleWorkbook() {
  const sharedValues = [
    'FECHA SIEMBRA/CORTE', 'FINCA', 'LOTE', 'ESTADO', 'RESPONSABLE',
    'VISITA 1', 'VISITA 2', 'VISITA 3', 'SANTA ISABEL', '0850103', 'SOCA', 'Ana Pérez'
  ];
  const sharedXml = '<sst>' + sharedValues.map(value => '<si><t>' + value + '</t></si>').join('') + '</sst>';
  const cells = (row, values) => values.map(([column, value, type]) =>
    '<c r="' + column + row + '"' + (type ? ' t="' + type + '"' : '') + '><v>' + value + '</v></c>'
  ).join('');
  const sheetXml = '<worksheet><sheetData>' +
    '<row r="1">' + cells(1, [['A', 0, 's'], ['B', 1, 's'], ['C', 2, 's'], ['D', 3, 's'], ['E', 4, 's'], ['F', 5, 's'], ['G', 6, 's'], ['H', 7, 's']]) + '</row>' +
    '<row r="2">' + cells(2, [['A', 46336, 'n'], ['B', 8, 's'], ['C', 9, 's'], ['D', 10, 's'], ['E', 11, 's'], ['F', 46366, 'n'], ['G', 46396, 'n']]) + '</row>' +
    '</sheetData></worksheet>';
  return makeXlsx({
    'xl/workbook.xml': '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="RESUMEN" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': sharedXml,
    'xl/worksheets/sheet1.xml': sheetXml
  });
}

test('reads the first worksheet and converts Excel serial dates into a lot plan', async () => {
  const bytes = sampleWorkbook();
  const rows = await helpers.parseXlsxWorkbook({
    size: bytes.length,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  });
  const result = helpers.parseLotFollowupRows(JSON.parse(JSON.stringify(rows)));
  assert.equal(helpers.excelDateToIso(46336), '2026-11-10');
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    plans: [{
      lot_code: '0850103',
      cycle_date: '2026-11-10',
      finca: 'SANTA ISABEL',
      crop_state: 'SOCA',
      responsible: 'Ana Pérez',
      visit_dates: ['2026-12-10', '2027-01-09']
    }],
    errors: []
  });
  assert.equal(helpers.lotFollowupLabor(result.plans, '850103'), 'SOCA');
});

test('rejects duplicate lots and visit dates that are not chronological', () => {
  const rows = [
    ['FECHA SIEMBRA/CORTE', 'FINCA', 'LOTE', 'ESTADO', 'RESPONSABLE', 'VISITA 1', 'VISITA 2'],
    ['2026-01-01', 'Finca A', '17', 'Soca', 'Ana', '2026-03-01', '2026-02-01'],
    ['2026-01-01', 'Finca A', '17', 'Soca', 'Ana', '2026-03-01', '2026-04-01'],
    ['2026-01-01', 'Finca A', '18', 'Soca', 'Ana', '', '2026-04-01']
  ];
  const result = JSON.parse(JSON.stringify(helpers.parseLotFollowupRows(rows)));
  assert.ok(result.errors.some(error => error.includes('orden cronológico')));
  assert.ok(result.errors.some(error => error.includes('aparece más de una vez')));
  assert.ok(result.errors.some(error => error.includes('falta una fecha anterior')));
});

test('allows five scheduled dates and rejects a sixth actual date', () => {
  const headers = ['FECHA SIEMBRA/CORTE', 'FINCA', 'LOTE', 'ESTADO', 'RESPONSABLE',
    'VISITA 1', 'VISITA 2', 'VISITA 3', 'VISITA 4', 'VISITA 5', 'VISITA 6'];
  const row = ['2026-01-01', 'F', '17', 'Soca', 'Ana', '2026-01-02', '2026-01-03',
    '2026-01-04', '2026-01-05', '2026-01-06', ''];
  assert.equal(helpers.parseLotFollowupRows([headers, row]).errors.length, 0);
  row[10] = '2026-01-07';
  assert.ok(helpers.parseLotFollowupRows([headers, row]).errors.some(error => error.includes('máximo cinco')));
});

test('imports visit zero separately without renumbering later visits', () => {
  const headers = ['FECHA SIEMBRA/CORTE', 'FINCA', 'LOTE', 'ESTADO', 'RESPONSABLE',
    'VISITA 0', 'VISITA 1', 'VISITA 2', 'VISITA 3', 'VISITA 4', 'VISITA 5'];
  const row = ['2026-11-11', 'F', '17', 'Soca', 'Ana', '2026-11-26',
    '2026-12-11', '2027-01-10', '2027-02-09', '2027-03-09', ''];
  const result = helpers.parseLotFollowupRows([headers, row]);
  assert.equal(result.errors.length, 0);
  assert.equal(result.plans[0].visit_zero_date, '2026-11-26');
  assert.equal(result.plans[0].visit_dates[0], '2026-12-11');
  row[10] = '2027-04-09';
  assert.ok(helpers.parseLotFollowupRows([headers, row]).errors.some(error => error.includes('máximo cinco')));
  row[5] = '';
  assert.equal(helpers.parseLotFollowupRows([headers, row]).errors.length, 0);
});

test('keeps numbered and historical visits in the correct slots when visit zero is present', () => {
  const plan = { lot_code: '17', cycle_date: '2026-01-01', visit_zero_date: '2026-01-15',
    visit_dates: ['2026-02-01', '2026-03-01'] };
  const visits = [
    { record_id: 'one', lot_code: '17', cycle_date: '2026-01-01', visit_number: 1, visit_date: '2026-02-01' },
    { record_id: 'historical', lot_code: '17', visit_date: '2026-01-14' }
  ];
  const result = helpers.evaluateLotFollowup(plan, visits, '2026-02-02');
  assert.deepEqual(Array.from(result.slots, slot => [slot.number, slot.visit_date]), [
    [0, '2026-01-14'], [1, '2026-02-01'], [2, null]
  ]);
  const pending = helpers.buildLotWeeklyVisitItems([plan], [], {}, '2026-01-01');
  assert.deepEqual(Array.from(pending, item => item.visitNumber), [0, 1, 2]);
});

test('counts distinct saved Malezas captures from the cycle date and never fulfills early', () => {
  const plan = {
    lot_code: '0000103',
    cycle_date: '2026-11-10',
    visit_dates: ['2026-11-20', '2026-12-20', '2027-01-20']
  };
  const firstVisit = [
    { record_id: 'before-cycle', lot_code: '103', visit_date: '2026-11-09' },
    { record_id: 'capture-1', lot_code: '103', visit_date: '2026-11-22' },
    { record_id: 'capture-1', lot_code: '0000103', visit_date: '2026-11-22' }
  ];
  const overdue = helpers.evaluateLotFollowup(plan, firstVisit, '2026-12-21');
  assert.equal(overdue.actualCount, 1);
  assert.equal(overdue.requiredCount, 3);
  assert.equal(overdue.pendingCount, 2);
  assert.equal(overdue.overdueCount, 1);
  assert.equal(overdue.slots[0].status, 'Realizada tarde');
  assert.equal(overdue.statusKey, 'overdue');
  assert.equal(overdue.fulfilled, false);

  const twoVisits = helpers.evaluateLotFollowup(plan, [
    ...firstVisit,
    { record_id: 'capture-2', lot_code: '103', visit_date: '2026-12-21' }
  ], '2026-12-21');
  assert.equal(twoVisits.pendingCount, 1);
  assert.equal(twoVisits.fulfilled, false);
  assert.equal(twoVisits.statusKey, 'pending');

  const complete = helpers.evaluateLotFollowup(plan, [
    ...firstVisit,
    { record_id: 'capture-2', lot_code: '103', visit_date: '2026-12-21' },
    { record_id: 'capture-3', lot_code: '103', visit_date: '2027-01-20' }
  ], '2027-01-20');
  assert.equal(complete.fulfilled, true);
  assert.equal(complete.statusLabel, 'Cumplido');
});

test('does not mark a plan with no scheduled visits as fulfilled', () => {
  const result = helpers.evaluateLotFollowup(
    { lot_code: '17', cycle_date: '2026-01-01', visit_dates: [] },
    [{ record_id: 'capture', lot_code: '17', visit_date: '2026-01-02' }],
    '2026-01-03'
  );
  assert.equal(result.fulfilled, false);
  assert.equal(result.statusKey, 'unscheduled');
});

test('marks locally queued visits as pending rather than completed', () => {
  const plan = { lot_code: '17', cycle_date: '2026-01-01', visit_dates: ['2026-01-10'] };
  const visits = [{ record_id: 'a', lot_code: '17', cycle_date: '2026-01-01',
    visit_date: '2026-01-10', visit_number: 1, pending_sync: true, conflict: true }];
  const summary = helpers.evaluateLotFollowup(plan, visits, '2026-01-11');
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.fulfilled, false);
  assert.equal(summary.slots[0].status, 'Conflicto por revisar');
  assert.equal(helpers.buildLotWeeklyVisitItems([plan], visits, {}, '2026-01-11').length, 0);
});

test('reserves explicitly numbered visits before assigning historical captures', () => {
  const plan = {
    lot_code: '17',
    cycle_date: '2026-01-01',
    visit_dates: ['2026-01-10', '2026-02-10', '2026-03-10']
  };
  const result = helpers.evaluateLotFollowup(plan, [
    { record_id: 'third', lot_code: '17', visit_date: '2026-01-05', visit_number: 3 },
    { record_id: 'old', lot_code: '17', visit_date: '2026-01-06' },
    { record_id: 'duplicate-third', lot_code: '17', visit_date: '2026-01-07', visit_number: 3 },
    { record_id: 'previous-cycle', lot_code: '17', visit_date: '2025-12-31', visit_number: 2 }
  ], '2026-01-08');
  assert.deepEqual(Array.from(result.slots, slot => slot.visit_date), ['2026-01-06', null, '2026-01-05']);
  assert.equal(result.pendingCount, 1);
  assert.equal(result.fulfilled, false);
  assert.deepEqual(Array.from(result.extraVisits, visit => visit.record_id), ['duplicate-third']);
  const pending = helpers.buildLotWeeklyVisitItems([plan], [
    { record_id: 'third', lot_code: '17', visit_date: '2026-01-05', visit_number: 3 }
  ], {}, '2026-01-08');
  assert.deepEqual(Array.from(pending, visit => visit.visitNumber), [1, 2]);
});

test('does not assign a capture linked to a different cycle to the current plan', () => {
  const plan = { lot_code: '17', cycle_date: '2026-02-01', visit_dates: ['2026-03-01'] };
  const result = helpers.evaluateLotFollowup(plan, [
    { record_id: 'prior', lot_code: '17', visit_date: '2026-02-10', visit_number: 1, cycle_date: '2026-01-01' }
  ], '2026-02-20');
  assert.equal(result.pendingCount, 1);
  assert.equal(result.actualCount, 0);
});

test('weekly visit candidates include the inclusive five-day window and stay within the farm', () => {
  const plans = [
    { lot_code: '1', cycle_date: '2026-03-01' },
    { lot_code: '2', cycle_date: '2026-03-11' },
    { lot_code: '3', cycle_date: '2026-03-01' },
    { lot_code: '1', cycle_date: '2026-03-01' }
  ];
  const lots = {
    '0000001': { finca: 'Finca A' },
    '0000002': { finca: 'Finca A' },
    '0000003': { finca: 'Finca B' }
  };
  const exactBoundary = helpers.lotWeeklyProgramCandidates(plans, lots, ' Finca A ', '2026-03-06');
  assert.deepEqual(JSON.parse(JSON.stringify(exactBoundary.map(item => item.lotCode))), ['0000001', '0000002']);
  assert.deepEqual(
    JSON.parse(JSON.stringify(helpers.lotWeeklyProgramCandidates(plans, lots, 'Finca A', '2026-03-07').map(item => item.lotCode))),
    ['0000002']
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(helpers.lotWeeklyProgramCandidates(plans, lots, 'Finca A', '2026-03-05').map(item => item.lotCode))),
    ['0000001']
  );
});

test('weekly programs group dates Monday through Sunday and intersect all lot windows', () => {
  assert.equal(helpers.lotWeeklyProgramWeekStart('2026-11-16'), '2026-11-16');
  assert.equal(helpers.lotWeeklyProgramWeekStart('2026-11-22'), '2026-11-16');
  assert.equal(helpers.lotWeeklyProgramDay('2026-11-22'), 0);

  const bounds = helpers.lotWeeklyProgramDateBounds({
    week_start: '2026-11-16',
    members: [
      { reference_date: '2026-11-18' },
      { reference_date: '2026-11-21' }
    ]
  });
  assert.deepEqual(JSON.parse(JSON.stringify(bounds)), {
    start: '2026-11-16',
    end: '2026-11-22',
    valid: true
  });
  const impossible = helpers.lotWeeklyProgramDateBounds({
    week_start: '2026-11-16',
    members: [{ reference_date: '2026-11-08' }]
  });
  assert.equal(impossible.valid, false);
  assert.equal(impossible.start, '2026-11-16');
  assert.equal(impossible.end, '2026-11-13');

  const protectedBounds = helpers.lotWeeklyProgramDateBounds({
    week_start: '2026-11-16',
    members: [{ reference_date: '2026-11-18' }],
    protected_date_start: '2026-11-19',
    protected_date_end: '2026-11-20'
  });
  assert.deepEqual(JSON.parse(JSON.stringify(protectedBounds)), {
    start: '2026-11-19',
    end: '2026-11-20',
    valid: true
  });
});

test('weekly-program filters match farm, calendar week, and scheduled weekday', () => {
  const programs = [
    { id: 'a', farm: 'Finca A', week_start: '2026-03-02', scheduled_date: '2026-03-04' },
    { id: 'b', farm: 'Finca A', week_start: '2026-03-09', scheduled_date: '2026-03-15' },
    { id: 'c', farm: 'Finca B', week_start: '2026-03-02', scheduled_date: '2026-03-08' }
  ];
  assert.deepEqual(
    JSON.parse(JSON.stringify(helpers.filterLotWeeklyPrograms(programs, ' finca a ', '2026-03-14', '0').map(item => item.id))),
    ['b']
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(helpers.filterLotWeeklyPrograms(programs, '', '2026-03-04', '').map(item => item.id))),
    ['a', 'c']
  );
});

test('existing weekly-program members keep their saved reference date if the plan changes', () => {
  const candidates = helpers.lotWeeklyProgramCandidates(
    [{ lot_code: '1', cycle_date: '2026-03-01' }],
    { '0000001': { finca: 'Finca A' } },
    'Finca A',
    '2026-03-10',
    { members: [{ lot_code: '0000001', reference_date: '2026-03-11' }] }
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].referenceDate, '2026-03-11');
});

test('weekly agenda includes up to five visits but excludes completed and duplicates', () => {
  const plans = [
    { lot_code: '1', cycle_date: '2026-01-01', responsible: 'Carlos', visit_dates: ['2026-11-10', '2026-11-17', '2026-11-24', '2026-12-01', '2026-12-08'] },
    { lot_code: '1', cycle_date: '2026-01-01', responsible: 'Carlos', visit_dates: ['2026-11-10', '2026-11-17', '2026-11-24'] },
    { lot_code: '2', cycle_date: '2026-01-01', responsible: 'Ana', visit_dates: ['2026-11-17'] }
  ];
  const visits = [
    { record_id: 'completed-1', lot_code: '1', visit_date: '2026-11-12' },
    { record_id: 'completed-1', lot_code: '0000001', visit_date: '2026-11-12' }
  ];
  const items = helpers.buildLotWeeklyVisitItems(
    plans,
    visits,
    { '0000001': { finca: 'Finca A' }, '0000002': { finca: 'Finca B' } },
    '2026-11-19'
  );
  assert.deepEqual(JSON.parse(JSON.stringify(items.map(item => [
    item.lotCode, item.visitNumber, item.scheduledDate, item.status, item.farm
  ]))), [
    ['0000001', 2, '2026-11-17', 'Vencida', 'Finca A'],
    ['0000002', 1, '2026-11-17', 'Vencida', 'Finca B'],
    ['0000001', 3, '2026-11-24', 'Pendiente', 'Finca A'],
    ['0000001', 4, '2026-12-01', 'Pendiente', 'Finca A'],
    ['0000001', 5, '2026-12-08', 'Pendiente', 'Finca A']
  ]);
  assert.deepEqual(
    JSON.parse(JSON.stringify(helpers.filterLotWeeklyVisits(items, 'finca a', '2').map(item => item.visitNumber))),
    [2, 3, 4, 5]
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(helpers.filterLotWeeklyVisits(items, '', '', 'Ana').map(item => [
      item.lotCode, item.scheduledDate, item.responsible
    ]))),
    [['0000002', '2026-11-17', 'Ana']]
  );
});

test('groups same-farm visits within five days, assigns the earliest date, and keeps groups chronological', () => {
  const groups = helpers.groupLotWeeklyVisits([
    { farm: 'Finca A', lotCode: '1', visitNumber: 1, scheduledDate: '2026-03-10', responsible: 'Ana', day: 2, status: 'Vencida' },
    { farm: 'Finca A', lotCode: '2', visitNumber: 1, scheduledDate: '2026-03-15', responsible: 'Luis', day: 0, status: 'Pendiente' },
    { farm: 'Finca A', lotCode: '3', visitNumber: 1, scheduledDate: '2026-03-21', responsible: 'Ana', day: 6, status: 'Pendiente' },
    { farm: 'Finca B', lotCode: '4', visitNumber: 1, scheduledDate: '2026-03-11', responsible: 'Ana', day: 3, status: 'Pendiente' }
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(groups.map(group => [
    group.farm,
    group.assignedDate,
    group.weekStart,
    group.visits.map(visit => visit.scheduledDate)
  ]))), [
    ['Finca A', '2026-03-10', '2026-03-09', ['2026-03-10', '2026-03-15']],
    ['Finca B', '2026-03-11', '2026-03-09', ['2026-03-11']],
    ['Finca A', '2026-03-21', '2026-03-16', ['2026-03-21']]
  ]);
});

test('moves a Sunday group date to Monday without changing original dates or proximity', () => {
  const groups = helpers.groupLotWeeklyVisits([
    { farm: 'Finca A', lotCode: '1', visitNumber: 1, scheduledDate: '2026-03-15', responsible: 'Ana', day: 0 },
    { farm: 'Finca A', lotCode: '2', visitNumber: 1, scheduledDate: '2026-03-20', responsible: 'Ana', day: 5 },
    { farm: 'Finca A', lotCode: '3', visitNumber: 1, scheduledDate: '2026-03-21', responsible: 'Ana', day: 6 }
  ]);
  assert.equal(helpers.lotWeeklyVisitAssignedDate('2026-03-15'), '2026-03-16');
  assert.deepEqual(JSON.parse(JSON.stringify(groups.map(group => [
    group.assignedDate,
    group.visits.map(visit => visit.scheduledDate)
  ]))), [
    ['2026-03-16', ['2026-03-15', '2026-03-20']],
    ['2026-03-21', ['2026-03-21']]
  ]);
  assert.ok(groups.every(group => helpers.lotWeeklyProgramDay(group.assignedDate) !== 0));
});

test('agenda and weekly filters retain group date assignments and chronological order', () => {
  const groups = helpers.groupLotWeeklyVisits([
    { farm: 'Finca A', lotCode: '1', visitNumber: 1, scheduledDate: '2026-03-10', responsible: 'Ana', day: 2 },
    { farm: 'Finca A', lotCode: '2', visitNumber: 1, scheduledDate: '2026-03-13', responsible: 'Luis', day: 5 },
    { farm: 'Finca B', lotCode: '3', visitNumber: 1, scheduledDate: '2026-03-11', responsible: 'Ana', day: 3 }
  ]);
  const agenda = helpers.filterLotWeeklyVisitGroups(groups, 'Finca A', '2', 'Luis');
  assert.deepEqual(JSON.parse(JSON.stringify(agenda.map(group => [
    group.assignedDate, group.visits.map(visit => visit.lotCode)
  ]))), [['2026-03-10', ['2']]]);
  assert.deepEqual(
    JSON.parse(JSON.stringify(helpers.filterWeeklyScheduleGroups(groups, '', '2026-03-12').map(group => group.farm))),
    ['Finca A', 'Finca B']
  );
});
