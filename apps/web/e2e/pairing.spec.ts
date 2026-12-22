import jsqr from 'jsqr';
import { expect, test, type Page } from '@playwright/test';
import { BrainStub } from './brain-stub';

/** Pairing a phone: what the QR says, when it goes away and when there is none. */

// A name the phone could reach, answered by the preview server on this machine.
const SERVER = 'http://robbie.test';
let brain: BrainStub;

test.beforeEach(async ({ page }) => {
  await page.route(`${SERVER}/**`, async (route) => {
    const url = route.request().url().replace(SERVER, 'http://127.0.0.1:5176');
    await route.fulfill({ response: await route.fetch({ url, headers: {} }) });
  });
  brain = new BrainStub();
  await brain.install(page);
});

async function openPairing(page: Page, origin: string) {
  await page.goto(`${origin}/`);
  await page.getByLabel('Username').fill('lucia');
  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /^Account:/ }).click();
  await page.locator('#account-menu').getByText('Pair a device').click();
  await page.getByRole('button', { name: 'Pair a device' }).click();
}

const qr = (page: Page) =>
  page.getByRole('img', { name: 'QR code to pair a phone with this server' });

/** What a camera pointed at the screen would read. */
async function scan(page: Page): Promise<string | undefined> {
  const image = await qr(page).evaluate(async (svg) => {
    const picture = new Image();
    const sized = svg.cloneNode(true) as SVGElement;
    sized.setAttribute('width', '400');
    sized.setAttribute('height', '400');
    picture.src = `data:image/svg+xml,${encodeURIComponent(sized.outerHTML)}`;
    await picture.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 400;
    const context = canvas.getContext('2d')!;
    context.drawImage(picture, 0, 0);
    return Array.from(context.getImageData(0, 0, 400, 400).data);
  });
  const decode = jsqr as unknown as (
    data: Uint8ClampedArray,
    width: number,
    height: number,
  ) => { data: string } | null;
  return decode(new Uint8ClampedArray(image), 400, 400)?.data;
}

test('the QR carries the server and the code, and goes when the phone arrives', async ({
  page,
}) => {
  brain.devices = [{ id: 'd-old', name: 'Old tablet', platform: 'android', revoked_at: null }];
  await openPairing(page, SERVER);
  await expect(qr(page)).toBeVisible();
  expect(await scan(page)).toBe('robbie://pair?v=1&server=http%3A%2F%2Frobbie.test&code=PAIR-1234');
  await expect(page.getByText('PAIR-1234')).toBeVisible();
  await expect(page.getByText(/Expires in [45]:\d\d/)).toBeVisible();
  expect(brain.calledWith('POST', '/v1/devices/enrollments')[0]!.body).toEqual({
    label: 'New device',
    expires_in_minutes: 5,
  });
  expect(brain.calls.every((call) => !call.url.includes('PAIR-'))).toBe(true);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    'PAIR-',
  );

  await page.getByRole('button', { name: 'New code' }).click();
  await expect(page.getByText('PAIR-1234')).toHaveCount(0);
  await expect(qr(page)).toBeVisible();

  brain.devices = [
    ...brain.devices,
    { id: 'd-new', name: 'Lucia’s phone', platform: 'android', revoked_at: null },
  ];
  await expect(page.getByText('Phone connected: Lucia’s phone')).toBeVisible({ timeout: 10_000 });
  await expect(qr(page)).toHaveCount(0);
  await expect(page.getByText(/PAIR-/)).toHaveCount(0);
});

test('an expired code is taken down, and leaving the page hides it', async ({ page }) => {
  await page.clock.install();
  await openPairing(page, SERVER);
  await expect(qr(page)).toBeVisible();
  await page.clock.fastForward('05:01');
  await expect(page.getByText('This code has expired.')).toBeVisible();
  await expect(qr(page)).toHaveCount(0);
  await expect(page.getByText('PAIR-1234')).toHaveCount(0);

  await page.getByRole('button', { name: 'New code' }).click();
  await expect(qr(page)).toBeVisible();
  const main = page.getByRole('navigation', { name: 'Main' });
  await main.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('textbox', { name: 'Write a note' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Pair a device' })).toBeVisible();
  await expect(qr(page)).toHaveCount(0);
});

test('on localhost there is the code to type and no useless QR', async ({ page }) => {
  await openPairing(page, 'http://127.0.0.1:5176');
  await expect(page.getByText(/your phone cannot reach that address/)).toBeVisible();
  await expect(page.getByText('PAIR-1234')).toBeVisible();
  await expect(qr(page)).toHaveCount(0);
});
