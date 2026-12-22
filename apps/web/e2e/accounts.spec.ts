import { expect, test, type Page } from '@playwright/test';
import { BrainStub } from './brain-stub';

/** What has to hold about accounts, private spaces and what one person can see of another. */

// A synthetic microphone, for the recording that outlives its session.
test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});

const PASSWORD = 'correct horse battery';
let brain: BrainStub;

test.beforeEach(async ({ page }) => {
  brain = new BrainStub();
  await brain.install(page);
  await page.goto('/');
});

async function signIn(page: Page, username: string, password = PASSWORD) {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

const account = (page: Page) => page.getByRole('button', { name: /^Account:/ });
const fromMenu = async (page: Page, name: string) => {
  await account(page).click();
  await page.locator('#account-menu').getByText(name, { exact: true }).click();
};
const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const note = (page: Page) => page.getByRole('textbox', { name: 'Write a note' });
const signInScreen = (page: Page) => page.getByRole('heading', { name: 'Sign in' });

test('signing in says one thing for any refusal, and the token stays out of addresses', async ({
  page,
}) => {
  await signIn(page, 'lucia', 'not the password');
  await expect(page.getByRole('alert')).toHaveText('That username or password is not correct.');
  // What was typed is still there.
  await expect(page.getByLabel('Username')).toHaveValue('lucia');
  await signIn(page, 'nobody');
  await expect(page.getByRole('alert')).toHaveText('That username or password is not correct.');

  await signIn(page, 'lucia');
  await expect(note(page)).toBeVisible();
  expect(brain.calls.every((call) => !call.url.includes('session-'))).toBe(true);
  const stored = await page.evaluate(() => ({
    session: sessionStorage.getItem('robbie.session.v1'),
    local: JSON.stringify(localStorage),
  }));
  expect(stored.session).toContain('session-');
  expect(stored.local).not.toContain('session-');
  expect(stored.session).not.toContain(PASSWORD);
});

test('a throttled sign-in says when to try again', async ({ page }) => {
  brain.throttle = true;
  await signIn(page, 'lucia');
  await expect(page.getByRole('alert')).toContainText(/Try again at .+, in about 10 minutes\./);
});

test('the token paste is folded away and called a developer option', async ({ page }) => {
  await expect(page.getByLabel('Access token')).toBeHidden();
  await page.getByText('Developer option: paste a token').click();
  await expect(page.getByLabel('Access token')).toBeVisible();
});

test('a setup code sets the person’s own password, with clear errors', async ({ page }) => {
  brain.codes.set('ABCD-EFGH-JKLM', 'u-mariana');
  await page.getByRole('button', { name: 'I have a setup code' }).click();
  await page.getByLabel('Setup code').fill('ABCD-EFGH-JKLM');
  const submit = page.getByRole('button', { name: 'Set password and sign in' });
  const first = page.getByLabel('New password', { exact: true });
  const second = page.getByLabel('Repeat the new password');

  await first.fill('too short');
  await second.fill('too short');
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Use at least 12 characters.');
  await first.fill('a long enough one');
  await second.fill('a long enough two');
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('The two passwords are not the same.');
  expect(brain.calledWith('POST', '/v1/auth/setup')).toHaveLength(0);

  await second.fill('a long enough one');
  await submit.click();
  await expect(account(page)).toContainText('Mariana');
});

test('a code that is not valid says to ask for another', async ({ page }) => {
  await page.getByRole('button', { name: 'I have a setup code' }).click();
  await page.getByLabel('Setup code').fill('WRONG-CODE-0000');
  await page.getByLabel('New password', { exact: true }).fill('a long enough one');
  await page.getByLabel('Repeat the new password').fill('a long enough one');
  await page.getByRole('button', { name: 'Set password and sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'That setup code is not valid. Ask for a new one.',
  );
});

test('signing out ends the server session', async ({ page }) => {
  await signIn(page, 'lucia');
  await fromMenu(page, 'Sign out');
  await expect(signInScreen(page)).toBeVisible();
  await expect.poll(() => brain.calledWith('POST', '/v1/auth/logout').length).toBe(1);
  expect(brain.sessions.size).toBe(0);
  expect(await page.evaluate(() => sessionStorage.getItem('robbie.session.v1'))).toBeNull();
});

test('a revoked session hides everything and gives the draft back to the same person', async ({
  page,
}) => {
  await signIn(page, 'lucia');
  await note(page).fill('Call the printer about Porto');
  brain.revokeAll();
  await page.getByRole('button', { name: 'Save note' }).click();

  await expect(signInScreen(page)).toBeVisible();
  await expect(page.getByRole('status').first()).toContainText('Your session ended');
  await expect(note(page)).toBeHidden();
  await expect(page.getByText('Lucia private plan')).toBeHidden();

  await signIn(page, 'lucia');
  await expect(note(page)).toHaveValue('Call the printer about Porto');
});

test('the same account in another organization gets none of the drafts', async ({ page }) => {
  await signIn(page, 'lucia');
  await note(page).fill('Call the printer about Porto');
  brain.revokeAll();
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect(signInScreen(page)).toBeVisible();

  brain.organization = 'org-2';
  await signIn(page, 'lucia');
  await expect(note(page)).toHaveValue('');
});

test('switching people leaves nothing behind', async ({ page }) => {
  await signIn(page, 'lucia');
  await expect(page.getByText('Lucia private plan')).toBeVisible();
  await note(page).fill('Only for Lucia');
  await nav(page).getByRole('link', { name: 'Missions' }).click();
  await nav(page).getByRole('link', { name: 'Home' }).click();
  await note(page).fill('Only for Lucia');
  brain.revokeAll();
  await page.getByRole('button', { name: 'Save note' }).click();

  await signIn(page, 'ines');
  await expect(page.getByText('Ines private plan')).toBeVisible();
  await expect(note(page)).toHaveValue('');
  // Not merely hidden: gone from the document.
  expect(await page.content()).not.toContain('Lucia private plan');
  expect(await page.content()).not.toContain('Only for Lucia');
  expect(new URL(page.url()).pathname).toBe('/');
});

test('somebody who is not an admin never sees People', async ({ page }) => {
  await signIn(page, 'lucia');
  await account(page).click();
  const menu = page.locator('#account-menu');
  await expect(menu.getByText('My account')).toBeVisible();
  await expect(menu.getByText('People', { exact: true })).toHaveCount(0);

  await page.evaluate(() => {
    history.pushState({}, '', '/people');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(note(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'People', exact: true })).toHaveCount(0);
  expect(brain.calls.some((call) => call.path.startsWith('/v1/admin/'))).toBe(false);
});

test('an administrator with no notes is led to People, and a code is shown once', async ({
  page,
}) => {
  brain.missions = [];
  await signIn(page, 'ines');
  await expect(note(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Manage people' }).click();
  await expect(
    page.getByText('You manage accounts. You can’t see anyone’s Personal notes.'),
  ).toBeVisible();

  await page.getByLabel('Name', { exact: true }).fill('Meridian Ruiz');
  await page.getByLabel('Username', { exact: true }).fill('meridian');
  await page.getByRole('button', { name: 'Add person' }).click();

  const card = page.getByRole('region', { name: 'Setup code for Meridian Ruiz' });
  await expect(card).toContainText('SETUP-CODE-0002');
  await expect(card).toContainText('I have a setup code');
  await card.getByRole('button', { name: 'Copy code' }).click();
  await expect(card.getByRole('status')).toHaveText(/Copied|Could not copy/);
  await card.getByRole('button', { name: 'Done, hide the code' }).click();
  await expect(page.getByText('SETUP-CODE-0002')).toHaveCount(0);

  await nav(page).getByRole('link', { name: 'Home' }).click();
  await fromMenu(page, 'People');
  await expect(page.getByRole('listitem', { name: 'Meridian Ruiz' })).toBeVisible();
  await expect(page.getByText('SETUP-CODE-0002')).toHaveCount(0);
});

test('codes, roles and access change only after a confirmation', async ({ page }) => {
  await signIn(page, 'ines');
  await fromMenu(page, 'People');
  const lucia = page.getByRole('listitem', { name: 'Lucia' });
  // Nothing to do to oneself here: the own password is changed under My account.
  await expect(page.getByRole('listitem', { name: 'Ines' }).getByRole('button')).toHaveCount(0);

  await lucia.getByRole('button', { name: 'Disable' }).click();
  const ask = lucia.getByRole('alertdialog');
  await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(ask).toHaveCount(0);
  expect(brain.calledWith('PATCH', '/v1/admin/people/u-lucia')).toHaveLength(0);

  await lucia.getByRole('button', { name: 'Disable' }).click();
  await ask.getByRole('button', { name: 'Disable account' }).click();
  await expect(lucia.getByText('Disabled', { exact: true })).toBeVisible();
  await lucia.getByRole('button', { name: 'Enable' }).click();
  await ask.getByRole('button', { name: 'Enable account' }).click();
  await expect(ask).toHaveCount(0);

  await lucia.getByRole('combobox', { name: 'Role of Lucia' }).selectOption('admin');
  await ask.getByRole('button', { name: 'Change role' }).click();
  await expect
    .poll(() => brain.calledWith('PATCH', '/v1/admin/people/u-lucia').at(-1)?.body)
    .toEqual({ role: 'admin' });

  await lucia.getByRole('button', { name: 'New setup code' }).click();
  await expect(ask).toContainText('signed out everywhere and their devices are unpaired');
  expect(brain.calledWith('POST', '/v1/admin/people/u-lucia/setup-code')).toHaveLength(0);
  await ask.getByRole('button', { name: 'Make the code' }).click();
  await expect(page.getByText(/SETUP-CODE-/)).toBeVisible();
});

test('the destination defaults to the private space and filtering does not move it', async ({
  page,
}) => {
  await signIn(page, 'lucia');
  const destination = page.getByRole('combobox', { name: 'Save to' });
  await expect(destination).toHaveValue('s-lucia');
  // Meridian can only be read, so it is not somewhere to save.
  await expect(destination.getByRole('option')).toHaveText([
    'Personal (only you)',
    'Porto (shared)',
  ]);

  await nav(page).getByRole('link', { name: 'Missions' }).click();
  await expect(page.locator('.spacetag').filter({ hasText: 'Porto' })).toBeVisible();
  await page.getByRole('combobox', { name: 'Showing' }).selectOption('s-porto');
  await expect(page.getByText('Lucia private plan')).toHaveCount(0);
  await expect(page.getByText('Porto launch')).toBeVisible();
  await page.getByRole('button', { name: 'New mission' }).click();
  // A new mission starts in the organization being shown; capture stays where it was.
  const organization = page.getByRole('combobox', { name: 'Organization' });
  await expect(organization).toHaveValue('s-porto');
  await expect(page.getByText('Everybody in Porto can see it, draft or not.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Showing' }).selectOption('');
  await expect(organization).toHaveValue('s-lucia');
  await expect(page.getByText('Only you can see it.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Showing' }).selectOption('s-porto');
  await organization.selectOption('s-lucia');
  await expect(organization).toHaveValue('s-lucia');
  await organization.selectOption('s-porto');
  await page.getByLabel('What is it called?').fill('Porto pilot');
  await page.getByLabel('What are you trying to do?').fill('Ship it.');
  await page.getByRole('button', { name: 'Create mission' }).click();
  await expect.poll(() => brain.calledWith('POST', '/v1/missions').length).toBe(1);
  expect(brain.calledWith('POST', '/v1/missions')[0]!.body!.space_id).toBe('s-porto');

  await nav(page).getByRole('link', { name: 'Home' }).click();
  await note(page).fill('A private thought');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect.poll(() => brain.calledWith('POST', '/v1/captures').length).toBe(1);
  expect(brain.calledWith('POST', '/v1/captures')[0]!.body!.space_id).toBe('s-lucia');

  await nav(page).getByRole('link', { name: 'Text notes' }).click();
  await expect(page.getByRole('combobox', { name: 'Save to' })).toHaveValue('s-lucia');
  await nav(page).getByRole('link', { name: 'Voice notes' }).click();
  await expect(page.getByRole('combobox', { name: 'Save to' })).toHaveValue('s-lucia');
});

test('with no private space and several shared ones, a choice is required', async ({ page }) => {
  brain.spaces = brain.spaces.filter((space) => space.id !== 's-lucia');
  brain.spaces.find((s) => s.id === 's-meridian')!.members['u-lucia'] = 'editor';
  await signIn(page, 'lucia');
  const destination = page.getByRole('combobox', { name: 'Save to' });
  await expect(destination).toHaveValue('');
  await note(page).fill('Where does this go?');
  await expect(page.getByRole('button', { name: 'Save note' })).toBeDisabled();
  await destination.selectOption('s-porto');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect.poll(() => brain.calledWith('POST', '/v1/captures').length).toBe(1);
  expect(brain.calledWith('POST', '/v1/captures')[0]!.body!.space_id).toBe('s-porto');
});

test('an organization: create, invite by username with a warning, change, remove and leave', async ({
  page,
}) => {
  await signIn(page, 'lucia');
  // The installation's own name is nobody's organization and is on no screen.
  await expect(page.getByText('Halcyon', { exact: true })).toHaveCount(0);
  await fromMenu(page, 'Organizations');
  await expect(page.getByRole('heading', { name: 'Organizations', level: 1 })).toBeVisible();
  await expect(page.getByText('Only you', { exact: true })).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(/space/i);

  await expect(page.getByText('Your household, a company, a club.')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Halcyon house');
  await page.getByRole('button', { name: 'Create organization' }).click();
  const house = page.getByRole('region', { name: 'Halcyon house' });
  await expect(house.getByText('People you invite will see everything already')).toBeVisible();

  const username = house.getByLabel('Their username');
  const invite = house.getByRole('button', { name: 'Invite' });
  await username.fill('nobody');
  await invite.click();
  await expect(house.getByRole('alert')).toContainText('No account with that username');
  await expect(username).toHaveValue('nobody');

  brain.throttle = true;
  await username.fill('ines');
  await invite.click();
  await expect(house.getByRole('alert')).toContainText(/Try again at .+, in about 10 minutes\./);
  brain.throttle = false;

  await username.fill(' Ines ');
  await house.getByLabel('They').selectOption('reader');
  await invite.click();
  await expect(house.getByRole('status')).toHaveText('ines is now in Halcyon house.');
  const added = brain.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/members'));
  expect(added.at(-1)!.body).toEqual({ username: 'ines', role: 'reader' });

  const ines = house.getByRole('listitem', { name: 'Ines' });
  const access = ines.getByRole('combobox', { name: 'Access of Ines' });
  await expect(access).toHaveValue('reader');
  await access.selectOption('editor');
  await expect.poll(() => brain.spaces.at(-1)!.members['u-ines']).toBe('editor');
  await ines.getByRole('button', { name: 'Remove' }).click();
  await house.getByRole('alertdialog').getByRole('button', { name: 'Remove' }).click();
  await expect(ines).toHaveCount(0);

  // Somebody who is not an owner can look and leave, not invite.
  const meridian = page.getByRole('region', { name: 'Meridian' });
  await expect(meridian.getByRole('listitem', { name: 'Mariana' })).toBeVisible();
  await expect(meridian.getByRole('button', { name: 'Invite' })).toHaveCount(0);
  await meridian.getByRole('button', { name: 'Leave Meridian' }).click();
  await meridian
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Leave organization' })
    .click();
  await expect(meridian).toHaveCount(0);
});

test('a person changes their password and pairs a device from the account menu', async ({
  page,
}) => {
  await signIn(page, 'lucia');
  await fromMenu(page, 'My account');
  await page.getByLabel('Current password').fill('wrong one');
  await page.getByLabel('New password', { exact: true }).fill('an even longer password');
  await page.getByLabel('Repeat the new password').fill('an even longer password');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('alert')).toHaveText('The current password is not correct.');
  // A wrong current password is not the end of the session.
  await page.getByLabel('Current password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed.')).toBeVisible();

  await fromMenu(page, 'Pair a device');
  await page.getByRole('button', { name: 'Pair a device' }).click();
  await expect(page.getByText('PAIR-1234')).toBeVisible();
});

test('a session ending mid-recording closes the microphone and keeps the audio', async ({
  page,
}) => {
  // A transcribing note makes Home poll, which is how the ending is noticed.
  brain.voiceNotes = [
    {
      id: 'ev-v',
      space_id: 's-lucia',
      title: 'Waiting',
      ingest_state: 'parsed',
      duration_ms: 1000,
      created_at: '2026-12-01T10:00:00Z',
      occurred_at: null,
    },
  ];
  await signIn(page, 'lucia');
  await page.getByRole('button', { name: 'Record a voice note' }).click();
  await expect(page.getByText('Recording', { exact: false }).first()).toBeVisible();
  await page.waitForTimeout(1200);
  brain.revokeAll();
  await expect(signInScreen(page)).toBeVisible({ timeout: 10_000 });
  await signIn(page, 'lucia');
  await expect(page.getByText('A recording has not been saved yet.')).toBeVisible();

  const erase = page.getByRole('button', { name: 'Delete recording' });
  await erase.click();
  const asked = page.getByRole('alertdialog', { name: 'Delete this recording?' });
  await expect(asked).toContainText('It has not been sent.');
  await expect(asked.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(erase).toBeFocused();
  await erase.click();
  await asked.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('A recording has not been saved yet.')).toHaveCount(0);
});

test('a microphone granted after the session ended is closed at once', async ({ page }) => {
  brain.voiceNotes = [
    {
      id: 'ev-v',
      space_id: 's-lucia',
      title: 'Waiting',
      ingest_state: 'parsed',
      duration_ms: 1000,
      created_at: '2026-12-01T10:00:00Z',
      occurred_at: null,
    },
  ];
  await signIn(page, 'lucia');
  // The browser's question is still unanswered when the session ends.
  await page.evaluate(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const w = window as unknown as {
      grant: () => Promise<void>;
      tracks: MediaStreamTrack[];
      started: number;
    };
    w.started = 0;
    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (timeslice) {
      w.started += 1;
      start.call(this, timeslice);
    };
    navigator.mediaDevices.getUserMedia = (constraints) =>
      new Promise((resolve) => {
        w.grant = async () => {
          const stream = await real(constraints);
          w.tracks = stream.getTracks();
          resolve(stream);
        };
      });
  });
  await page.getByRole('button', { name: 'Record a voice note' }).click();
  brain.revokeAll();
  await expect(signInScreen(page)).toBeVisible({ timeout: 10_000 });

  const states = await page.evaluate(async () => {
    const w = window as unknown as { grant: () => Promise<void>; tracks: MediaStreamTrack[] };
    await w.grant();
    await new Promise((resolve) => setTimeout(resolve, 100));
    return w.tracks.map((track) => track.readyState);
  });
  expect(states).toEqual(['ended']);
  // Closed without ever having recorded: nothing was captured behind the sign-in screen.
  expect(await page.evaluate(() => (window as unknown as { started: number }).started)).toBe(0);
  await signIn(page, 'lucia');
  await expect(page.getByRole('button', { name: 'Record a voice note' })).toBeEnabled();
});

for (const [what, replaced, left] of [
  ['takes the code off the clipboard', null, ''],
  ['leaves what was copied since', 'something else', 'something else'],
] as const) {
  test(`hiding a setup code ${what}`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await signIn(page, 'ines');
    await fromMenu(page, 'People');
    await page
      .getByRole('listitem', { name: 'Lucia' })
      .getByRole('button', { name: 'New setup code' })
      .click();
    await page.getByRole('button', { name: 'Make the code' }).click();
    await page.getByRole('button', { name: 'Copy code' }).click();
    await expect(page.getByText('It stays on the clipboard until you press Done.')).toBeVisible();
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    expect(await clipboard()).toMatch(/^SETUP-CODE-/);
    if (replaced) await page.evaluate((text) => navigator.clipboard.writeText(text), replaced);

    await page.getByRole('button', { name: 'Done, hide the code' }).click();
    await expect(page.getByText(/SETUP-CODE-/)).toHaveCount(0);
    expect(await clipboard()).toBe(left);
  });
}

async function copiedCode(page: Page) {
  await signIn(page, 'ines');
  await fromMenu(page, 'People');
  await page
    .getByRole('listitem', { name: 'Lucia' })
    .getByRole('button', { name: /setup code/i })
    .click();
  await page.getByRole('button', { name: 'Make the code' }).click();
  await page.getByRole('button', { name: 'Copy code' }).click();
  await expect(page.getByText('It stays on the clipboard until you press Done.')).toBeVisible();
}

test('leaving People without pressing Done clears the copied code', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await copiedCode(page);
  await nav(page).getByRole('link', { name: 'Home' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('');
});

test('a clipboard that cannot be checked leaves a warning behind', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await copiedCode(page);
  await page.evaluate(() => {
    navigator.clipboard.readText = () => Promise.reject(new Error('not allowed'));
  });
  await nav(page).getByRole('link', { name: 'Home' }).click();
  const warning = page.getByRole('alert').filter({ hasText: 'clipboard' });
  await expect(warning).toContainText('may still be on the clipboard');
  await nav(page).getByRole('link', { name: 'Missions' }).click();
  await expect(warning).toBeVisible();
  await warning.getByRole('button', { name: 'Got it' }).click();
  await expect(warning).toHaveCount(0);
});

test('at phone width the navigation is one bar with a menu', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn(page, 'lucia');
  const toggle = nav(page).getByRole('button', { name: 'Menu, current view: Home' });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(account(page)).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Missions' })).toBeHidden();
  expect((await nav(page).boundingBox())!.height).toBeLessThanOrEqual(64);

  await toggle.focus();
  await page.keyboard.press('Enter');
  await expect(nav(page).getByRole('link', { name: 'Missions' })).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(nav(page).getByRole('link', { name: 'Missions' })).toBeHidden();
  await expect(toggle).toBeFocused();

  await toggle.click();
  await nav(page).getByRole('link', { name: 'Missions' }).click();
  await expect(page.getByRole('heading', { name: 'Missions', exact: true })).toBeVisible();
  await expect(nav(page).getByRole('link', { name: 'Audit' })).toBeHidden();
  await expect(nav(page).getByRole('button', { name: /current view: Missions/ })).toBeVisible();
});

test('at phone width the account menu is reachable and nothing scrolls sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await signIn(page, 'ines');
  for (const target of ['People', 'Organizations', 'My account']) {
    await fromMenu(page, target);
    await expect(page.locator('h1')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, target).toBeLessThanOrEqual(1);
  }
  await fromMenu(page, 'Sign out');
  await expect(signInScreen(page)).toBeVisible();
});

test('a note is saved with whole identifiers over plain HTTP on a home network', async ({
  page,
}) => {
  // What a browser takes away outside a secure context; the test server is on localhost, which
  // counts as one.
  await page.addInitScript(() => {
    delete (Crypto.prototype as { randomUUID?: unknown }).randomUUID;
  });
  await page.reload();
  await signIn(page, 'lucia');
  await note(page).fill('The valve arrives on Friday.');
  await page.getByRole('button', { name: 'Save note' }).click();
  await expect.poll(() => brain.calledWith('POST', '/v1/captures').length).toBe(1);

  const [sent] = brain.calledWith('POST', '/v1/captures');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const body = sent!.body as { client_command_id: string; device_id: string };
  expect(body.client_command_id).toMatch(uuid);
  expect(body.device_id).toMatch(uuid);
});

const voices = (page: Page) => page.getByRole('switch', { name: 'Several people speaking' });
const record = (page: Page) => page.getByRole('button', { name: 'Record a voice note' });
const stop = (page: Page) => page.getByRole('button', { name: 'Stop and save the recording' });
const rename = (page: Page) => page.getByRole('dialog', { name: 'Name this note' });

test('voices are chosen before or during a recording, and go back to one after it', async ({
  page,
}) => {
  await signIn(page, 'lucia');
  await expect(voices(page)).toHaveAttribute('aria-checked', 'false');
  await expect(voices(page)).toContainText('One voice');
  await record(page).click();
  const name = page.getByRole('textbox', { name: 'Name (optional)' });
  await expect(name).not.toBeFocused();
  await voices(page).focus();
  await page.keyboard.press('Space');
  await expect(voices(page)).toHaveAttribute('aria-checked', 'true');
  await expect(voices(page)).toContainText('Several voices');
  await name.fill('Porto call');
  await page.waitForTimeout(1200);
  await stop(page).click();

  await expect(page.getByRole('status').filter({ hasText: 'Recording saved.' })).toBeVisible();
  await expect(voices(page)).toHaveAttribute('aria-checked', 'false');
  expect(brain.calledWith('POST', '/v1/uploads')[0]!.body).toMatchObject({
    title: 'Porto call',
    diarize: true,
  });

  await page.getByRole('button', { name: 'Name it' }).click();
  const field = rename(page).getByRole('textbox', { name: 'Name' });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Porto call');
  await field.fill('  Porto call with Ines ');
  await page.keyboard.press('Enter');
  await expect(rename(page)).toHaveCount(0);
  expect(brain.calledWith('PATCH', '/v1/evidence/ev-new').at(-1)!.body).toEqual({
    title: 'Porto call with Ines',
  });
  await expect(page.getByRole('button', { name: 'Name it' })).toBeFocused();
});

test('a recording that was not sent can be named and its voices changed', async ({ page }) => {
  brain.refuseUpload = true;
  await signIn(page, 'lucia');
  await record(page).click();
  await page.waitForTimeout(1200);
  await stop(page).click();
  await expect(page.getByText('A recording has not been saved yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Rename' }).click();
  await rename(page).getByRole('textbox', { name: 'Name' }).fill('Halcyon visit');
  await rename(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Name: Halcyon visit.')).toBeVisible();
  // The dock's switch and the waiting recording's own.
  await voices(page).last().click();

  brain.refuseUpload = false;
  await page.getByRole('button', { name: /^Save to/ }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Recording saved.' })).toBeVisible();
  expect(brain.calledWith('POST', '/v1/uploads').at(-1)!.body).toMatchObject({
    title: 'Halcyon visit',
    diarize: true,
  });
});
