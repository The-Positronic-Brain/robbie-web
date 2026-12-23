import { expect, test, type Page } from '@playwright/test';
import { BrainStub } from './brain-stub';

// Naming the voices of a recording, against stubbed responses.

let brain: BrainStub;

const LINES = [
  { id: 'l-1', speaker: 'speaker_1', content: 'Shall we ask Meridian first?' },
  { id: 'l-2', speaker: 'speaker_2', content: 'Yes, and Porto can print it by Friday.' },
  { id: 'l-3', speaker: 'speaker_1', content: 'Good.' },
];

test.beforeEach(async ({ page }) => {
  brain = new BrainStub();
  brain.household = true;
  brain.lines = LINES.map((line) => ({ ...line }));
  brain.notes = [
    {
      id: 'n-1',
      space_id: 's-porto',
      kind: 'audio',
      title: 'Call',
      text: null,
      at: '2026-12-01T10:00:00Z',
      mission_claims: [
        {
          id: 'c-1',
          statement: 'speaker_1 will ask Meridian first',
          review_state: 'proposed',
          confidence: 0.8,
          needs_review_reason: null,
        },
      ],
    },
  ];
  brain.links.add('m-2-s-porto n-1');
  await brain.install(page);
  await page.goto('/');
});

async function signIn(page: Page, path = '/notes/n-1', username = 'lucia') {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /^Account:/ }).waitFor();
  await page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Name the voices' });
const field = (page: Page, voice: string) => dialog(page).getByRole('textbox', { name: voice });
const patches = () =>
  brain.calls.filter((c) => c.path.endsWith('/transcript') && c.method === 'PATCH');

test('naming two voices sends every line with the speaker only', async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Who is speaking?' })).toBeVisible();
  await page.getByRole('button', { name: 'Name voices', exact: true }).click();
  await expect(dialog(page)).toContainText('“Shall we ask Meridian first?”');
  await expect(dialog(page).getByRole('button', { name: 'Save' })).toBeDisabled();
  await field(page, 'Voice 1').fill(' Ines ');
  await field(page, 'Voice 2').fill('Lucia');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page)).toHaveCount(0);

  expect(patches()).toHaveLength(1);
  expect(patches()[0]!.body!.segments).toEqual([
    { id: 'l-1', speaker: 'Ines' },
    { id: 'l-2', speaker: 'Lucia' },
    { id: 'l-3', speaker: 'Ines' },
  ]);
  await expect(page.locator('.transcript__who')).toHaveText(['Ines', 'Lucia', 'Ines']);
  await expect(page.getByRole('heading', { name: 'Who is speaking?' })).toHaveCount(0);
  await expect(page.getByText('Proposals from this note are being refreshed.')).toBeVisible();
});

test('a long recording is sent 500 lines at a time', async ({ page }) => {
  brain.lines = Array.from({ length: 501 }, (_, i) => ({
    id: `l-${i}`,
    speaker: 'speaker_1',
    content: 'Again',
  }));
  await signIn(page);
  await page.getByRole('button', { name: 'Name voices', exact: true }).click();
  await field(page, 'Voice 1').fill('Ines');
  await field(page, 'Voice 1').press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  expect(patches().map((c) => (c.body!.segments as unknown[]).length)).toEqual([500, 1]);
});

test('a voice label is reached and used by keyboard', async ({ page }) => {
  await signIn(page);
  const label = page.getByRole('button', { name: 'Name Voice 2' });
  await label.focus();
  await page.keyboard.press('Enter');
  await expect(field(page, 'Voice 2')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(label).toBeFocused();

  await page.keyboard.press('Enter');
  await page.keyboard.type('Lucia');
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toHaveCount(0);
  expect(patches()[0]!.body!.segments).toEqual([{ id: 'l-2', speaker: 'Lucia' }]);
});

test('a failure keeps the dialog open with the reason', async ({ page }) => {
  brain.refuseTranscript = 503;
  await signIn(page);
  await page.getByRole('button', { name: 'Name voices', exact: true }).click();
  await field(page, 'Voice 1').fill('Ines');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page).getByRole('alert')).toContainText('The names were not saved');
  await expect(field(page, 'Voice 1')).toHaveValue('Ines');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(patches()).toHaveLength(2);
});

test('the invitation on a proposal opens the note with the dialog, once', async ({ page }) => {
  await signIn(page, '/missions/m-2-s-porto');
  const card = page.locator('article', { hasText: 'will ask Meridian' });
  await expect(card).toContainText('Voice 1 will ask Meridian first');
  await expect(card).toContainText('Voice 1 has no name yet.');
  await card.getByRole('link', { name: 'Name voices' }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(page).toHaveURL(/\/notes\/n-1$/);
});

const queued = (id: string, statement: string, more: object = {}) => ({
  id,
  space_id: 's-porto',
  statement,
  review_state: 'proposed',
  support_count: '1',
  needs_review_since: null,
  version: 1,
  ...more,
});

test('review says who has no name and still lets it be accepted', async ({ page }) => {
  brain.queue = [
    queued('c-9', 'speaker_2 prints by Friday', { evidence_id: null }),
    queued('c-8', 'speaker_1 pays in March', { evidence_id: 'n-1' }),
  ];
  await signIn(page, '/review');
  const card = page.locator('article', { hasText: 'prints by Friday' });
  await expect(card).toContainText('Voice 2 has no name yet.');
  await expect(card.getByRole('link', { name: 'Name voices' })).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Accept' })).toBeEnabled();
  await page
    .locator('article', { hasText: 'pays in March' })
    .getByRole('link', { name: 'Name voices' })
    .click();
  await expect(dialog(page)).toBeVisible();
});

test('a reader is offered nothing to name', async ({ page }) => {
  brain.notes[0]!.space_id = 's-meridian';
  await signIn(page);
  await expect(page.locator('.transcript__who').first()).toHaveText('Voice 1');
  await expect(page.getByRole('button', { name: /^Name / })).toHaveCount(0);
});
