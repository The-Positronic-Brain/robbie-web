import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eachSuggestionPage, isMissingRoute, previewWords, reasonWords } from './notes.ts';

test('empty pages are followed until the cursor is null', async () => {
  const pages = [
    { items: [], next_cursor: 'a' },
    { items: [], next_cursor: 'b' },
    { items: [{ evidence_id: 'e' }], next_cursor: null },
  ];
  const asked: (string | undefined)[] = [];
  const found: unknown[] = [];
  await eachSuggestionPage(
    async (cursor) => {
      asked.push(cursor);
      return pages[asked.length - 1] as never;
    },
    (items) => found.push(...items),
  );
  assert.deepEqual(asked, [undefined, 'a', 'b']);
  assert.equal(found.length, 1);
});

test('a cursor that repeats does not loop for ever', async () => {
  let reads = 0;
  await eachSuggestionPage(
    async () => {
      reads += 1;
      return { items: [], next_cursor: 'same' };
    },
    () => {},
  );
  assert.equal(reads, 2);
});

test('each reason is put in words that can be checked', () => {
  const base = { terms: ['Porto'], entity: null, claim: null };
  assert.match(reasonWords({ ...base, kind: 'name' }), /says “Porto”/);
  assert.match(reasonWords({ ...base, kind: 'wording' }), /shares the words “Porto”/);
  assert.match(
    reasonWords({ ...base, kind: 'entity', entity: { id: 'e', name: 'Halcyon' } }),
    /names Halcyon/,
  );
  assert.match(
    reasonWords({ ...base, kind: 'topic', claim: { id: 'c', statement: 'It ships' } }),
    /The claim: “It ships”/,
  );
});

test('only a 404 means an older server, and no preview is not an empty note', () => {
  assert.equal(isMissingRoute({ status: 404 }), true);
  assert.equal(isMissingRoute({ status: 500 }), false);
  assert.equal(previewWords(null, 'stored'), 'Still being processed');
  assert.equal(previewWords(null, 'indexed'), '');
});
