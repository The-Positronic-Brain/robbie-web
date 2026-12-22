import { test } from 'node:test';
import assert from 'node:assert/strict';
import { acceptRefusal, isRefreshed, rereadAll, rereadWords } from './corrected.ts';

test('a refused accept says to look again', () => {
  assert.match(acceptRefusal(409, 'S')!, /corrected since you saw it/);
  assert.match(acceptRefusal(400, 'S')!, /no longer waiting/);
  assert.equal(acceptRefusal(500, 'S'), null);
  assert.equal(acceptRefusal(undefined, 'S'), null);
});

test('reading again goes on while there is more, and not for ever', async () => {
  let calls = 0;
  const done = await rereadAll(async () => {
    calls += 1;
    return { notes: 2, marked: 1, doubted: 0, more: calls < 3 };
  });
  assert.deepEqual(done, { notes: 6, marked: 3, doubted: 0, more: false });
  calls = 0;
  const endless = await rereadAll(async () => {
    calls += 1;
    return { notes: 0, marked: 0, doubted: 0, more: true };
  });
  assert.deepEqual([calls, endless.more], [20, true]);
});

test('the result is put in words', () => {
  assert.equal(
    rereadWords({ notes: 1, marked: 0, doubted: 2, more: true }),
    '1 note queued to be read again. 2 accepted claims put in doubt. More remain; run it again later.',
  );
});

test('marking a proposal is not the new reading', () => {
  assert.equal(isRefreshed('claim.source_marked'), false);
  assert.equal(isRefreshed('claim.proposed'), true);
});
