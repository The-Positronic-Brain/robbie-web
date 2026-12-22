import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RobbieClient } from '@robbie-brain/sdk';
import { deleteNote, noteDeletion, rememberTransport } from './deletion-api.ts';
import { asHeard, deletionLines, doubtWords, failureWords } from './note-deletion.ts';

const none = { can_delete: true, claims_deleted: 0, claims_flagged: 0, missions: 0 };

test('the body says what is erased and only the consequences that apply', () => {
  assert.deepEqual(deletionLines(none, { audio: false, organization: null }), [
    'Its text is erased for good.',
  ]);
  assert.deepEqual(
    deletionLines(
      { ...none, claims_deleted: 1, claims_flagged: 3, missions: 2 },
      { audio: true, organization: 'Meridian' },
    ),
    [
      'Its recording and text are erased for good, for everybody in Meridian.',
      '1 claim that came only from it is deleted too.',
      '3 claims with other sources stay, marked for you to check.',
      'It is removed from 2 missions.',
    ],
  );
});

test('a deletion is heard as a change to notes and to claims, under any of its names', () => {
  for (const eventType of ['capture.deleted', 'evidence.deleted', 'note.erased']) {
    assert.deepEqual(
      asHeard({ eventType }).map((c) => c.eventType),
      ['capture.deleted', 'claim.deleted'],
    );
  }
  assert.deepEqual(asHeard({ eventType: 'evidence.renamed' }), [{ eventType: 'capture.renamed' }]);
  for (const eventType of ['mission.moved_away', 'mission.moved', 'mission.arrived']) {
    assert.deepEqual(asHeard({ eventType }), [{ eventType: 'mission.moved' }]);
  }
  assert.deepEqual(asHeard({ eventType: 'capture.created' }), [{ eventType: 'capture.created' }]);
});

test('a reason code for a deleted source is put into words, a sentence is left alone', () => {
  assert.equal(doubtWords('source_deleted'), 'One of its sources was deleted.');
  const sentence = 'A source it cites was corrected.';
  assert.equal(doubtWords(sentence), sentence);
});

test('a failure says whether the server refused or was not reached', () => {
  assert.match(failureWords({ status: 403 }), /not yours/);
  assert.match(failureWords(new TypeError('Failed to fetch')), /could not be reached/);
});

test('the fallback calls send the session headers through the client’s transport', async () => {
  const sent: [string, RequestInit][] = [];
  const client = rememberTransport(
    { baseUrl: 'http://brain.test', token: 't-1', organizationId: 'org-1' } as RobbieClient,
    async (url, init) => {
      sent.push([String(url), init!]);
      return init!.method === 'DELETE'
        ? new Response('{"title":"Refused","status":403}', { status: 403 })
        : new Response(JSON.stringify(none));
    },
  );
  assert.deepEqual(await noteDeletion(client, 'e-1'), none);
  await assert.rejects(deleteNote(client, 'e-1'), { status: 403 });
  assert.deepEqual(
    sent.map(([url, init]) => [init.method, url]),
    [
      ['GET', 'http://brain.test/v1/evidence/e-1/deletion'],
      ['DELETE', 'http://brain.test/v1/evidence/e-1'],
    ],
  );
  assert.deepEqual(sent[0]![1].headers, {
    authorization: 'Bearer t-1',
    'x-robbie-organization': 'org-1',
  });
});
