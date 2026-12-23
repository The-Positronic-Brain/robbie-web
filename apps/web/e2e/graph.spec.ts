import { expect, test, type Page } from '@playwright/test';
import { BrainStub } from './brain-stub';

/** The graph shows one organization at a time unless asked, and lets go of what was tapped. */

let brain: BrainStub;

test.beforeEach(async ({ page }) => {
  brain = new BrainStub();
  await brain.install(page);
  await page.goto('/');
  await page.getByLabel('Username').fill('lucia');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await openGraph(page);
});

async function openGraph(page: Page) {
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Belief map' })
    .click();
}

const shown = (page: Page) => page.getByRole('group', { name: 'Organization shown' });
const choose = (page: Page, name: string) =>
  shown(page).getByRole('button', { name, exact: true }).click();
const legend = (page: Page) =>
  page.getByRole('list', { name: 'Organizations in this picture' }).getByRole('listitem');
const asked = () =>
  brain.calls.filter((c) => c.path === '/v1/graph').map((c) => new URL(c.url).searchParams);
/** Clearing takes back the history entry it added, which the browser does in its own time. */
const unwound = (page: Page) => page.waitForFunction(() => !history.state?.usr);
const panel = (page: Page) => page.getByRole('complementary', { name: 'Selected point' });
const read = async (page: Page, claim: string) => {
  await page.locator('.graph-list summary').click();
  await page.locator('.graph-list').getByRole('button', { name: claim }).press('Enter');
};

test('opens on Personal, remembers the choice and shows All with its names', async ({ page }) => {
  await expect(shown(page).getByRole('button')).toHaveText([
    'Personal',
    'Meridian',
    'Porto',
    'All',
  ]);
  await expect(shown(page).getByRole('button', { name: 'Personal' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('.graph-stats')).toContainText('2 of 2 points');
  expect(asked().every((query) => query.get('space_ids') === 's-lucia')).toBe(true);
  await expect(legend(page)).toHaveCount(0);

  await choose(page, 'All');
  await expect(page.locator('.graph-stats')).toContainText('6 of 6 points');
  expect(asked().at(-1)!.get('space_ids')!.split(',').sort()).toEqual([
    's-lucia',
    's-meridian',
    's-porto',
  ]);
  await expect(legend(page)).toHaveText(['Personal', 'Meridian', 'Porto']);
  // The same name in two organizations stays two points.
  await page.locator('.graph-list summary').click();
  await expect(
    page.locator('.graph-list').getByRole('button', { name: /^Person: Mariana, in / }),
  ).toHaveCount(3);

  await choose(page, 'Porto');
  await expect(page.locator('.graph-stats')).toContainText('2 of 2 points');
  await page.reload();
  await expect(shown(page).getByRole('button', { name: 'Porto' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('Escape, Back and empty space each let go of the tapped point', async ({ page }) => {
  await read(page, 'Claim: The Lucia plan is agreed');
  await expect(panel(page)).toContainText('The Lucia plan is agreed');
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await unwound(page);

  const list = page.locator('.graph-list');
  await list.getByRole('button', { name: 'Person: Mariana' }).click();
  await expect(panel(page)).toBeVisible();
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Belief map' })).toBeVisible();

  await list.getByRole('button', { name: 'Person: Mariana' }).click();
  await expect(panel(page)).toBeVisible();
  await page.locator('.graph-canvas canvas').click({ position: { x: 12, y: 200 } });
  await expect(panel(page)).toHaveCount(0);
  await unwound(page);
  // Cleared by hand, so Back leaves the graph rather than doing nothing.
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Belief map' })).toHaveCount(0);
});

test('on a phone the details are one tap below the picture', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 900 });
  await read(page, 'Claim: The Lucia plan is agreed');
  await page.locator('.graph-peek').click();
  await expect(panel(page)).toBeFocused();
  await expect(panel(page)).toBeInViewport();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});

test('on a phone the map has most of the screen and everything stays reachable', async ({
  page,
}) => {
  brain.spaces.push(
    ...['Halcyon household', 'Mariana club'].map((name, i) => ({
      id: `s-z${i}`,
      name,
      kind: 'project' as const,
      members: { 'u-lucia': 'owner' as const },
    })),
  );
  await page.setViewportSize({ width: 412, height: 900 });
  await page.reload();
  const map = page.locator('.graph-viewport');
  await expect(map).toBeVisible();
  expect((await map.boundingBox())!.y).toBeLessThan(260);
  expect((await map.boundingBox())!.height).toBeGreaterThan(600);

  // One row, with the chosen one in view.
  const row = await shown(page).boundingBox();
  expect(row!.height).toBeLessThanOrEqual(56);
  await choose(page, 'All');
  await page.reload();
  await expect(shown(page).getByRole('button', { name: 'All' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('list', { name: 'Organizations in this picture' })).toBeHidden();

  // A row scrolled by hand stays where it was left, whatever changes size afterwards.
  await shown(page).hover();
  await page.mouse.wheel(-2000, 0);
  await expect.poll(() => shown(page).evaluate((list) => list.scrollLeft)).toBe(0);
  await page.setViewportSize({ width: 390, height: 900 });
  // Two frames, so the new size has been observed.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  expect(await shown(page).evaluate((list) => list.scrollLeft)).toBe(0);
  await page.setViewportSize({ width: 412, height: 900 });

  const filters = page.getByRole('button', { name: /^Filters/ });
  const claim = page
    .getByRole('group', { name: 'Filters' })
    .getByRole('button', { name: /^Claim/ });
  await expect(claim).toBeHidden();
  await filters.press('Enter');
  await claim.press('Enter');
  await expect(filters).toHaveAccessibleName('Filters 1 active');
  await page.keyboard.press('Escape');
  await expect(claim).toBeHidden();
  await expect(filters).toBeFocused();

  const find = page.getByRole('searchbox', { name: 'Find a point in the graph' });
  await expect(find).toBeHidden();
  const search = page.getByRole('button', { name: 'Search the graph' });
  await search.press('Enter');
  await expect(find).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(find).toBeHidden();
  await expect(search).toBeFocused();

  await expect(page.getByRole('button', { name: 'Back to the previous view' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Overview' }).last()).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
