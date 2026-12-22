import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveFailure, moveLines } from './move-words.ts';

const porto = { name: 'Porto', kind: 'project' };
const meridian = { name: 'Meridian', kind: 'project' };
const own = { name: 'Personal', kind: 'personal' };
const none = {
  can_move: true,
  notes_unlinked: 0,
  claims_unlinked: 0,
  entities_unlinked: 0,
  questions: 0,
  decisions: 0,
};

test('a move says who will see it, who stops, and only what stays behind', () => {
  assert.deepEqual(moveLines(none, own, porto), [
    'Everybody in Porto will see it, with its questions, decisions and history.',
  ]);
  assert.deepEqual(moveLines(none, porto, own), [
    'Only you will see it.',
    'People in Porto will no longer see it.',
  ]);
  assert.deepEqual(
    moveLines({ ...none, notes_unlinked: 2, claims_unlinked: 1 }, porto, meridian).slice(2),
    [
      '2 notes stay in Porto and leave the mission.',
      '1 claim stays in Porto and leaves the mission.',
      'Links to those notes are not restored if you move it back.',
    ],
  );
});

test('a failed move says why', () => {
  assert.match(moveFailure(new TypeError('Failed to fetch')), /could not be reached/);
  assert.match(moveFailure({ status: 403, message: 'Read only.' }), /Read only\./);
});
