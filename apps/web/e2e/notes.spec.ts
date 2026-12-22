import { expect, test, type Page } from '@playwright/test';
import { BrainStub, type StubNote } from './brain-stub';

/** One view for every note, and the missions notes belong to, decided by people. */

const note = (id: string, more: Partial<StubNote> = {}): StubNote => ({
  id,
  space_id: 's-porto',
  kind: 'text',
  title: `Note ${id}`,
  text: `Words of ${id}`,
  at: '2026-12-01T10:00:00Z',
  ...more,
});

// The stub names a mission by its place in the list.
const PORTO = 'm-2-s-porto';

let brain: BrainStub;

test.beforeEach(async ({ page }) => {
  brain = new BrainStub();
  brain.household = true;
  brain.notes = [
    note('n-1', {
      title: 'Porto call',
      text: 'The Porto printer can do it',
      claims: { proposed: 2, in_doubt: 1 },
    }),
    note('n-2', { kind: 'audio', title: 'Walk', space_id: 's-lucia' }),
    note('n-3', {
      title: 'Fresh',
      text: null,
      raw: 'password: not yet scanned',
      ingest_state: 'stored',
      at: '2026-11-30T10:00:00Z',
    }),
  ];
  brain.suggestions = [{ note: 'n-1', mission: PORTO }];
  await brain.install(page);
  await page.goto('/');
});

async function signIn(page: Page, username = 'lucia') {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /^Account:/ }).waitFor();
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const visit = async (page: Page, path: string) => {
  await page.evaluate((to) => {
    history.pushState({}, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);
};
const row = (page: Page, title: string) => page.locator('.noterow', { hasText: title });

test('one entry lists every note, with search, kinds, spaces and badges', async ({ page }) => {
  await signIn(page);
  await expect(nav(page).getByRole('link', { name: 'Voice notes' })).toHaveCount(0);
  await nav(page).getByRole('link', { name: 'Notes', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '3 notes' })).toBeVisible();
  await expect(row(page, 'Porto call')).toContainText('2 waiting');
  await expect(row(page, 'Porto call')).toContainText('1 in doubt');
  await expect(row(page, 'Fresh')).toContainText('Still being processed');
  expect(await page.content()).not.toContain('not yet scanned');
  await expect(page.locator('.notes__daymark')).toHaveCount(2);

  await page.getByRole('radio', { name: 'Voice' }).focus();
  await page.keyboard.press('Space');
  await expect(page.locator('.noterow')).toHaveCount(1);
  await page.getByRole('radio', { name: 'All' }).check();
  await page.getByRole('combobox', { name: 'Showing' }).selectOption('s-porto');
  await expect(page.locator('.noterow')).toHaveCount(2);
  await page.getByRole('searchbox', { name: 'Search notes' }).fill('printer');
  await expect(page.locator('.noterow')).toHaveCount(1);

  await expect(page.getByRole('button', { name: 'Record' })).toBeVisible();
  await page.getByRole('button', { name: 'Write' }).click();
  await expect(page.getByRole('textbox', { name: 'Note', exact: true })).toBeVisible();
});

test('more notes load by cursor, and old addresses lead here', async ({ page }) => {
  brain.pageSize = 2;
  await signIn(page);
  await visit(page, '/voice');
  await expect(page).toHaveURL(/\/notes\?kind=audio/);
  await expect(page.getByRole('radio', { name: 'Voice' })).toBeChecked();
  await page.getByRole('radio', { name: 'All' }).check();
  await expect(page.locator('.noterow')).toHaveCount(2);
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.locator('.noterow')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
  await visit(page, '/voice?open=n-1');
  await expect(page).toHaveURL(/\/notes\/n-1$/);
});

test('a note still being processed shows its text only when opened', async ({ page }) => {
  await signIn(page);
  await visit(page, '/notes/n-3');
  await expect(page.getByText('Still being processed.')).toBeVisible();
  await expect(page.getByText('password: not yet scanned')).toBeVisible();
});

test('linking and dismissing from a note, each with its way back', async ({ page }) => {
  await signIn(page);
  await visit(page, '/notes/n-1');
  await expect(page.getByText('which is the mission’s name')).toBeVisible();
  await page.getByRole('button', { name: 'Link to Porto launch' }).click();
  await expect(page.locator('.linknotice')).toContainText('Linked to Porto launch.');
  await expect(page.locator('.linknotice')).toBeFocused();
  await expect(page.locator('.chip--gold', { hasText: 'Linked' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Not linked to any mission.')).toBeVisible();

  // Only missions of this note's space are offered.
  const add = page.getByRole('combobox', { name: 'Add to a mission' });
  await expect(add.getByRole('option')).toHaveText(['Choose a mission…', 'Porto launch']);
  await add.selectOption(PORTO);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Remove from Porto launch' }).click();
  await expect(page.locator('.linknotice')).toContainText('Taken out of Porto launch.');
});

test('a dismissal that arrives after a link says so', async ({ page }) => {
  await signIn(page);
  await visit(page, '/notes/n-1');
  brain.decidedElsewhere = 'linked';
  await page.getByRole('button', { name: 'Dismiss Porto launch' }).click();
  await expect(page.locator('.linknotice')).toHaveText('Somebody already linked it.');
  await expect(page.getByRole('button', { name: 'Remove from Porto launch' })).toBeVisible();
});

test('a mission shows its notes, its suggestions and what it is about', async ({ page }) => {
  await signIn(page);
  await visit(page, `/missions/${PORTO}`);
  await expect(page.getByText('No notes linked yet')).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss Porto call' }).click();
  await expect(page.locator('.linknotice')).toContainText('Dismissed.');
  await page.getByRole('button', { name: 'Link it after all' }).click();
  await expect(page.getByRole('button', { name: 'Remove Porto call' })).toBeVisible();

  await page.getByRole('button', { name: 'Change' }).click();
  await page.getByRole('checkbox', { name: 'Halcyon' }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.about--chips')).toHaveText('Halcyon');
  expect(brain.about[PORTO]).toEqual(['ent-1']);
});

test('somebody who can only read sees links and no decisions', async ({ page }) => {
  brain.spaces.find((s) => s.id === 's-porto')!.members['u-lucia'] = 'reader';
  brain.links.add(`${PORTO} n-1`);
  brain.suggestions.push({ note: 'n-3', mission: PORTO });
  await signIn(page);
  await expect(page.locator('.suggestrow')).toHaveCount(0);
  await visit(page, `/missions/${PORTO}`);
  await expect(page.getByRole('link', { name: 'Porto call' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Fresh' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Link|Dismiss|Remove|Change)/ })).toHaveCount(0);
  await visit(page, '/notes/n-1');
  await expect(page.getByRole('link', { name: 'Porto launch' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Link|Dismiss|Remove|Add)/ })).toHaveCount(0);
});

test('Home counts suggestions in one row, past empty pages', async ({ page }) => {
  brain.emptyPages = 3;
  brain.suggestions.push({ note: 'n-3', mission: PORTO });
  await signIn(page);
  const line = page.getByRole('link', { name: '2 notes may belong to a mission' });
  await expect(line).toBeVisible();
  await expect(page.getByRole('link', { name: 'All notes' })).toBeVisible();
  await line.click();
  await expect(page.getByRole('heading', { name: 'Suggestions' })).toBeVisible();
  await page.getByRole('button', { name: 'Link Porto call to Porto launch' }).click();
  await page.getByRole('button', { name: 'Dismiss Porto launch for Fresh' }).click();
  await expect(page.getByText('Nothing to decide')).toBeVisible();
});

test('an older server keeps the earlier views', async ({ page }) => {
  brain.household = false;
  await signIn(page);
  await expect(nav(page).getByRole('link', { name: 'Voice notes' })).toBeVisible();
  await nav(page).getByRole('link', { name: 'Text notes' }).click();
  await expect(page.getByRole('heading', { name: 'Text notes', level: 1 })).toBeVisible();
  await visit(page, '/voice');
  await expect(page.getByRole('heading', { name: 'Voice notes', level: 1 })).toBeVisible();
  await expect(page.locator('.suggestrow')).toHaveCount(0);
});

const decisions = (verb: string) =>
  brain.calls
    .filter((c) => c.method === 'POST' && c.path.endsWith(verb))
    .map((c) => c.body!.expected_decision_version);

test('each decision names the one the person was looking at', async ({ page }) => {
  await signIn(page);
  await visit(page, '/notes/n-1');
  await page.getByRole('button', { name: 'Link to Porto launch' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Not linked to any mission.')).toBeVisible();
  // By hand, after it was taken out: the version that took it out.
  await page.getByRole('combobox', { name: 'Add to a mission' }).selectOption(PORTO);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove from Porto launch' })).toBeVisible();
  expect(decisions('/notes')).toEqual([0, 2]);
  expect(decisions('/unlink')).toEqual([1]);
});

for (const [verb, button, stands] of [
  ['link', 'Link Porto call', 'not linked'],
  ['unlink', 'Remove Walk', 'linked'],
] as const) {
  test(`a late ${verb} says what stands and does not retry`, async ({ page }) => {
    brain.links.add(`${PORTO} n-2`);
    brain.notes[1]!.space_id = 's-porto';
    await signIn(page);
    await visit(page, `/missions/${PORTO}`);
    brain.decidedElsewhere = stands === 'linked' ? 'linked' : 'refused';
    await page.getByRole('button', { name: button }).click();
    await expect(page.locator('.linknotice')).toHaveText(
      `Somebody else decided this meanwhile. The note is ${stands} to Porto launch.`,
    );
    expect(
      brain.calls.filter((c) => c.method === 'POST' && c.path.includes('/notes')),
    ).toHaveLength(1);
  });
}

test('suggestions are asked for ten spaces at a time, and Home stops counting', async ({
  page,
}) => {
  for (let i = 0; i < 12; i += 1) {
    brain.spaces.push({
      id: `s-extra-${i}`,
      name: `Halcyon ${i}`,
      kind: 'project',
      members: { 'u-lucia': 'editor' },
    });
  }
  brain.emptyPages = 1000;
  await signIn(page);
  await expect(
    page.getByRole('link', { name: 'Look for notes that belong to a mission' }),
  ).toBeVisible();
  const asked = brain.calls.filter((c) => c.path === '/v1/mission-suggestions');
  expect(asked.length).toBeLessThanOrEqual(6);
  const sizes = asked.map((c) => new URL(c.url).searchParams.get('space_ids')!.split(',').length);
  expect(new Set(sizes)).toEqual(new Set([10, 4]));
});

test('a long list is counted as 20+', async ({ page }) => {
  brain.notes = Array.from({ length: 25 }, (_, i) => note(`m${i}`));
  brain.suggestions = brain.notes.map((n) => ({ note: n.id, mission: PORTO }));
  await signIn(page);
  await expect(page.getByRole('link', { name: '20+ notes may belong to a mission' })).toBeVisible();
});

test('a late answer for one mission does not change the screen of another', async ({ page }) => {
  await signIn(page);
  brain.holds.add(PORTO);
  await visit(page, `/missions/${PORTO}`);
  await expect.poll(() => brain.held.has(PORTO)).toBe(true);
  await visit(page, '/missions/m-1-s-lucia');
  await expect(page.getByRole('heading', { name: 'Lucia private plan' })).toBeVisible();
  brain.held.get(PORTO)!();
  await page.waitForTimeout(300);
  await expect(page.getByRole('heading', { name: 'Lucia private plan' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Porto launch' })).toHaveCount(0);
});

test('a note that is gone leaves the screen', async ({ page }) => {
  await signIn(page);
  await visit(page, '/notes/n-1');
  await expect(page.getByText('The Porto printer can do it')).toBeVisible();
  brain.notes = brain.notes.filter((n) => n.id !== 'n-1');
  brain.decidedElsewhere = 'linked';
  await page.getByRole('button', { name: 'Link to Porto launch' }).click();
  await expect(page.getByText('This note is not available')).toBeVisible();
  await expect(page.getByText('The Porto printer can do it')).toHaveCount(0);
});

test('a mission that is gone leaves the screen', async ({ page }) => {
  await signIn(page);
  await visit(page, `/missions/${PORTO}`);
  await expect(page.getByRole('heading', { name: 'Porto launch' })).toBeVisible();
  brain.removed.add(PORTO);
  await page.getByRole('button', { name: 'Link Porto call' }).click();
  await expect(page.getByRole('heading', { name: 'Porto launch' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Porto call' })).toHaveCount(0);
});

test('a half-edited list of subjects does not follow to another mission', async ({ page }) => {
  await signIn(page);
  await visit(page, `/missions/${PORTO}`);
  await page.getByRole('button', { name: 'Change' }).click();
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();
  await visit(page, '/missions/m-1-s-lucia');
  await expect(page.getByRole('heading', { name: 'Lucia private plan' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0);
});

test('suggestions are read a part at a time', async ({ page }) => {
  brain.emptyPages = 9;
  await signIn(page);
  await visit(page, '/suggestions');
  await expect(page.getByText('Nothing found yet')).toBeVisible();
  const read = () => brain.calls.filter((c) => c.path === '/v1/mission-suggestions').length;
  const first = read();
  await page.waitForTimeout(300);
  expect(read()).toBe(first);
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.getByRole('link', { name: 'Open Porto call' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Load more' })).toHaveCount(0);
});

test('a new note does not push a loaded one out of the list', async ({ page }) => {
  const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}T10:00:00Z`;
  brain.notes = [9, 8, 7, 6, 5].map((n) => note(`d${n}`, { title: `Day ${n}`, at: day(n) }));
  brain.pageSize = 2;
  await signIn(page);
  await visit(page, '/notes');
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.getByRole('link', { name: /Day 6/ })).toBeVisible();

  brain.notes.unshift(note('d10', { title: 'Day 10', at: day(10) }));
  await expect
    .poll(async () => {
      brain.announce('capture.received');
      return page.getByRole('link', { name: /Day 10/ }).count();
    })
    .toBe(1);
  for (const n of [9, 8, 7, 6]) {
    await expect(page.getByRole('link', { name: new RegExp(`Day ${n}`) })).toHaveCount(1);
  }

  brain.notes = brain.notes.filter((n) => n.id !== 'd9');
  await expect
    .poll(async () => {
      brain.announce('capture.deleted');
      return page.getByRole('link', { name: /Day 9/ }).count();
    })
    .toBe(0);
  await expect(page.getByRole('link', { name: /Day 6/ })).toHaveCount(1);
});

const dialog = (page: Page) => page.getByRole('alertdialog', { name: 'Delete this note?' });
const remove = (page: Page) => page.getByRole('button', { name: 'Delete note' });

test('deleting a note says what goes with it, then returns to the list without it', async ({
  page,
}) => {
  brain.deletion.set('n-1', { claims_deleted: 2, claims_flagged: 1, missions: 1 });
  await signIn(page);
  await visit(page, '/notes');
  await row(page, 'Porto call').click();
  await remove(page).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toContainText('Its text is erased for good, for everybody in Porto.');
  await expect(dialog(page)).toContainText('2 claims that came only from it are deleted too.');
  await expect(dialog(page)).toContainText(
    '1 claim with other sources stays, marked for you to check.',
  );
  await expect(dialog(page)).toContainText('It is removed from 1 mission.');
  await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(remove(page)).toBeFocused();
  expect(brain.calledWith('DELETE', '/v1/evidence/n-1')).toHaveLength(0);

  await page.keyboard.press('Enter');
  await expect(dialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog(page).getByRole('button', { name: 'Delete' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status').filter({ hasText: 'Note deleted' })).toBeVisible();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.locator('.noterow')).toHaveCount(2);
  await expect(row(page, 'Porto call')).toHaveCount(0);
  await expect(page.locator('main')).toBeFocused();
});

test('a personal recording names no organization and applies no other line', async ({ page }) => {
  await signIn(page);
  await visit(page, '/notes/n-2');
  await remove(page).click();
  await expect(dialog(page).locator('p:not([role])')).toHaveText([
    'Its recording and text are erased for good.',
  ]);
});

test('a note that is not theirs to delete has no button', async ({ page }) => {
  brain.deletion.set('n-1', { can_delete: false });
  await signIn(page);
  await visit(page, '/notes/n-1');
  await expect(page.getByRole('heading', { name: 'Porto call' })).toBeVisible();
  await expect
    .poll(() => brain.calledWith('GET', '/v1/evidence/n-1/deletion').length)
    .toBeGreaterThan(0);
  await expect(remove(page)).toHaveCount(0);
});

test('a refused deletion keeps the note and says why', async ({ page }) => {
  brain.refuseDeletion = 500;
  await signIn(page);
  await visit(page, '/notes/n-1');
  await remove(page).click();
  await dialog(page).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'was not deleted' })).toContainText(
    'Try again later.',
  );
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Porto call' })).toBeVisible();
});

test('a note deleted on another device while open says so and leads back', async ({ page }) => {
  await signIn(page);
  await visit(page, '/notes/n-1');
  await expect(page.getByText('The Porto printer can do it')).toBeVisible();
  await remove(page).click();
  await page.waitForTimeout(300);
  brain.notes = brain.notes.filter((n) => n.id !== 'n-1');
  brain.announce('evidence.deleted');
  await expect(page.getByText('This note was deleted')).toBeVisible();
  await expect(page.getByText('The Porto printer can do it')).toHaveCount(0);
  await expect(dialog(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to notes' }).click();
  await expect(page.locator('.noterow')).toHaveCount(2);
});

test('a deletion elsewhere drops rows already loaded further down', async ({ page }) => {
  brain.pageSize = 2;
  await signIn(page);
  await visit(page, '/notes');
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.locator('.noterow')).toHaveCount(3);
  await page.waitForTimeout(300);
  brain.notes = brain.notes.filter((n) => n.id !== 'n-3');
  brain.announce('capture.deleted');
  await expect(page.locator('.noterow')).toHaveCount(2);
});

test('a claim doubted by a deleted source says so in words', async ({ page }) => {
  brain.queue = [
    {
      id: 'c-1',
      space_id: 's-porto',
      statement: 'The Porto printer can do it',
      claim_type: 'fact',
      review_state: 'accepted',
      version: 1,
      needs_review_reason: 'source_deleted',
      needs_review_since: '2026-12-01T10:00:00Z',
    },
  ];
  await signIn(page);
  await visit(page, '/review');
  await expect(page.getByText('One of its sources was deleted.')).toBeVisible();
});

for (const [screen, path, read] of [
  ['the graph', '/graph', '/v1/graph'],
  ['missions', '/missions', '/v1/missions'],
  ['a mission', `/missions/${PORTO}`, `/v1/missions/${PORTO}`],
  ['entities', '/entities', '/v1/entities'],
  ['search', '/search', '/v1/search'],
] as const) {
  test(`${screen} is read again when a note is deleted elsewhere`, async ({ page }) => {
    await signIn(page);
    await visit(page, path);
    const reads = () => brain.calls.filter((c) => c.path === read).length;
    if (path === '/search') {
      await page.getByRole('textbox', { name: 'Search captured evidence' }).fill('printer');
      await page.getByRole('button', { name: 'Search', exact: true }).click();
    }
    await expect.poll(reads).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    const before = reads();
    brain.announce('evidence.deleted');
    await expect.poll(reads).toBeGreaterThan(before);
  });
}

test('a mission page names its organization', async ({ page }) => {
  await signIn(page);
  await visit(page, `/missions/${PORTO}`);
  await expect(page.locator('.crumb .spacetag')).toContainText('Porto');
});

const renaming = (page: Page) => page.getByRole('dialog', { name: 'Name this note' });
const pencil = (page: Page) => page.getByRole('button', { name: 'Rename' });
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

test('an open note is renamed from its pencil or its title', async ({ page }) => {
  brain.notes[0]!.title_is_auto = true;
  await signIn(page);
  await visit(page, '/notes/n-1');
  await expect(page.getByText('Automatic name')).toBeVisible();
  await pencil(page).click();
  const field = renaming(page).getByRole('textbox', { name: 'Name' });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Porto call');
  await expect(renaming(page)).toContainText('This is an automatic name.');
  await field.fill('Printer quote');
  await page.keyboard.press('Enter');
  await expect(heading(page)).toHaveText('Printer quote');
  await expect(page.getByText('Automatic name')).toHaveCount(0);
  await expect(pencil(page)).toBeFocused();

  await heading(page).click();
  await field.fill('');
  await renaming(page).getByRole('button', { name: 'Save' }).click();
  await expect(heading(page)).toHaveText('Robbie’s name');
  expect(brain.calledWith('PATCH', '/v1/evidence/n-1').at(-1)!.body).toEqual({ title: null });
});

test('a refused name keeps the dialog open and says why', async ({ page }) => {
  brain.refuseRename = true;
  await signIn(page);
  await visit(page, '/notes/n-1');
  await pencil(page).click();
  await renaming(page).getByRole('textbox', { name: 'Name' }).fill('Other');
  await page.keyboard.press('Enter');
  await expect(renaming(page).getByRole('alert')).toContainText('You cannot write here.');
  await page.keyboard.press('Escape');
  await expect(heading(page)).toHaveText('Porto call');
});

test('no pencil on a server without the route', async ({ page }) => {
  brain.noRename = true;
  await signIn(page);
  await visit(page, '/notes/n-1');
  await expect(heading(page)).toHaveText('Porto call');
  await expect.poll(() => brain.calls.filter((c) => c.method === 'PATCH').length).toBe(1);
  await expect(pencil(page)).toHaveCount(0);
});

test('a name changed on another device shows in the list', async ({ page }) => {
  await signIn(page);
  await visit(page, '/notes');
  await expect(row(page, 'Porto call')).toBeVisible();
  await page.waitForTimeout(300);
  brain.notes[0]!.title = 'Printer quote';
  brain.announce('evidence.renamed');
  await expect(row(page, 'Printer quote')).toBeVisible();
});

test('somebody who can only read has no pencil', async ({ page }) => {
  brain.spaces.find((s) => s.id === 's-porto')!.members['u-ines'] = 'reader';
  await signIn(page, 'ines');
  await visit(page, '/notes/n-1');
  await expect(heading(page)).toHaveText('Porto call');
  await expect(pencil(page)).toHaveCount(0);
});

const mover = (page: Page) => page.getByRole('button', { name: 'Move to another organization' });
const moveDialog = (page: Page) => page.getByRole('dialog', { name: 'Move this mission' });

test('a mission is moved after saying what stays behind', async ({ page }) => {
  brain.links.add(`${PORTO} n-1`);
  await signIn(page);
  await visit(page, `/missions/${PORTO}`);
  await mover(page).focus();
  await page.keyboard.press('Enter');
  const asked = moveDialog(page);
  await expect(asked.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(asked.getByRole('button', { name: 'Move', exact: true })).toBeDisabled();
  await asked.getByRole('radio', { name: /Personal Only you/ }).check();
  await expect(asked).toContainText('Only you will see it.');
  await expect(asked).toContainText('People in Porto will no longer see it.');
  await expect(asked).toContainText('1 note stays in Porto and leaves the mission.');
  await expect(asked).toContainText('Links to those notes are not restored if you move it back.');
  await asked.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Moved to Personal.' })).toBeVisible();
  await expect(page.locator('.crumb .spacetag')).toContainText('Personal');
  expect(brain.calledWith('POST', `/v1/missions/${PORTO}/move`)[0]!.body).toEqual({
    to_space_id: 's-lucia',
    expected_version: 1,
  });
});

test('a refused move keeps the mission where it was and says why', async ({ page }) => {
  brain.refuseMove = 409;
  await signIn(page);
  await visit(page, `/missions/${PORTO}`);
  await mover(page).click();
  await moveDialog(page)
    .getByRole('radio', { name: /Personal/ })
    .check();
  await moveDialog(page).getByRole('button', { name: 'Move', exact: true }).click();
  await expect(moveDialog(page).getByRole('alert')).toContainText('It changed meanwhile.');
  await page.keyboard.press('Escape');
  await expect(mover(page)).toBeFocused();
  await expect(page.locator('.crumb .spacetag')).toContainText('Porto');
});

test('no move is offered to somebody who may not move it', async ({ page }) => {
  brain.canMove = false;
  await signIn(page);
  await visit(page, `/missions/${PORTO}`);
  await expect(page.getByRole('heading', { name: 'Porto launch' })).toBeVisible();
  await expect
    .poll(() => brain.calledWith('GET', `/v1/missions/${PORTO}/move`).length)
    .toBeGreaterThan(0);
  await expect(mover(page)).toHaveCount(0);
});

test('an open mission that moved out of sight says so and leads back', async ({ page }) => {
  await signIn(page);
  await visit(page, `/missions/${PORTO}`);
  await expect(page.getByRole('heading', { name: 'Porto launch' })).toBeVisible();
  await page.waitForTimeout(300);
  brain.missions[2] = { space_id: 's-ines', origin: 's-porto', title: 'Porto launch' };
  brain.announce('mission.moved_away');
  await expect(page.getByText('This mission is no longer here')).toBeVisible();
  await page.getByRole('link', { name: 'Back to missions' }).click();
  await expect(page.getByRole('link', { name: /Lucia private plan/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Porto launch/ })).toHaveCount(0);
});

test('the list of missions follows a move made elsewhere', async ({ page }) => {
  await signIn(page);
  await visit(page, '/missions');
  await expect(page.getByRole('link', { name: /Porto launch/ })).toBeVisible();
  await page.waitForTimeout(300);
  brain.missions[2] = { space_id: 's-ines', origin: 's-porto', title: 'Porto launch' };
  brain.announce('mission.moved_away');
  await expect(page.getByRole('link', { name: /Porto launch/ })).toHaveCount(0);
});
