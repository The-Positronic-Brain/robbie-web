import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BATCH,
  batches,
  noNameWords,
  proposalNote,
  quote,
  readableStatement,
  renameSegments,
  storedSpeaker,
  toneByLabel,
  unnamedVoices,
  voiceName,
  voicesOf,
  voicesPath,
} from './voices.ts';

const line = (id: string, speaker: string | null, content = id, more = {}) => ({
  id,
  speaker,
  content,
  start_ms: 0,
  end_ms: 1,
  edited_at: null as string | null,
  original_speaker: null as string | null,
  ...more,
});

test('only a diarizer label is rewritten for reading', () => {
  assert.equal(voiceName('speaker_1'), 'Voice 1');
  assert.equal(voiceName('speaker_10'), 'Voice 10');
  for (const typed of ['Ines', 'speaker_', 'speaker_1b', 'my speaker_1', 'Speaker_1']) {
    assert.equal(voiceName(typed), typed);
  }
});

test('statements show whole-word labels as voices', () => {
  assert.equal(
    readableStatement('speaker_1 tells speaker_10, not xspeaker_2 or speaker_3x.'),
    'Voice 1 tells Voice 10, not xspeaker_2 or speaker_3x.',
  );
});

test('unnamed voices of a statement, each once', () => {
  assert.deepEqual(unnamedVoices('speaker_2 and Voice 1 agree; Voice 2 signs.'), [
    'Voice 2',
    'Voice 1',
  ]);
  assert.deepEqual(unnamedVoices('Ines has the Voice 1st draft'), []);
  assert.equal(noNameWords(['Voice 1']), 'Voice 1 has no name yet.');
  assert.equal(noNameWords(['Voice 1', 'Voice 2']), 'Voice 1 and Voice 2 have no name yet.');
  assert.equal(
    noNameWords(['Voice 1', 'Voice 2', 'Voice 3']),
    'Voice 1, Voice 2 and Voice 3 have no name yet.',
  );
});

test('one row per voice, in order of appearance, with its longest line', () => {
  const lines = [
    line('a', 'speaker_2', 'Short'),
    line('b', null, 'No voice at all'),
    line('c', 'Ines', 'Hello'),
    line('d', 'speaker_2', 'A much longer thing'),
  ];
  assert.deepEqual(
    voicesOf(lines).map((v) => [v.label, v.name, v.unnamed, v.longest.id]),
    [
      ['speaker_2', 'Voice 2', true, 'd'],
      ['Ines', 'Ines', false, 'c'],
    ],
  );
});

test('a quote is cut at a word, never long', () => {
  assert.equal(quote('Brief'), 'Brief');
  const cut = quote('word '.repeat(60));
  assert.ok(cut.length <= 91 && cut.endsWith('word…'));
});

test('a correction carries every line of each changed voice, and no words', () => {
  const lines = [
    line('a', 'speaker_1'),
    line('b', 'speaker_2'),
    line('c', 'speaker_1'),
    line('d', 'Ines'),
    line('e', 'speaker_3'),
  ];
  assert.deepEqual(renameSegments(lines, { speaker_1: '  Lucia ', speaker_2: ' ', Ines: 'Ines' }), [
    { id: 'a', speaker: 'Lucia' },
    { id: 'c', speaker: 'Lucia' },
  ]);
  // Two voices, one person.
  assert.equal(renameSegments(lines, { speaker_1: 'Lucia', speaker_2: 'Lucia' }).length, 3);
  assert.equal(renameSegments(lines, { speaker_1: 'x'.repeat(120) })[0]!.speaker.length, 100);
  // Typing another voice's shown name means that voice, not a person called "Voice 2".
  assert.equal(renameSegments(lines, { speaker_1: 'Voice 2' })[0]!.speaker, 'speaker_2');
  assert.deepEqual(renameSegments(lines, { speaker_1: 'Voice 1' }), []);
});

test('a shown name goes back to the stored label', () => {
  assert.equal(storedSpeaker('Voice 1', ['speaker_1', 'Ines']), 'speaker_1');
  assert.equal(storedSpeaker('Voice 7', ['speaker_1']), 'Voice 7');
  assert.equal(storedSpeaker('Ines', ['speaker_1']), 'Ines');
});

test('at most 500 lines in a request', () => {
  const many = Array.from({ length: BATCH * 2 + 1 }, (_, i) => i);
  assert.deepEqual(
    batches(many).map((b) => b.length),
    [500, 500, 1],
  );
  assert.deepEqual(batches([]), []);
});

test('a voice keeps its colour after it is named', () => {
  const before = [line('a', 'speaker_1'), line('b', 'speaker_2'), line('c', 'speaker_3')];
  assert.deepEqual([...toneByLabel(before).values()], [1, 2, 3]);
  const named = (id: string, speaker: string, original: string) =>
    line(id, speaker, id, { edited_at: 'now', original_speaker: original });
  const after = [
    named('a', 'Ines', 'speaker_1'),
    named('b', 'Ines', 'speaker_2'),
    line('c', 'speaker_3'),
  ];
  assert.equal(toneByLabel(after).get('Ines'), 1);
  assert.equal(toneByLabel(after).get('speaker_3'), 3);
  // One line moved by hand does not recolour the voice it moved to.
  const moved = [
    named('a', 'speaker_2', 'speaker_1'),
    line('b', 'speaker_2'),
    line('c', 'speaker_2'),
  ];
  assert.equal(toneByLabel(moved).get('speaker_2'), 2);
});

test('the way to a note with the naming open', () => {
  assert.equal(voicesPath('n 1'), '/voice?open=n%201&voices=name');
});

test('the note a proposal came from, when the server says', () => {
  assert.equal(proposalNote({ evidence_id: 'e-1' }), 'e-1');
  for (const claim of [{}, { evidence_id: null }, { evidence_id: '' }, { evidence_id: 7 }]) {
    assert.equal(proposalNote(claim), undefined);
  }
});
