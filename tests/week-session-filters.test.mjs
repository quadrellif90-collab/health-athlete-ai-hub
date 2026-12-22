import test from 'node:test';
import assert from 'node:assert/strict';
import { filterWeekSessions, weekSportOptions } from '../web/src/week-session-filters.mjs';

const week = {
  comparison: {
    rows: [
      { planned: { name: 'Bici', sportGroup: 'Bici', type: 'Ride' }, actual: { name: 'Bici', sportGroup: 'Bici', type: 'Ride' }, status: 'done' },
      { planned: { name: 'Corsa', sportGroup: 'Corsa', type: 'Run' }, actual: null, status: 'missed' },
      { planned: { name: 'Nuoto', sportGroup: 'Nuoto', type: 'Swim' }, actual: { name: 'Nuoto', sportGroup: 'Nuoto', type: 'Swim' }, status: 'partial' }
    ],
    unplanned: [{ name: 'Uscita libera', sportGroup: 'Bici', type: 'Ride' }]
  }
};

const names = (sessions) => ({
  planned: sessions.rows.map((row) => row.planned.name),
  unplanned: sessions.unplanned.map((activity) => activity.name)
});

test('weekly filters separate planned, completed, missed and unplanned sessions', () => {
  assert.deepEqual(names(filterWeekSessions(week)), {
    planned: ['Bici', 'Corsa', 'Nuoto'], unplanned: ['Uscita libera']
  });
  assert.deepEqual(names(filterWeekSessions(week, 'planned')), {
    planned: ['Bici', 'Corsa', 'Nuoto'], unplanned: []
  });
  assert.deepEqual(names(filterWeekSessions(week, 'completed')), {
    planned: ['Bici', 'Nuoto'], unplanned: ['Uscita libera']
  });
  assert.deepEqual(names(filterWeekSessions(week, 'missed')), {
    planned: ['Corsa'], unplanned: []
  });
  assert.deepEqual(names(filterWeekSessions(week, 'unplanned')), {
    planned: [], unplanned: ['Uscita libera']
  });
});

test('weekly sport filter uses available planned, actual and unplanned sport labels', () => {
  assert.deepEqual(weekSportOptions(week), ['Bici', 'Corsa', 'Nuoto']);
  assert.deepEqual(names(filterWeekSessions(week, 'all', 'Bici')), {
    planned: ['Bici'], unplanned: ['Uscita libera']
  });
  assert.deepEqual(names(filterWeekSessions(week, 'completed', 'Nuoto')), {
    planned: ['Nuoto'], unplanned: []
  });
});

test('sport options omit sessions without sport metadata', () => {
  assert.deepEqual(weekSportOptions({ comparison: { rows: [{ planned: { name: 'Sessione' } }], unplanned: [{ name: 'Attività' }] } }), []);
});
