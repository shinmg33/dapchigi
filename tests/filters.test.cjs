const { test } = require('node:test');
const assert = require('node:assert/strict');
const { matchesYear } = require('../filters.js');

test('since includes cutoff and newer years, excludes older/unknown', () => {
  const items = [2023, 2024, 2025, 2026, null, undefined].map(year => ({ year }));
  assert.deepEqual(items.filter(i => matchesYear(i, '2024', 'since')).map(i => i.year), [2024, 2025, 2026]);
});
test('exact mode preserves the old single-year behavior', () => {
  assert.equal(matchesYear({ year: 2025 }, '2024', 'exact'), false);
  assert.equal(matchesYear({ year: 2024 }, '2024', 'exact'), true);
});
test('unrestricted includes missing years; restricted rejects invalid data', () => {
  assert.equal(matchesYear({ year: null }, ''), true);
  assert.equal(matchesYear({ year: 2025 }, 'not a year'), false);
  assert.equal(matchesYear({ year: '2025' }, '2024'), false);
});
test('year cutoff composes with subject, grade, search and status conditions', () => {
  const items = [
    {year: 2024, grade: 3, wrong: true, stem: '눈'},
    {year: 2025, grade: 4, wrong: true, stem: '눈'},
    {year: 2023, grade: 3, wrong: true, stem: '눈'},
    {year: 2025, grade: 3, wrong: false, stem: '눈'},
  ];
  assert.equal(items.filter(i => matchesYear(i, 2024) && i.grade === 3 && i.wrong && i.stem.includes('눈')).length, 1);
});
