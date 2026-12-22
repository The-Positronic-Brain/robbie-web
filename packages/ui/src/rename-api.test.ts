import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RobbieClient } from '@robbie-brain/sdk';
import { rememberTransport } from './deletion-api.ts';
import { canRename, givenName, renameNote } from './rename-api.ts';

const client = (answer: () => Response, sent: [string, RequestInit][] = []) =>
  rememberTransport(
    { baseUrl: 'http://brain.test', organizationId: 'org-1' } as RobbieClient,
    async (url, init) => {
      sent.push([String(url), init!]);
      return answer();
    },
  );

test('a name is trimmed, without control characters, and blank means none', () => {
  assert.equal(givenName('  Porto\ncall\t'), 'Porto call');
  assert.equal(givenName('   '), null);
});

test('renaming sends the name as JSON', async () => {
  const sent: [string, RequestInit][] = [];
  const renamed = { title: 'Porto', title_is_auto: false };
  const to = client(() => new Response(JSON.stringify(renamed)), sent);
  assert.deepEqual(await renameNote(to, 'e-1', ' Porto '), renamed);
  assert.equal(sent[0]![0], 'http://brain.test/v1/evidence/e-1');
  assert.equal(sent[0]![1].method, 'PATCH');
  assert.equal(sent[0]![1].body, '{"title":"Porto"}');
});

test('only a missing route means the server cannot rename', async () => {
  const answering = (status: number, body: object) =>
    canRename(client(() => new Response(JSON.stringify(body), { status })));
  assert.equal(
    await answering(404, { statusCode: 404, message: 'Route PATCH:/x not found' }),
    false,
  );
  assert.equal(await answering(404, { status: 404, title: 'Not Found' }), true);
  assert.equal(await answering(503, { status: 503, title: 'Busy' }), true);
});
