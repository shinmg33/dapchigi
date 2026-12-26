'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const groups = require('../subject-groups.js');

test('an exam added to an earlier group member preserves old display numbers and deep links', () => {
  for (const [group, first, second] of [
    ['path_cheonan','path_cheonan1','path_cheonan2'],
    ['lm','lm2','lm3']
  ]) {
    const old = [{id:first,items:[{no:'pdf-0001'}]}, {id:second,items:[{no:'pdf-0002'}]}];
    const updated = structuredClone(old);
    updated[0].items.push({no:'new-exam-7',printedNumber:'7',displayNo:'7',intakeKind:'single'});
    const original = groups.group(old).find(s => s.id === group);
    const views = groups.group(updated), next = views.find(s => s.id === group);
    assert.deepEqual(next.items.slice(0,2),original.items);
    assert.equal(next.items[2].displayNo,'7');
    for (const q of next.items) {
      assert.equal(groups.find(views,group,groups.cursor(q,group)),q);
    }
  }
});
