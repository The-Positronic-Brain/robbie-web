import { expect, test, type Page } from '@playwright/test';
import { BrainStub } from './brain-stub';

// What a corrected note means for the claims made from it, against stubbed responses.

const claim = (id: string, statement: string, more: Record<string, unknown> = {}) => ({
  id,
  space_id: 's-porto',
  mission_id: null,
  statement,
  claim_type: 'fact',
  review_state: 'proposed',
  confidence: 0.8,
  source_type: 'model',
  model_id: 'local-model',
  needs_review_reason: null,
  needs_review_since: null,
  created_at: '2026-12-01T10:00:00Z',
  support_count: '1',
  version: 1,
  source_corrected: false,
  ...more,
});

const corrected = claim('c-1', 'The printer is in Porto', { source_corrected: true, version: 2 });
const rewording = claim('c-2', 'The launch is on Friday', {
  correction_of: { claim_id: 'c-old', statement: 'The launch is on Monday' },
  version: 3,
});
const replacement = claim('c-3', 'Mariana signs the quote', {
  replaces: [{ claim_id: 'c-gone', statement: 'Marina signs the quote' }],
});
const doubted = claim('c-4', 'Ines has the Meridian contract', {
  review_state: 'accepted',
  source_corrected: true,
  needs_review_reason: 'The passage it quotes was corrected in the note.',
  needs_review_since: '2026-12-02T10:00:00Z',
});

let brain: BrainStub;

test.beforeEach(async ({ page }) => {
  brain = new BrainStub();
  brain.household = true;
  brain.queue = [corrected, rewording, replacement, doubted].map((c) => ({ ...c }));
  await brain.install(page);
  await page.goto('/');
});

async function signIn(page: Page, path = '/review') {
  await page.getByLabel('Username').fill('lucia');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /^Account:/ }).waitFor();
  await page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

const card = (page: Page, text: string) => page.locator('article', { hasText: text });
const accepts = () =>
  brain.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/accept')).map((c) => c.body!);

test('each new state is said on its card', async ({ page }) => {
  await signIn(page);
  await expect(card(page, 'The printer is in Porto')).toContainText(
    'Check it against the note before accepting.',
  );
  await expect(card(page, 'Friday')).toContainText('The launch is on Monday');
  await expect(card(page, 'Mariana signs')).toContainText('“Marina signs the quote”');
  await expect(card(page, 'Meridian')).toContainText('Check that it still holds.');
  await expect(card(page, 'Meridian')).toContainText('The passage it quotes was corrected');
});

test('an accept names the version on screen, and nothing replaces by default', async ({ page }) => {
  await signIn(page);
  await card(page, 'Friday').getByRole('button', { name: 'Keep both' }).click();
  await expect(card(page, 'Friday')).toHaveCount(0);
  await card(page, 'Meridian').getByRole('button', { name: 'Still holds' }).click();
  await expect(card(page, 'Meridian')).toHaveCount(0);
  expect(accepts().map((b) => [b.expected_version, b.replaces_claim_id])).toEqual([
    [3, undefined],
    [1, undefined],
  ]);
});

test('replacing the old one names it', async ({ page }) => {
  await signIn(page);
  await card(page, 'Friday').getByRole('button', { name: 'Replace the old one' }).click();
  await expect(card(page, 'Friday')).toHaveCount(0);
  expect(accepts()[0]!.replaces_claim_id).toBe('c-old');
});

test('a claim changed since it was seen is shown again, not retried', async ({ page }) => {
  await signIn(page);
  await expect(card(page, 'printer')).toBeVisible();
  brain.queue[0] = { ...corrected, version: 5 };
  await card(page, 'printer').getByRole('button', { name: 'Accept' }).click();
  await expect(page.locator('.reread__notice')).toContainText('its note was corrected since');
  await expect(card(page, 'printer')).toBeVisible();
  expect(accepts()).toHaveLength(1);
  // The person decides again, on what is shown now.
  await card(page, 'printer').getByRole('button', { name: 'Accept' }).click();
  await expect(card(page, 'printer')).toHaveCount(0);
  expect(accepts()[1]!.expected_version).toBe(5);
});

test('corrected notes are read again while there are more', async ({ page }) => {
  brain.rereads = [
    { notes: 2, marked: 1, doubted: 0, more: true },
    { notes: 1, marked: 0, doubted: 0, more: false },
  ];
  await signIn(page);
  await page.getByRole('combobox', { name: 'Where to refresh' }).selectOption('s-porto');
  await page.getByRole('button', { name: 'Refresh proposals from corrected notes' }).click();
  await expect(page.getByText('3 notes queued to be read again. 1 proposal marked')).toBeVisible();
  const asked = brain.calls.filter((c) => c.path === '/v1/evidence/reread-corrected');
  expect(asked.map((c) => c.body!.space_id)).toEqual(['s-porto', 's-porto']);
  expect(new Set(asked.map((c) => c.body!.client_command_id)).size).toBe(2);
});

test('the queue follows the change stream', async ({ page }) => {
  await signIn(page);
  await expect(card(page, 'printer')).toBeVisible();
  brain.queue = [claim('c-9', 'The printer is in Lisbon')];
  await expect
    .poll(async () => {
      brain.announce('claim.proposed');
      return card(page, 'Lisbon').count();
    })
    .toBe(1);
});

test('a corrected transcript says its proposals are being refreshed', async ({ page }) => {
  brain.lines = [{ id: 'l-1', content: 'Marina signs the quote' }];
  brain.notes = [
    { id: 'n-1', space_id: 's-porto', kind: 'audio', title: 'Call', text: null, at: '2026-12-01' },
  ];
  await signIn(page, '/notes/n-1');
  await page.getByRole('button', { name: 'Correct the words' }).click();
  await page.locator('.transcript textarea').fill('Mariana signs the quote');
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Proposals from this note are being refreshed.')).toBeVisible();
  // Marking them is not yet the new reading.
  brain.announce('claim.source_marked');
  await expect(page.getByText('being refreshed')).toBeVisible();
  await expect
    .poll(async () => {
      brain.announce('claim.proposed');
      return page.getByText('Proposals were updated.').count();
    })
    .toBe(1);
});

test('mission notes say a source was corrected', async ({ page }) => {
  brain.notes = [
    {
      id: 'n-1',
      space_id: 's-porto',
      kind: 'text',
      title: 'Call',
      text: 'x',
      at: '2026-12-01',
      mission_claims: [claim('c-5', 'Halcyon pays in March', { source_corrected: true })],
    },
  ];
  brain.links.add('m-2-s-porto n-1');
  await signIn(page, '/missions/m-2-s-porto');
  await expect(card(page, 'Halcyon pays')).toContainText('The note was corrected');
});
