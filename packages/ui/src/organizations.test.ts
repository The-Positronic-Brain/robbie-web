import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  ALL,
  ORGANIZATION_COLOURS,
  colourSlot,
  graphScope,
  orderSpaces,
  draftWords,
} from './organizations.ts';
import { DARK_ORGANIZATIONS, LIGHT_ORGANIZATIONS, PERSONAL_HUES } from './graph/theme.ts';

const space = (id: string, created_at: string, kind = 'project') => ({
  id,
  name: id,
  kind,
  created_at,
});
const spaces = [
  space('b', '2026-02-01'),
  space('mine', '2026-09-01', 'personal'),
  space('c', '2026-01-01'),
  space('a', '2026-02-01'),
];

test('colours go by age and then id, and Personal is neutral', () => {
  assert.deepEqual(
    orderSpaces(spaces).map((s) => s.id),
    ['mine', 'c', 'a', 'b'],
  );
  assert.equal(colourSlot(spaces, 'mine'), null);
  assert.equal(colourSlot(spaces, 'c'), 0);
  assert.equal(colourSlot(spaces, 'b'), 2);
  const many = Array.from({ length: 8 }, (_, i) => space(`s${i}`, `2026-01-0${i + 1}`));
  assert.equal(colourSlot(many, 's6'), 0);
});

test('the graph opens on Personal, then on what was looked at last', () => {
  assert.equal(graphScope(spaces, null), 'mine');
  assert.equal(graphScope(spaces, 'a'), 'a');
  assert.equal(graphScope(spaces, ALL), ALL);
  // Left since, or no longer anything to put together.
  assert.equal(graphScope(spaces, 'gone'), 'mine');
  assert.equal(graphScope([spaces[1]!], ALL), 'mine');
});

test('the stylesheet and the picture use the same organization colours', () => {
  const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');
  for (const [mode, hues, personal] of [
    [0, LIGHT_ORGANIZATIONS, PERSONAL_HUES.light],
    [1, DARK_ORGANIZATIONS, PERSONAL_HUES.dark],
  ] as const) {
    assert.equal(hues.length, ORGANIZATION_COLOURS);
    const declared = (name: string) =>
      [...css.matchAll(new RegExp(`--${name}: (#[0-9a-f]{6});`, 'g'))][mode]?.[1];
    hues.forEach((hue, i) => assert.equal(declared(`org-${i}`), hue));
    assert.equal(declared('org-personal'), personal);
  }
});

test('a draft mission says who will see it', () => {
  assert.equal(
    draftWords({ kind: 'personal', name: 'Personal' }),
    'It starts as a draft. Only you can see it.',
  );
  assert.equal(
    draftWords({ kind: 'project', name: 'Porto' }),
    'It starts as a draft. Everybody in Porto can see it, draft or not.',
  );
  assert.equal(draftWords(null), 'It starts as a draft.');
});
