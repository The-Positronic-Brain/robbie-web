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
