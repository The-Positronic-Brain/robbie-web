import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dayLabel,
  eventWords,
  groupByDay,
  homeHeadline,
  homeSummary,
  missionMoves,
  needWords,
  noteStage,
} from './home.ts';

test('needs are ordered by urgency, not by size, and zeros are left out', () => {
  const summary = homeSummary({
    'failed-notes': 1,
    unread: 9,
    proposals: 4,
    questions: 0,
    'in-doubt': 1,
  });
  assert.deepEqual(
    summary.needs.map((need) => need.kind),
    ['in-doubt', 'proposals', 'unread', 'failed-notes'],
  );
  assert.equal(summary.total, 15);
  assert.equal(summary.allClear, false);
  assert.equal(homeHeadline(summary), '15 things need you.');
});

test('a source that could not be read is unknown, never zero', () => {
  const summary = homeSummary({ 'in-doubt': null, proposals: null, unread: 0 });
  assert.deepEqual(summary.needs, []);
  assert.deepEqual(summary.unknown, ['in-doubt', 'proposals']);
  assert.equal(summary.allClear, false);
  // Not "All caught up": that would be a claim about a queue nobody read.
  assert.equal(homeHeadline(summary), 'Your notes, and what came of them.');
});

test('all caught up only when every source answered with nothing', () => {
  const summary = homeSummary({ 'in-doubt': 0, proposals: 0, questions: 0, unread: 0 });
  assert.equal(summary.allClear, true);
  assert.equal(homeHeadline(summary), 'All caught up.');
  assert.equal(homeHeadline(homeSummary({ proposals: 1 })), '1 thing needs you.');
});

test('needs are worded for one and for many', () => {
  assert.equal(needWords('in-doubt', 1), 'claim in doubt');
  assert.equal(needWords('in-doubt', 2), 'claims in doubt');
  assert.equal(needWords('proposals', 1), 'proposal to review');
  assert.equal(needWords('questions', 3), 'open questions');
  assert.equal(needWords('failed-notes', 1), 'note failed to transcribe');
});

test('a note stage follows its ingest state', () => {
  assert.equal(noteStage('received'), 'waiting');
  assert.equal(noteStage('stored'), 'waiting');
  assert.equal(noteStage('parsed'), 'transcribing');
  assert.equal(noteStage('segmented'), 'ready');
  assert.equal(noteStage('available'), 'ready');
  assert.equal(noteStage('failed'), 'failed');
});

test('mission moves mirror the server lifecycle and say which need a reason', () => {
  assert.deepEqual(
    missionMoves('draft').map((m) => m.to),
    ['active', 'abandoned'],
  );
  assert.equal(missionMoves('draft')[0]!.label, 'Start');
  const fromActive = missionMoves('active');
  assert.deepEqual(
    fromActive.map((m) => [m.to, m.reason]),
    [
      ['review', false],
      ['done', true],
      ['blocked', true],
      ['abandoned', true],
    ],
  );
  assert.equal(missionMoves('blocked')[0]!.label, 'Unblock');
  assert.equal(missionMoves('done')[0]!.label, 'Reopen');
  assert.deepEqual(missionMoves('nonsense'), []);
});

test('journal events read as words', () => {
  assert.equal(eventWords('claim.accepted'), 'Claim accepted');
  assert.equal(eventWords('mission.entities_changed'), 'What the mission is about changed');
  assert.equal(eventWords('claim.flagged_for_review'), 'Claim flagged for review');
  assert.equal(eventWords('open_loop.answered'), 'Open loop answered');
  assert.equal(eventWords('mission'), 'Mission');
});

test('items group under the day they happened, newest first', () => {
  const now = new Date(2026, 11, 21, 15, 0);
  const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
  const groups = groupByDay(
    [{ t: at(21, 9) }, { t: at(21, 8) }, { t: at(20, 22) }, { t: 'not a date' }],
    (item) => item.t,
    now,
  );
  assert.deepEqual(
    groups.map(([label, items]) => [label, items.length]),
    [
      ['Today', 2],
      ['Yesterday', 1],
      ['Undated', 1],
    ],
  );
  assert.equal(dayLabel(at(21, 1), now), 'Today');
});
