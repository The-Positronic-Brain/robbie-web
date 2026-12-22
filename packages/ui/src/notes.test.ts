import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isMissingRoute,
  olderThanPage,
  previewWords,
  readSuggestions,
  reasonWords,
} from './notes.ts';

const item = (id: string, at = '2026-12-01') => ({ evidence_id: id, created_at: at });
const page = (next_cursor: string | null, ...items: unknown[]) => ({ items, next_cursor }) as never;

test('empty pages are followed until the cursor is null', async () => {
  const pages = [page('a'), page('b'), page(null, item('e'))];
  const asked: (string | undefined)[] = [];
  const found = await readSuggestions(['s'], async (_ids, cursor) => {
    asked.push(cursor);
    return pages[asked.length - 1]!;
  });
  assert.deepEqual(asked, [undefined, 'a', 'b']);
  assert.equal(found.items.length, 1);
  assert.equal(found.more, false);
});

test('a cursor that repeats does not loop for ever', async () => {
  let reads = 0;
  await readSuggestions(['s'], async () => {
    reads += 1;
    return page('same');
  });
  assert.equal(reads, 2);
});

test('spaces go ten at a time, each batch with its own cursor', async () => {
  const spaces = Array.from({ length: 23 }, (_, i) => `s${i}`);
  const asked: string[] = [];
  const found = await readSuggestions(spaces, async (ids, cursor) => {
    asked.push(`${ids[0]}+${ids.length} ${cursor ?? '-'}`);
    if (ids[0] === 's0' && !cursor) return page('next', item('old', '2026-01-01'));
    return page(null, item(`${ids[0]}${cursor ?? ''}`, '2026-12-01'));
  });
  assert.deepEqual(asked, ['s0+10 -', 's10+10 -', 's20+3 -', 's0+10 next']);
  assert.equal(found.items.length, 4);
  assert.equal(found.items.at(-1)!.evidence_id, 'old');
});

test('a count stops at its bound and says there is more', async () => {
  let reads = 0;
  const endless = async () => page(`c${++reads}`, item(`n${reads}`));
  const enough = await readSuggestions(['s'], endless, { enough: 3 });
  assert.deepEqual([enough.items.length, enough.more, reads], [3, true, 3]);
  reads = 0;
  const bounded = await readSuggestions(['s'], async () => page(`c${++reads}`), { requests: 5 });
  assert.deepEqual([bounded.items.length, bounded.more, reads], [0, true, 5]);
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

test('reading the newest page again loses no older row, and drops a removed one', () => {
  const row = (id: string, day: number) => ({ id, captured_at: `2026-12-0${day}T10:00:00Z` });
  const loaded = [row('d', 4), row('c', 3), row('b', 2), row('a', 1)];
  // A new note pushes "c" off the page of two.
  assert.deepEqual(olderThanPage(loaded, [row('e', 5), row('d', 4)], true), loaded.slice(1));
  // "c" was removed: the page reaches past where it was.
  assert.deepEqual(olderThanPage(loaded, [row('d', 4), row('b', 2)], true), [row('a', 1)]);
  assert.equal(olderThanPage(loaded, [row('d', 4)], false), null);
  assert.equal(olderThanPage(loaded, [row('g', 7), row('f', 6)], true), null);
});
