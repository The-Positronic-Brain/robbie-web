import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  assignableRoles,
  canAdminister,
  defaultDestination,
  isExposedServer,
  normalizeServerUrl,
  passwordProblem,
  resolveDestination,
  signInFailure,
  throttledMessage,
  writableSpaces,
  inviteFailure,
} from './access.ts';

const own = { id: 'me', kind: 'personal', role: 'owner' };
const porto = { id: 'porto', kind: 'project', role: 'editor' };
const home = { id: 'home', kind: 'home', role: 'owner' };
const read = { id: 'read', kind: 'project', role: 'reader' };

test('the private space is the default destination, whatever comes first', () => {
  assert.equal(defaultDestination([porto, own, home]), 'me');
});

test('without a private space, one writable space is taken and several need a choice', () => {
  assert.equal(defaultDestination([read, porto]), 'porto');
  assert.equal(defaultDestination([porto, home]), '');
  assert.equal(defaultDestination([read]), '');
});

test('a space that can only be read is never a destination, not even when chosen', () => {
  assert.deepEqual(writableSpaces([read, porto]), [porto]);
  assert.equal(resolveDestination([own, read], 'read'), 'me');
  assert.equal(resolveDestination([own, porto], 'porto'), 'porto');
  assert.equal(resolveDestination([own, porto], 'gone'), 'me');
});

test('nobody gives or administers a role above their own', () => {
  assert.deepEqual(assignableRoles('admin'), ['guest', 'member', 'admin']);
  assert.equal(canAdminister('admin', 'owner'), false);
  assert.equal(canAdminister('owner', 'owner'), true);
  assert.equal(canAdminister('member', 'guest'), false);
});

test('a password needs twelve characters, counted as characters, typed twice the same', () => {
  assert.match(passwordProblem('short', 'short')!, /at least 12/);
  // Six emoji are twelve UTF-16 units and six characters.
  assert.match(passwordProblem('🙂🙂🙂🙂🙂🙂', '🙂🙂🙂🙂🙂🙂')!, /at least 12/);
  assert.match(passwordProblem('long enough here', 'long enough hera')!, /not the same/);
  assert.equal(passwordProblem('long enough here', 'long enough here'), null);
});

test('a refused sign-in never says which part was wrong', () => {
  const refused = signInFailure({ status: 401 }, 'password');
  assert.equal(refused, 'That username or password is not correct.');
  assert.equal(signInFailure({ status: 403 }, 'password'), refused);
});

test('a throttled sign-in says how long to wait', () => {
  assert.match(throttledMessage(900, new Date(2026, 0, 1, 12, 0)), /in about 15 minutes\./);
  assert.match(
    signInFailure({ status: 429, problem: { retry_after_seconds: 30 } }, 'password'),
    /less than a minute/,
  );
});

test('an address without a scheme is http, and http off this machine is flagged', () => {
  assert.equal(normalizeServerUrl(' 192.168.1.20:8080/ '), 'http://192.168.1.20:8080');
  assert.equal(isExposedServer('192.168.1.20:8080'), true);
  assert.equal(isExposedServer('http://127.0.0.1:8080'), false);
  assert.equal(isExposedServer('https://brain.example'), false);
});

test('a failed invitation says what to do about it', () => {
  assert.match(inviteFailure({ status: 404 }), /No account with that username/);
  assert.match(inviteFailure({ status: 409 }), /already in this organization/);
  assert.match(
    inviteFailure({ status: 429, problem: { retry_after_seconds: 600 } }),
    /Too many attempts\. Try again at .+, in about 10 minutes\./,
  );
});
