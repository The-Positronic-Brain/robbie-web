import { expect, test, type Page } from '@playwright/test';
import { CHANGESET, FOLDERS, stubScript } from './bridge-stub';

/** What the desktop window has to hold to when the person at it changes, or cannot leave. */

// A synthetic microphone, for the upload that outlives the person who began it.
test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(stubScript({ folders: FOLDERS, changeset: CHANGESET }));
});

interface Sent {
  command: string;
  args: { session?: number; path?: string };
}

const calls = (page: Page) =>
  page.evaluate(() => (window as unknown as { __BRIDGE_CALLS__: Sent[] }).__BRIDGE_CALLS__);

const signOut = async (page: Page) => {
  await page.getByRole('button', { name: /^Account:/ }).click();
  await page.locator('#account-menu').getByText('Sign out').click();
};

test('an upload stays with the session that began it', async ({ page }) => {
  // The server is slow to open the upload, and the person leaves while it does.
  await page.addInitScript(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'brain_request' && args.path === '/v1/uploads') {
        invoke(command, args).catch(() => {});
        return new Promise((resolve) => {
          window.__OPEN_UPLOAD__ = () => resolve({ status: 201, body: JSON.stringify({
            upload_id: 'up-1', space_id: 'space-1', status: 'open', byte_size: 4,
            received_bytes: 0, max_chunk_bytes: 1048576, evidence_id: null,
          }) });
        });
      }
      return invoke(command, args);
    };
  `);
  await page.goto('/');
  await page.getByRole('button', { name: 'Record a voice note' }).click();
  await expect(page.getByRole('button', { name: 'Stop and save the recording' })).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Stop and save the recording' }).click();
  await page.waitForFunction(() => '__OPEN_UPLOAD__' in window);

  await signOut(page);
  await page.getByLabel('Server address').fill('127.0.0.1:8080');
  await page.getByLabel('Username').fill('lucia');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { __OPEN_UPLOAD__: () => void }).__OPEN_UPLOAD__(),
  );

  await expect
    .poll(async () => (await calls(page)).filter((c) => c.command === 'brain_upload_chunk').length)
    .toBeGreaterThan(0);
  const all = await calls(page);
  // The chunk names the first session, which Rust no longer has: it is refused there.
  for (const chunk of all.filter((c) => c.command === 'brain_upload_chunk')) {
    expect(chunk.args.session).toBe(1);
  }
  // The new person's own requests name the new one, so the two cannot be confused.
  expect(all.some((c) => c.command === 'brain_request' && c.args.session === 2)).toBe(true);
});

test('a saved sign-in that stays on disk is not reported as signed out', async ({ page }) => {
  await page.addInitScript(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) =>
      command === 'session_sign_out'
        ? Promise.resolve({ stored_removed: false, server_unreachable: true, session_ended: false })
        : invoke(command, args);
  `);
  await page.goto('/');
  await signOut(page);
  await expect(page.getByText(/Sign-out is not complete/)).toContainText(
    'Restarting the app may sign you back in.',
  );
  await expect(page.getByText(/Signed out on this device/)).toHaveCount(0);
});

test('folders from before accounts are counted and not named', async ({ page }) => {
  await page.addInitScript(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) =>
      command === 'vault_list'
        ? Promise.resolve({ folders: [], to_authorise_again: 2 })
        : invoke(command, args);
  `);
  await page.goto('/#/bridge');
  await expect(
    page.getByText('2 folders authorised before accounts are switched off.'),
  ).toBeVisible();
  await expect(page.locator('.folder')).toHaveCount(0);
});

test('the same account on another server gets none of the drafts', async ({ page }) => {
  // The saved session is refused when the note is sent.
  await page.addInitScript(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) =>
      command === 'brain_request' && args.path === '/v1/captures'
        ? Promise.resolve({ status: 401, body: JSON.stringify({ title: 'Unauthenticated', status: 401 }) })
        : invoke(command, args);
  `);
  await page.goto('/');
  const draft = page.getByRole('textbox', { name: /note/i }).first();
  await draft.fill('Call the printer about Porto');
  await page.getByRole('button', { name: 'Save note' }).click();

  await page.getByLabel('Server address').fill('127.0.0.1:9999');
  await page.getByLabel('Username').fill('lucia');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await expect(draft).toHaveValue('');
});

test('the change stream stops with the last listener, not before', async ({ page }) => {
  const stops = async () => (await calls(page)).filter((c) => c.command === 'realtime_stop').length;
  await page.goto('/');
  const main = page.getByRole('navigation', { name: 'Main' });
  await main.getByRole('link', { name: 'Review' }).click();
  await expect(page.getByRole('heading', { name: 'Review', level: 1 })).toBeVisible();
  const before = await stops();
  // Review listens too; leaving it takes one listener away and others remain.
  await main.getByRole('link', { name: 'Home' }).click();
  await page.waitForTimeout(300);
  expect(await stops()).toBe(before);
  await signOut(page);
  await expect.poll(stops).toBe(before + 1);
});

test('the pairing QR points at the configured server, never at the app’s own page', async ({
  page,
}) => {
  await page.addInitScript(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__SERVER__ = 'http://127.0.0.1:8080';
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'session_status') {
        return invoke(command, args).then((status) => ({
          ...status, base_url: localStorage.getItem('test.server') ?? window.__SERVER__,
        }));
      }
      if (command === 'brain_request' && args.path === '/v1/devices') {
        return Promise.resolve({ status: 200, body: '{"items":[]}' });
      }
      if (command === 'brain_request' && args.path === '/v1/devices/enrollments') {
        return Promise.resolve({ status: 201, body: JSON.stringify({
          code: 'PAIR-1234', expires_at: '2026-12-22T10:00:00Z',
        }) });
      }
      return invoke(command, args);
    };
  `);
  await page.goto('/#/account');
  await page.getByRole('button', { name: 'Pair a device' }).click();
  await expect(page.getByText(/your phone cannot reach that address/)).toBeVisible();
  await expect(page.getByRole('img', { name: /QR code/ })).toHaveCount(0);

  await page.evaluate(() => localStorage.setItem('test.server', 'http://192.168.1.20:8080'));
  await page.reload();
  await page.getByRole('button', { name: 'Pair a device' }).click();
  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible();
  await expect(page.getByText('http://192.168.1.20:8080')).toBeVisible();
});

test('a note is deleted through the bridge', async ({ page }) => {
  await page.addInitScript(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    const answer = (body) => Promise.resolve({ status: 200, body: JSON.stringify(body) });
    let gone = false;
    const note = {
      id: 'ev-1', space_id: 'space-1', kind: 'text', source_type: 'user', title: 'Porto call',
      title_is_auto: false, preview: 'Ask Lucia', captured_at: '2026-12-01T10:00:00Z',
      created_at: '2026-12-01T10:00:00Z', ingest_state: 'indexed', duration_ms: null,
      mission_id: null, transcript_edited_at: null,
      claims: { proposed: 0, accepted: 0, in_doubt: 0 },
    };
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command !== 'brain_request') return invoke(command, args);
      const path = args.path.split('?')[0];
      if (args.method === 'PATCH') {
        invoke(command, args).catch(() => {});
        if (path !== '/v1/evidence/ev-1') {
          return Promise.resolve({ status: 404, body: JSON.stringify({ status: 404 }) });
        }
        note.title = JSON.parse(args.body).title;
        return answer({ title: note.title, title_is_auto: false });
      }
      if (args.method === 'DELETE' && path === '/v1/evidence/ev-1') {
        invoke(command, args).catch(() => {});
        gone = true;
        return answer({ claims_deleted: 0, claims_flagged: 0 });
      }
      if (path === '/v1/evidence/ev-1/deletion')
        return answer({ can_delete: true, claims_deleted: 0, claims_flagged: 0, missions: 0 });
      if (path === '/v1/notes/ev-1' && !gone)
        return answer({ ...note, segments: [], unprocessed_text: null });
      if (path === '/v1/notes')
        return answer({ items: gone ? [] : [note], next_cursor: null, total: gone ? 0 : 1 });
      return invoke(command, args);
    };
  `);
  await page.goto('/');
  await page.getByRole('link', { name: 'Notes', exact: true }).click();
  await page.locator('.noterow', { hasText: 'Porto call' }).click();
  await page.getByRole('button', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Printer quote');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Printer quote');
  await page.getByRole('button', { name: 'Delete note' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Note deleted' })).toBeVisible();
  await expect(page.getByText('No notes yet')).toBeVisible();
  const sent = (await calls(page)) as unknown as { args: { method?: string; path?: string } }[];
  expect(sent.some((c) => c.args.method === 'DELETE' && c.args.path === '/v1/evidence/ev-1')).toBe(
    true,
  );
});

test('a mission is moved through the bridge', async ({ page }) => {
  await page.addInitScript(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    const answer = (body) => Promise.resolve({ status: 200, body: JSON.stringify(body) });
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command !== 'brain_request') return invoke(command, args);
      const path = args.path.split('?')[0];
      if (path === '/v1/me') {
        return invoke(command, args).then((reply) => {
          const me = JSON.parse(reply.body);
          me.spaces[1].role = 'owner';
          return { status: 200, body: JSON.stringify(me) };
        });
      }
      if (path === '/v1/missions/mission-1/move') {
        invoke(command, args).catch(() => {});
        if (args.method === 'POST') return answer({ space_id: 'space-2', version: 2 });
        return answer({
          can_move: true, notes_unlinked: 0, claims_unlinked: 0, entities_unlinked: 0,
          questions: 0, decisions: 0,
        });
      }
      return invoke(command, args);
    };
  `);
  await page.goto('/#/missions/mission-1');
  await page.getByRole('button', { name: 'Move to another organization' }).click();
  const asked = page.getByRole('dialog', { name: 'Move this mission' });
  await asked.getByRole('radio', { name: /Research/ }).check();
  await asked.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Moved to Research.' })).toBeVisible();
  const sent = (await calls(page)) as unknown as { args: { method?: string; path?: string } }[];
  expect(
    sent.some((c) => c.args.method === 'POST' && c.args.path === '/v1/missions/mission-1/move'),
  ).toBe(true);
});
