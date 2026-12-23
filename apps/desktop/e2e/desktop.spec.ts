import { expect, test, type Page } from '@playwright/test';
import { CHANGESET, FOLDERS, stubScript } from './bridge-stub';

/**
 * What must hold in the desktop window (spec §2.2, §17.4).
 *
 * The through-line is that this app can see part of one computer, and a person must always be
 * able to tell which part and what it may do there. Most of these tests are that property in
 * different places.
 */

async function boot(page: Page, folders = FOLDERS, changeset = CHANGESET) {
  await page.addInitScript(stubScript({ folders, changeset }));
}

test.beforeEach(async ({ page }) => {
  await boot(page);
});

test('the navigation separates the brain from this computer', async ({ page }) => {
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });

  await expect(nav.getByText('The brain')).toBeVisible();
  await expect(nav.getByText('This computer')).toBeVisible();
  await expect(nav.getByRole('link', { name: /missions/i })).toBeVisible();
  await expect(nav.getByRole('link', { name: /folders/i })).toBeVisible();
});

test('authorised folders state what can be reached and what cannot', async ({ page }) => {
  await page.goto('/#/bridge');

  await expect(page.getByRole('heading', { name: 'Authorised folders' })).toBeVisible();
  // The §17.4 promise, rendered from what the bridge actually enforces rather than restated.
  await expect(page.getByText(/nothing else on this computer/i)).toBeVisible();

  // Grants are shown in full, including the ones not given: an absent capability has to be
  // visible, or the grant list reads as a feature list.
  const archive = page.locator('.folder', { hasText: 'archive' });
  await expect(archive.getByRole('button', { name: 'Read' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(archive.getByRole('button', { name: 'Capture' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

/**
 * The boundary, asserted from the interface's side: authorising a folder passes no path, and
 * the whole surface the WebView can reach carries none. If a `path` argument ever comes back,
 * this fails — which is the point, because the Rust test suite cannot see what the interface
 * chooses to send.
 */
test('the interface cannot name a folder', async ({ page }) => {
  await page.goto('/#/bridge');
  await page.getByRole('button', { name: /authorise a folder/i }).click();

  const calls = await page.evaluate(
    () =>
      (window as unknown as { __BRIDGE_CALLS__: { command: string; args: unknown }[] })
        .__BRIDGE_CALLS__,
  );

  const authorise = calls.filter((call) => call.command === 'vault_authorize');
  expect(authorise.length).toBe(1);
  expect(authorise[0]?.args).toEqual({});

  const serialised = JSON.stringify(calls);
  expect(serialised).not.toContain('/home/');
  expect(serialised).not.toContain('vault_add');
});

test('a folder that has moved says so instead of failing later', async ({ page }) => {
  await page.goto('/#/bridge');
  const missing = page.locator('.folder', { hasText: 'external-drive' });
  await expect(missing).toHaveClass(/folder--absent/);
  await expect(missing.getByText(/no longer where it was authorised/i)).toBeVisible();
});

/** Escalation is a request to Rust, which confirms it natively. Dismissing it changes nothing. */
test('a dismissed escalation leaves the grant untouched and shows no error', async ({ page }) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'vault_set_grants') return Promise.reject('cancelled');
      return original(command, args);
    };
  `);
  await page.goto('/#/bridge');

  const archive = page.locator('.folder', { hasText: 'archive' });
  await archive.getByRole('button', { name: 'Capture' }).click();

  await expect(archive.getByRole('button', { name: 'Capture' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  // A dismissal is not a failure. The sentinel Rust returns must never surface as an error
  // note — the page's only `.error` here belongs to the folder that has moved.
  await expect(page.getByText(/cancelled/i)).toHaveCount(0);
  await expect(archive.locator('.error')).toHaveCount(0);
});

test('every file standing is carried by the same rail as a claim', async ({ page }) => {
  await page.goto('/#/bridge/folder-notes');

  const changed = page.locator('.ledger__row', { hasText: 'lundqvist' });
  const untaken = page.locator('.ledger__row', { hasText: 'thermal-runaway' });
  const held = page.locator('.ledger__row', { hasText: 'battery-chemistry' });
  const gone = page.locator('.ledger__row', { hasText: 'scratch.md' });

  // The mapping in file-standing.ts, asserted rather than assumed: a changed file wears the
  // same dashed rail a doubted claim does, because it is the same statement about it.
  await expect(changed).toHaveClass(/standing--flagged/);
  await expect(untaken).toHaveClass(/standing--proposed/);
  await expect(held).toHaveClass(/standing--believed/);
  await expect(gone).toHaveClass(/standing--retracted/);
});

test('scanning says plainly that nothing has been sent', async ({ page }) => {
  await page.goto('/#/bridge/folder-notes');
  await expect(
    page.getByText(/digests computed on this computer; nothing has been sent/i),
  ).toBeVisible();
  // The counts have to add up, or a file missing from the list looks like a bug.
  await expect(page.getByText(/not offered: 2 too large, 1 not text/i)).toBeVisible();
});

test('files that cannot be captured cannot be selected, and say why', async ({ page }) => {
  await page.goto('/#/bridge/folder-notes');

  await expect(page.getByLabel('Select assets/spectrogram.png')).toBeDisabled();
  await expect(page.getByText(/only text capture is implemented/i)).toBeVisible();
  await expect(page.getByLabel('Select inbox/scratch.md')).toBeDisabled();
});

test('the disclosure bar names what is being sent and where', async ({ page }) => {
  await page.goto('/#/bridge/folder-notes');
  await page.getByLabel('Select inbox/thermal-runaway.md').check();

  const bar = page.locator('.disclose');
  await expect(bar).toContainText('Send 1 file');
  // Destination, not just count. This is the last screen before the bytes leave.
  await expect(bar).toContainText('Engineering');
  await expect(bar).toContainText('127.0.0.1:8080');
});

test('a folder without the capture grant offers no way to capture', async ({ page }) => {
  await page.goto('/#/bridge/folder-archive');

  await expect(page.getByLabel('Select inbox/thermal-runaway.md')).toBeDisabled();
  await expect(page.locator('.disclose')).toHaveCount(0);
  await expect(page.getByText(/authorised for reading only/i)).toBeVisible();
});

test('capturing a file the brain already holds is reported as a replay', async ({ page }) => {
  await page.goto('/#/bridge/folder-notes');
  await page.getByLabel('Select inbox/thermal-runaway.md').check();
  await page.getByLabel('Select reference/battery-chemistry.md').check();
  await page.getByRole('button', { name: 'Capture' }).click();

  // §10.4: a repeated client_command_id returns the original result. Saying so is what stops
  // someone capturing twice "to be sure" and believing they made two pieces of evidence.
  await expect(page.getByText(/2 of 2 sent/i)).toBeVisible();
  await expect(
    page.getByText(/1 had already been captured and were not duplicated/i),
  ).toBeVisible();
});

test('an authorised repository shows its branch and working-tree state', async ({ page }) => {
  await page.goto('/#/bridge/folder-repo');
  await expect(page.locator('.git__branch')).toHaveText('main');
  await expect(page.getByText(/1 uncommitted change/i)).toBeVisible();
});

test('previewing a file keeps it in the window', async ({ page }) => {
  await page.goto('/#/bridge/folder-notes');
  await page
    .locator('.ledger__row', { hasText: 'thermal-runaway' })
    .getByRole('button', { name: 'Preview' })
    .click();

  await expect(page.locator('.preview')).toContainText('Plating suspected');
});

test('keyboard focus is always visible', async ({ page }) => {
  await page.goto('/#/bridge');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');

  const outline = await page.evaluate(() => {
    const active = document.activeElement;
    if (!active) return null;
    const style = getComputedStyle(active);
    return { width: style.outlineWidth, style: style.outlineStyle };
  });

  expect(outline).not.toBeNull();
  expect(outline?.style).not.toBe('none');
  expect(parseFloat(outline?.width ?? '0')).toBeGreaterThan(0);
});

test('a voice note is playable and its transcript names the voices and the moments', async ({
  page,
}) => {
  await page.goto('/#/voice');

  const transcribed = page.locator('.note').filter({ hasText: 'Plating hypothesis' });
  await transcribed.getByRole('button', { name: /plating hypothesis/i }).click();

  // The recording reaches the player as an object URL built from bytes fetched through the
  // bridge — never as a src the WebView could only load if it held the credential itself.
  const player = transcribed.locator('audio');
  await expect(player).toHaveAttribute('src', /^blob:/);

  await expect(transcribed.getByText('Voice 1')).toBeVisible();
  await expect(transcribed.getByText('Voice 2')).toBeVisible();
  // Timestamps are controls, not furniture: they seek.
  await expect(transcribed.getByRole('button', { name: '0:04' })).toBeEnabled();
});

test('a note still being transcribed says so instead of hiding', async ({ page }) => {
  await page.goto('/#/voice');

  const waiting = page.locator('.note').filter({ hasText: 'Quick reminder' });
  // Durable and playable before a single word exists. Hiding it until the transcript lands
  // would make a saved note look lost.
  await expect(waiting.getByText(/transcribing/i)).toBeVisible();
});

test('asking for speaker labels is a deliberate choice, not a default', async ({ page }) => {
  await page.goto('/#/voice');
  // Diarization roughly doubles the work and most notes are one voice (ADR 0018).
  await expect(page.getByRole('switch', { name: 'Several people speaking' })).not.toBeChecked();
});

/**
 * Fixing what the machine heard, and turning a line into a claim (spec §3.9, §3.4, §11.3).
 *
 * These two are why a transcript is more than a readout: without the first, a misheard name
 * poisons everything cited from it; without the second, a recording is searchable and never
 * reaches a context pack, because packs are compiled from claims and the evidence they cite.
 */
async function bridgeCalls(page: Page) {
  return page.evaluate(
    () =>
      (
        window as unknown as {
          __BRIDGE_CALLS__: {
            command: string;
            args: { method?: string; path?: string; body?: string };
          }[];
        }
      ).__BRIDGE_CALLS__,
  );
}

async function openPlatingNote(page: Page) {
  await page.goto('/#/voice');
  const note = page.locator('.note').filter({ hasText: 'Plating hypothesis' });
  await note.getByRole('button', { name: /plating hypothesis/i }).click();
  return note;
}

test('a corrected line says so, and what the model heard is still there', async ({ page }) => {
  const note = await openPlatingNote(page);

  const marked = note.locator('.transcript__mark');
  await expect(marked).toHaveCount(1);
  // The model's own words are carried to the client, not left on the server: a reader deciding
  // whether to trust a transcript needs to see what a person changed.
  await expect(marked).toHaveAttribute('title', /capacity drip/i);
});

test('correcting a transcript sends only the lines that changed', async ({ page }) => {
  const note = await openPlatingNote(page);
  await note.getByRole('button', { name: /correct the words/i }).click();

  const fields = note.locator('.transcript__field');
  await expect(fields).toHaveCount(2);
  await fields.first().fill('The anode edge is where the plating begins.');

  await expect(note.getByText('1 line changed.')).toBeVisible();
  await note.getByRole('button', { name: /save corrections/i }).click();

  const calls = await bridgeCalls(page);
  const patch = calls.filter(
    (call) => call.command === 'brain_request' && call.args.method === 'PATCH',
  );
  expect(patch).toHaveLength(1);

  const body = JSON.parse(patch[0]!.args.body ?? '{}') as {
    segments: { id: string; content: string }[];
  };
  // The untouched line is not in the request. Sending the whole transcript back would make
  // every save look like an edit of every line in the journal.
  expect(body.segments).toHaveLength(1);
  expect(body.segments[0]?.id).toBe('seg-1');
  expect(body.segments[0]?.content).toBe('The anode edge is where the plating begins.');
});

test('citing a line proposes a claim that points at the seconds it came from', async ({ page }) => {
  const note = await openPlatingNote(page);

  await note.getByRole('button', { name: 'Cite' }).first().click();
  await note.getByRole('button', { name: /propose claim/i }).click();

  await expect(note.getByText(/accept it in review/i)).toBeVisible();

  const calls = await bridgeCalls(page);
  const proposal = calls.find(
    (call) => call.command === 'brain_request' && call.args.path === '/v1/claims/proposals',
  );
  expect(proposal).toBeDefined();

  const body = JSON.parse(proposal!.args.body ?? '{}') as {
    statement: string;
    mission_id?: string;
    support: { evidence_id: string; segment_id: string; excerpt: string }[];
  };
  // Both the recording and the line: one can be played back, the other is the span the claim
  // was actually drawn from.
  expect(body.support[0]?.evidence_id).toBe('ev-voice-1');
  expect(body.support[0]?.segment_id).toBe('seg-1');
  expect(body.support[0]?.excerpt).toBe('The anode edge is where the plating starts.');
  // A mission, or the pack it would have joined does not exist.
  expect(body.mission_id).toBeTruthy();
});

test('naming two voices sends every line with the speaker only', async ({ page }) => {
  const note = await openPlatingNote(page);
  await note.getByRole('button', { name: 'Name voices', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Name the voices' });
  await dialog.getByRole('textbox', { name: 'Voice 1' }).fill('Ines');
  await dialog.getByRole('textbox', { name: 'Voice 2' }).fill('Lucia');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);

  const patch = (await bridgeCalls(page)).filter((call) => call.args?.method === 'PATCH');
  expect(patch).toHaveLength(1);
  expect(JSON.parse(patch[0]!.args.body ?? '{}').segments).toEqual([
    { id: 'seg-1', speaker: 'Ines' },
    { id: 'seg-2', speaker: 'Lucia' },
  ]);
});

test('a voice label opens the naming by keyboard, and a failure keeps it open', async ({
  page,
}) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) =>
      command === 'brain_request' && args.method === 'PATCH'
        ? Promise.resolve({ status: 503, body: JSON.stringify({ title: 'Busy', status: 503 }) })
        : original(command, args);
  `);
  const note = await openPlatingNote(page);
  await note.getByRole('button', { name: 'Name Voice 2' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Name the voices' });
  await expect(dialog.getByRole('textbox', { name: 'Voice 2' })).toBeFocused();
  await page.keyboard.type('Lucia');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('The names were not saved');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('the invitation on a proposal opens the note with the dialog', async ({ page }) => {
  // A mission with a note linked to it, and a proposal read from that note.
  await page.addInitScript(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      const answer = await invoke(command, args);
      if (command !== 'brain_request' || !args.path.startsWith('/v1/missions/mission-1?')) {
        return answer;
      }
      const snapshot = JSON.parse(answer.body);
      snapshot.linked_note_count = 1;
      snapshot.suggested_notes = [];
      snapshot.entities = [];
      snapshot.linked_notes = [{
        evidence_id: 'ev-voice-1', title: 'Plating hypothesis', kind: 'audio',
        created_at: '2026-08-27T18:04:00Z', claims: [{
          id: 'c-voice', statement: 'speaker_2 saw the capacity drop',
          review_state: 'proposed', confidence: 0.8, needs_review_reason: null,
        }],
      }];
      return { ...answer, body: JSON.stringify(snapshot) };
    };
  `);
  await page.goto('/#/missions/mission-1');
  const card = page.locator('article', { hasText: 'saw the capacity drop' });
  await expect(card).toContainText('Voice 2 has no name yet.');
  await card.getByRole('link', { name: 'Name voices' }).click();
  await expect(page.getByRole('dialog', { name: 'Name the voices' })).toBeVisible();
});

/** The side panel for the selected point; its list of connections is the text version of the picture. */
const selectedPanel = (page: Page) => page.getByRole('complementary', { name: 'Selected point' });

/** Every point on screen is also a button in a list, so the drawing is never the only way in. */
async function pickFromList(page: Page, name: string) {
  await page.getByText(/Browse the \d+ points shown as a list/).click();
  await page.getByRole('button', { name, exact: true }).click();
}

test('the belief graph can be read without the picture', async ({ page }) => {
  await page.goto('/#/graph');

  // Every point is a control named by what it is, and selecting one lists its connections as
  // text: the drawing is never the only way to read the graph.
  await pickFromList(page, 'Claim: Hiring must finish by February.');
  const panel = selectedPanel(page);
  await expect(panel.getByText('Hiring must finish by February.').first()).toBeVisible();
  await expect(panel.getByText('rests on')).toBeVisible();
  // Evidence against a claim is named as such, never drawn as support.
  await expect(panel.getByText('counts against this:')).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Supplier email' })).toBeVisible();
  await panel.getByRole('button', { name: 'The launch is in March.' }).click();

  const premise = selectedPanel(page);
  await expect(premise.getByText('The launch is in March.').first()).toBeVisible();
  await expect(premise.getByRole('button', { name: 'Planning note' })).toBeVisible();
});

test('a person named by two claims joins them', async ({ page }) => {
  await page.goto('/#/graph');

  await pickFromList(page, 'Person: Mariana');
  const panel = selectedPanel(page);
  await expect(panel.getByRole('heading', { name: 'Person' })).toBeVisible();
  await expect(panel.getByText('names this:')).toHaveCount(2);
  await expect(panel.getByRole('button', { name: 'The launch is in March.' })).toBeVisible();
  await expect(
    panel.getByRole('button', { name: 'Hiring must finish by February.' }),
  ).toBeVisible();
});

test('the graph is drawn, searchable, filterable and keyboard-driven', async ({ page }) => {
  await page.goto('/#/graph');

  const canvas = page.locator('.graph-canvas canvas');
  await expect(canvas).toBeVisible();
  // Something was actually painted (not a blank surface). The first frame waits for layout,
  // so this asks until it appears instead of reading the canvas once.
  await expect
    .poll(() =>
      canvas.evaluate((el: HTMLCanvasElement) => {
        const data = el.getContext('2d')!.getImageData(0, 0, el.width, el.height).data;
        const first = [data[0], data[1], data[2]].join();
        for (let i = 0; i < data.length; i += 4 * 37)
          if ([data[i], data[i + 1], data[i + 2]].join() !== first) return true;
        return false;
      }),
    )
    .toBe(true);

  // Search finds a point and selects it.
  await page.getByLabel('Find a point in the graph').fill('mariana');
  await page.getByRole('option', { name: /Mariana/ }).click();
  await expect(selectedPanel(page).getByRole('heading', { name: 'Person' })).toBeVisible();

  // Escape clears the selection; arrow keys start one again.
  await page.locator('.graph-canvas').focus();
  await page.keyboard.press('Escape');
  await expect(selectedPanel(page)).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await expect(selectedPanel(page)).toBeVisible();

  // A filter chip hides a kind of point, and says so on the chip.
  const chip = page.getByRole('button', { name: /^Note or file/ });
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText(/\d+ of \d+ points/)).toContainText('7 of 7 points');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page.getByText(/\d+ of \d+ points/)).toContainText('9 of 9 points');

  // The legend explains the encoding, and the zoom controls are named.
  await page.getByRole('button', { name: /Legend/ }).click();
  await expect(page.getByRole('region', { name: 'Legend' })).toContainText('Contested');
  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fit to screen' })).toBeVisible();
});

/**
 * People, places and projects (core ADR 0025).
 *
 * The stub behind these is stateful: it applies renames, names, merges and splits, enforces
 * the 409s the real server does, and answers a repeated command id with the first result.
 * That is what lets these check outcomes (the list and the graph after a change) and not only
 * that a request went out.
 */
interface EntityLogEntry {
  op: string;
  id: string;
  command: string;
  applied: boolean;
}

const entityLog = (page: Page) =>
  page.evaluate(() => (window as unknown as { __ENTITY_LOG__: EntityLogEntry[] }).__ENTITY_LOG__);

/** An entity's card, found by its name and the space it lives in (names repeat across spaces). */
const entityRow = (page: Page, name: string, space = 'Engineering') =>
  page
    .locator('.entity')
    .filter({ has: page.getByRole('heading', { name, exact: true }) })
    .filter({ hasText: `Kept in: ${space}` });

test('the list shows each entity with its kind, claims, other names and space', async ({
  page,
}) => {
  await page.goto('/#/entities');
  await expect(page.getByRole('heading', { name: 'People, places and projects' })).toBeVisible();

  const mariana = entityRow(page, 'Mariana');
  await expect(mariana).toContainText('Person');
  await expect(mariana).toContainText('2 claims');
  await expect(mariana).toContainText('No other names.');

  const halcyon = entityRow(page, 'Halcyon');
  await expect(halcyon).toContainText('Project');
  await expect(halcyon.getByText('Project Halcyon')).toBeVisible();

  // The same name in two spaces is two entities, and the list says which is which.
  await expect(page.getByRole('heading', { name: 'Mariana', exact: true })).toHaveCount(2);
  await expect(entityRow(page, 'Mariana', 'Research')).toBeVisible();
});

test('the filter looks at names and other names, and says what it found', async ({ page }) => {
  await page.goto('/#/entities');
  const filter = page.getByLabel('Filter by name');

  await filter.fill('project halcyon');
  await expect(page.locator('.entity')).toHaveCount(1);
  await expect(entityRow(page, 'Halcyon')).toBeVisible();
  await expect(page.getByText('1 of 7 entities match “project halcyon”.')).toBeVisible();

  await filter.fill('INES');
  await expect(page.locator('.entity')).toHaveCount(2);

  await filter.fill('zzz');
  await expect(page.getByRole('heading', { name: 'Nothing matches' })).toBeVisible();
});

test('a list that cannot be read says so, and one that is cut short says that', async ({
  page,
}) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'brain_request' && args.path.startsWith('/v1/entities')) {
        return Promise.resolve({ status: 500, body: JSON.stringify({ title: 'Boom', status: 500, detail: 'The entity index is unavailable.' }) });
      }
      return original(command, args);
    };
  `);
  await page.goto('/#/entities');
  await expect(page.getByRole('alert')).toContainText('The entity index is unavailable.');
});

test('an empty list invites the next step', async ({ page }) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'brain_request' && args.path.startsWith('/v1/entities')) {
        return Promise.resolve({ status: 200, body: JSON.stringify({ items: [], truncated: false }) });
      }
      return original(command, args);
    };
  `);
  await page.goto('/#/entities');
  await expect(page.getByRole('heading', { name: 'No names yet' })).toBeVisible();
});

test('a truncated list says what is missing', async ({ page }) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      const result = await original(command, args);
      if (command === 'brain_request' && args.path.startsWith('/v1/entities?')) {
        return { status: 200, body: JSON.stringify({ ...JSON.parse(result.body), truncated: true }) };
      }
      return result;
    };
  `);
  await page.goto('/#/entities');
  await expect(page.getByText(/the rest are not listed here/i)).toBeVisible();
});

test('renaming changes the name, announces it and returns focus to the button', async ({
  page,
}) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Mariana').getByRole('button', { name: 'Rename “Mariana”' }).click();

  const dialog = page.getByRole('dialog', { name: 'Rename “Mariana”' });
  await expect(dialog.getByLabel('New name')).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Rename' })).toBeDisabled();
  await dialog.getByLabel('New name').fill('Mariana Costa');
  await dialog.getByRole('button', { name: 'Rename' }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('status').first()).toHaveText('Renamed to “Mariana Costa”.');
  await expect(entityRow(page, 'Mariana Costa')).toBeVisible();
  await expect(
    entityRow(page, 'Mariana Costa').getByRole('button', { name: 'Rename “Mariana Costa”' }),
  ).toBeFocused();
});

test('Escape closes the dialog without changing anything', async ({ page }) => {
  await page.goto('/#/entities');
  const opener = entityRow(page, 'Mariana').getByRole('button', { name: 'Rename “Mariana”' });
  await opener.click();
  await page.keyboard.press('Escape');

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await entityLog(page)).toEqual([]);
});

test('a name is only ever shown as text', async ({ page }) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Mariana').getByRole('button', { name: 'Rename “Mariana”' }).click();
  const markup = '<img src=x onerror="document.title=\'pwned\'"> Mariana';
  await page.getByLabel('New name').fill(markup);
  await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();

  await expect(page.getByRole('heading', { name: markup, exact: true })).toBeVisible();
  await expect(page.locator('.entity img')).toHaveCount(0);
  expect(await page.title()).not.toBe('pwned');
});

test('adding another name lists it, and adding one already held says nothing changed', async ({
  page,
}) => {
  await page.goto('/#/entities');
  const halcyon = entityRow(page, 'Halcyon');
  await halcyon.getByRole('button', { name: 'Add another name to “Halcyon”' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Halcyon Labs');
  await page.getByRole('dialog').getByRole('button', { name: 'Add name' }).click();

  await expect(page.getByRole('status').first()).toHaveText(
    '“Halcyon Labs” is now another name for “Halcyon”.',
  );
  await expect(halcyon.getByText('Halcyon Labs')).toBeVisible();

  await halcyon.getByRole('button', { name: 'Add another name to “Halcyon”' }).click();
  await page.getByLabel('Name', { exact: true }).fill('project halcyon');
  await page.getByRole('dialog').getByRole('button', { name: 'Add name' }).click();
  await expect(page.getByRole('status').first()).toContainText('nothing changed');
});

test('a name that belongs to another entity offers the merge, and does nothing until confirmed', async ({
  page,
}) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Ines').getByRole('button', { name: 'Rename “Ines”' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New name').fill('Ines Duarte');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();

  // The 409 names the owner and offers the merge instead of ending in a bare error.
  await expect(dialog.getByRole('alert')).toContainText('“Ines Duarte” already belongs to');
  expect(await entityLog(page)).toEqual([
    expect.objectContaining({ op: 'rename', applied: false }),
  ]);

  await dialog.getByRole('button', { name: /review merge into “Ines Duarte”/i }).click();
  await expect(
    dialog.getByRole('heading', { name: 'Merge “Ines” into “Ines Duarte”?' }),
  ).toBeVisible();
  // Which name stays, and that it can be undone.
  await expect(dialog).toContainText('“Ines Duarte” stays');
  await expect(dialog).toContainText('can be undone');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();

  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect((await entityLog(page)).filter((entry) => entry.op === 'merge')).toEqual([]);
  await expect(entityRow(page, 'Ines')).toBeVisible();
});

test('confirming the merge folds one entity into the other and moves focus on', async ({
  page,
}) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Ines').getByRole('button', { name: 'Rename “Ines”' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New name').fill('Ines Duarte');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await dialog.getByRole('button', { name: /review merge/i }).click();
  await dialog.getByRole('button', { name: 'Merge into “Ines Duarte”' }).click();

  await expect(page.getByRole('status').first()).toHaveText(
    '“Ines” is now another name for “Ines Duarte”.',
  );
  await expect(page.getByRole('heading', { name: 'Ines', exact: true })).toHaveCount(0);
  const survivor = entityRow(page, 'Ines Duarte');
  await expect(survivor.getByText('Ines', { exact: true })).toBeVisible();
  // The row the person was on is gone, so focus lands on the list rather than on the page top.
  await expect(page.getByRole('heading', { name: /^Entities/ })).toBeFocused();
});

test('merging by choosing offers only entities of the same space, and can be cancelled', async ({
  page,
}) => {
  await page.goto('/#/entities');
  const opener = entityRow(page, 'Porto').getByRole('button', {
    name: 'Merge “Porto” into another entity',
  });
  await opener.click();
  const dialog = page.getByRole('dialog');

  const options = await dialog.getByRole('option').allTextContents();
  expect(options.some((text) => text.startsWith('Mariana'))).toBe(true);
  expect(options.some((text) => text.startsWith('Lisbon'))).toBe(false);
  expect(options.some((text) => text.startsWith('Porto'))).toBe(false);

  await dialog.getByLabel('Merge into').selectOption({ label: 'Halcyon (Project, 2 claims)' });
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(dialog).toContainText('“Halcyon” stays');
  await dialog.getByRole('button', { name: 'Back' }).click();
  await expect(dialog.getByLabel('Merge into')).toHaveValue('en-halcyon');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await entityLog(page)).toEqual([]);
});

test('an entity with nothing in its space to merge into says so', async ({ page }) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Lisbon', 'Research')
    .getByRole('button', { name: 'Merge “Lisbon” into another entity' })
    .click();
  // Only “Mariana” shares its space, so it is offered; nothing from Engineering is.
  const options = await page.getByRole('dialog').getByRole('option').allTextContents();
  expect(options.filter((text) => !text.startsWith('Choose'))).toHaveLength(1);
});

test('separating a name makes it an entity again', async ({ page }) => {
  await page.goto('/#/entities');
  const halcyon = entityRow(page, 'Halcyon');
  await halcyon.getByRole('button', { name: 'Separate “Project Halcyon” from “Halcyon”' }).click();

  await expect(page.getByRole('status').first()).toContainText(
    '“Project Halcyon” is separate again',
  );
  await expect(entityRow(page, 'Project Halcyon')).toBeVisible();
  await expect(halcyon).toContainText('No other names.');
  await expect(halcyon.getByRole('heading', { name: 'Halcyon', exact: true })).toBeFocused();
});

test('a name an entity is shown under cannot be separated, and the page says to rename first', async ({
  page,
}) => {
  await page.goto('/#/entities');
  const porto = entityRow(page, 'Porto');

  // Porto Lab is already another name of Porto; renaming Porto to it is allowed.
  await porto.getByRole('button', { name: 'Rename “Porto”' }).click();
  await page.getByLabel('New name').fill('Porto Lab');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click();

  const labRow = entityRow(page, 'Porto Lab');
  await labRow.getByRole('button', { name: /^Separate “Porto Lab”/ }).click();
  await expect(labRow.getByRole('alert')).toContainText('Rename “Porto Lab” first');
  expect((await entityLog(page)).filter((entry) => entry.op === 'split')).toEqual([
    expect.objectContaining({ applied: false }),
  ]);
});

test('retrying after a lost response reuses the command id and applies once', async ({ page }) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Mariana').getByRole('button', { name: 'Rename “Mariana”' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New name').fill('Mariana Costa');

  await page.evaluate(() => {
    (window as unknown as { __DROP_NEXT_RESPONSE__: boolean }).__DROP_NEXT_RESPONSE__ = true;
  });
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('The network dropped.');

  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByRole('status').first()).toHaveText('Renamed to “Mariana Costa”.');

  const log = await entityLog(page);
  expect(log).toHaveLength(2);
  expect(log[0]?.command).toBe(log[1]?.command);
  expect(log.map((entry) => entry.applied)).toEqual([true, false]);
});

test('changing the input after a failure is a new action with a new command id', async ({
  page,
}) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Mariana').getByRole('button', { name: 'Rename “Mariana”' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New name').fill('Mariana Costa');
  await page.evaluate(() => {
    (window as unknown as { __DROP_NEXT_RESPONSE__: boolean }).__DROP_NEXT_RESPONSE__ = true;
  });
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();

  await dialog.getByLabel('New name').fill('Mariana Souza');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByRole('status').first()).toHaveText('Renamed to “Mariana Souza”.');

  const log = await entityLog(page);
  expect(log).toHaveLength(2);
  expect(log[0]?.command).not.toBe(log[1]?.command);
});

test('pressing a button twice sends the change once', async ({ page }) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Mariana').getByRole('button', { name: 'Rename “Mariana”' }).click();
  await page.getByLabel('New name').fill('Mariana Costa');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Rename', exact: true })
    .dblclick({ force: true })
    .catch(() => undefined);

  await expect(page.getByRole('status').first()).toHaveText('Renamed to “Mariana Costa”.');
  expect((await entityLog(page)).filter((entry) => entry.applied)).toHaveLength(1);
});

test('the graph shows the name an entity has after a merge, and leads to the entity', async ({
  page,
}) => {
  await page.goto('/#/graph');
  // Every point on screen is also a button in the list under the picture.
  const node = (name: string) => page.getByRole('button', { name: `Person: ${name}`, exact: true });
  await page.locator('.graph-list summary').click();
  await expect(node('Ines')).toBeVisible();

  await node('Mariana').click();
  await selectedPanel(page).getByRole('link', { name: 'Rename, merge or add names' }).click();
  await expect(page).toHaveURL(/#\/entities\?entity=en-mariana$/);
  await expect(entityRow(page, 'Mariana')).toContainText('Opened from the graph');
  await expect(entityRow(page, 'Mariana').getByRole('heading', { name: 'Mariana' })).toBeFocused();

  await entityRow(page, 'Ines')
    .getByRole('button', { name: 'Merge “Ines” into another entity' })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Merge into').selectOption({ label: 'Ines Duarte (Person, 1 claim)' });
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await dialog.getByRole('button', { name: 'Merge into “Ines Duarte”' }).click();
  await expect(page.getByRole('status').first()).toContainText('is now another name');

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Belief map' })
    .click();
  await page.locator('.graph-list summary').click();
  await expect(node('Ines Duarte')).toBeVisible();
  await expect(node('Ines')).toHaveCount(0);
  await node('Ines Duarte').click();
  // Both claims meet at the surviving name.
  await expect(selectedPanel(page).getByText('names this:')).toHaveCount(2);
});

test('the entities page names the buttons and fields a person has to reach by keyboard', async ({
  page,
}) => {
  await page.goto('/#/entities');
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Entities' }),
  ).toBeVisible();
  await expect(page.getByLabel('Filter by name')).toBeVisible();

  // Every control in a row is a real button with a name that says which entity it acts on.
  const row = entityRow(page, 'Halcyon');
  for (const button of await row.getByRole('button').all()) {
    const name = await button.getAttribute('aria-label');
    expect(name).toContain('Halcyon');
  }

  await row.getByRole('button', { name: 'Rename “Halcyon”' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Rename “Halcyon”' })).toBeVisible();
  // The dialog is modal: tabbing around it never reaches the page behind.
  for (let i = 0; i < 6; i += 1) await page.keyboard.press('Tab');
  const inside = await page.evaluate(() => document.activeElement?.closest('dialog') !== null);
  expect(inside).toBe(true);
});

const dropNextResponse = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { __DROP_NEXT_RESPONSE__: boolean }).__DROP_NEXT_RESPONSE__ = true;
  });

test('a name given up by a rename still belongs to the entity that had it', async ({ page }) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Mariana').getByRole('button', { name: 'Rename “Mariana”' }).click();
  await page.getByLabel('New name').fill('Mariana Costa');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(entityRow(page, 'Mariana Costa')).toBeVisible();

  // The persistent key of the old name did not move with the display name, so asking for
  // "Mariana" on another entity collides with the renamed one and offers the merge.
  await entityRow(page, 'Ines').getByRole('button', { name: 'Rename “Ines”' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New name').fill('mariana');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('already belongs to “Mariana Costa”');
  await expect(
    dialog.getByRole('button', { name: 'Review merge into “Mariana Costa”' }),
  ).toBeVisible();
});

test('an offered merge disappears when the name is edited', async ({ page }) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Ines').getByRole('button', { name: 'Rename “Ines”' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New name').fill('Ines Duarte');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(dialog.getByRole('button', { name: /review merge/i })).toBeVisible();

  await dialog.getByLabel('New name').fill('Ines Duart');
  await expect(dialog.getByRole('button', { name: /review merge/i })).toHaveCount(0);
});

test('a merge the server refuses shows its reason and refreshes the list', async ({ page }) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'brain_request' && args.path.endsWith('/merge')) {
        return Promise.resolve({ status: 409, body: JSON.stringify({ title: 'Conflict', status: 409, detail: 'Both must be roots, and different.' }) });
      }
      return original(command, args);
    };
  `);
  await page.goto('/#/entities');
  const lists = async () =>
    (
      await page.evaluate(
        () =>
          (window as unknown as { __BRIDGE_CALLS__: { args: { path?: string } }[] })
            .__BRIDGE_CALLS__,
      )
    ).filter((call) => call.args.path?.startsWith('/v1/entities?')).length;
  await expect(entityRow(page, 'Ines')).toBeVisible();

  await entityRow(page, 'Ines')
    .getByRole('button', { name: 'Merge “Ines” into another entity' })
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Merge into').selectOption({ label: 'Ines Duarte (Person, 1 claim)' });
  await dialog.getByRole('button', { name: 'Continue' }).click();
  const before = await lists();
  await dialog.getByRole('button', { name: 'Merge into “Ines Duarte”' }).click();

  await expect(dialog.getByRole('alert')).toContainText('Both must be roots, and different.');
  await expect.poll(lists).toBeGreaterThan(before);
});

test('asking for a name again after another rename is a new request, not a replay', async ({
  page,
}) => {
  await page.goto('/#/entities');
  await entityRow(page, 'Mariana').getByRole('button', { name: 'Rename “Mariana”' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('New name').fill('Mariana Costa');
  await dropNextResponse(page);
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('The network dropped.');

  // It did take effect, and the list says so while the dialog stays open.
  await expect(entityRow(page, 'Mariana Costa')).toBeVisible();
  await dialog.getByLabel('New name').fill('Mariana Souza');
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(entityRow(page, 'Mariana Souza')).toBeVisible();

  await entityRow(page, 'Mariana Souza')
    .getByRole('button', { name: /^Rename/ })
    .click();
  await page.getByLabel('New name').fill('Mariana Costa');
  await page.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(entityRow(page, 'Mariana Costa')).toBeVisible();

  const log = await entityLog(page);
  expect(log.map((entry) => entry.applied)).toEqual([true, true, true]);
  expect(new Set(log.map((entry) => entry.command)).size).toBe(3);
});

test('merge, separate, merge again sends three different commands', async ({ page }) => {
  await page.goto('/#/entities');
  const merge = async () => {
    await entityRow(page, 'Ines')
      .getByRole('button', { name: 'Merge “Ines” into another entity' })
      .click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Merge into').selectOption({ label: 'Ines Duarte (Person, 1 claim)' });
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await dialog.getByRole('button', { name: 'Merge into “Ines Duarte”' }).click();
  };

  await entityRow(page, 'Ines')
    .getByRole('button', { name: 'Merge “Ines” into another entity' })
    .click();
  const first = page.getByRole('dialog');
  await first.getByLabel('Merge into').selectOption({ label: 'Ines Duarte (Person, 1 claim)' });
  await first.getByRole('button', { name: 'Continue' }).click();
  await dropNextResponse(page);
  await first.getByRole('button', { name: 'Merge into “Ines Duarte”' }).click();
  // The merge happened but the answer was lost; the refreshed list shows it.
  await expect(entityRow(page, 'Ines')).toHaveCount(0);

  await entityRow(page, 'Ines Duarte')
    .getByRole('button', { name: 'Separate “Ines” from “Ines Duarte”' })
    .click();
  await expect(entityRow(page, 'Ines')).toBeVisible();
  await merge();
  await expect(page.getByRole('status').first()).toContainText('is now another name');

  const log = await entityLog(page);
  expect(log.map((entry) => `${entry.op}:${entry.applied}`)).toEqual([
    'merge:true',
    'split:true',
    'merge:true',
  ]);
  expect(new Set(log.map((entry) => entry.command)).size).toBe(3);
});

test('an older list response never replaces a newer one', async ({ page }) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    let lists = 0;
    window.__RELEASE_OLD_LIST__ = null;
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      const result = await original(command, args);
      if (command === 'brain_request' && args.path.startsWith('/v1/entities?')) {
        lists += 1;
        // The second read is answered late, with what the server held when it was asked.
        if (lists === 2) await new Promise((resolve) => { window.__RELEASE_OLD_LIST__ = resolve; });
      }
      return result;
    };
  `);
  await page.goto('/#/entities');
  const rename = async (from: string, to: string) => {
    await entityRow(page, from)
      .getByRole('button', { name: `Rename “${from}”` })
      .click();
    await page.getByLabel('New name').fill(to);
    await page.getByRole('dialog').getByRole('button', { name: 'Rename', exact: true }).click();
  };
  await rename('Mariana', 'Mariana Costa');
  await rename('Mariana', 'Mariana Souza');
  await expect(entityRow(page, 'Mariana Souza')).toBeVisible();

  await page.evaluate(() =>
    (window as unknown as { __RELEASE_OLD_LIST__: () => void }).__RELEASE_OLD_LIST__(),
  );
  await page.waitForTimeout(300);
  await expect(entityRow(page, 'Mariana Souza')).toBeVisible();
  await expect(entityRow(page, 'Mariana Costa')).toHaveCount(0);
});

test('a link to an entity that is not there says so even when the list is empty', async ({
  page,
}) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'brain_request' && args.path.startsWith('/v1/entities')) {
        return Promise.resolve({ status: 200, body: JSON.stringify({ items: [], truncated: false }) });
      }
      return original(command, args);
    };
  `);
  await page.goto('/#/entities?entity=en-gone');
  await expect(page.getByRole('heading', { name: 'No names yet' })).toBeVisible();
  await expect(page.getByText(/That entity is not in this list/)).toBeVisible();
});

/** Finding names in claims made before entities existed (POST /v1/entities/backfill). */
const backfillCalls = async (page: Page) =>
  (
    await page.evaluate(
      () =>
        (window as unknown as { __ENTITY_LOG__: { op: string; spaces?: string[] }[] })
          .__ENTITY_LOG__,
    )
  ).filter((entry) => entry.op === 'backfill');

test('finding names queues the claims, says it runs in the background, and the refresh shows the result', async ({
  page,
}) => {
  await page.goto('/#/entities');
  await expect(entityRow(page, 'Halcyon')).toBeVisible();
  await page.getByRole('button', { name: 'Find names in older claims' }).click();

  const status = page.getByRole('status').first();
  await expect(status).toContainText('3 claims queued');
  await expect(status).toContainText('in the background');
  // Only the space this session can write to is sent; the read-only one is left out.
  expect((await backfillCalls(page))[0]?.spaces).toEqual(['space-1']);
  await expect(page.getByText('Organizations you can only read are left out.')).toBeVisible();

  // The worker has not been waited for: nothing new is listed until the list is read again.
  await expect(page.getByRole('heading', { name: 'Tiago Reis' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Refresh list' }).click();
  await expect(page.getByRole('heading', { name: 'Tiago Reis' })).toBeVisible();
  await expect(status).toHaveText('List refreshed.');
});

test('with nothing to queue it says so instead of claiming work', async ({ page }) => {
  await page.goto('/#/entities');
  await expect(entityRow(page, 'Halcyon')).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { __BACKFILL_BACKLOG__: number }).__BACKFILL_BACKLOG__ = 0;
  });
  await page.getByRole('button', { name: 'Find names in older claims' }).click();
  await expect(page.getByRole('status').first()).toContainText('Nothing to queue');
  await expect(page.getByRole('status').first()).not.toContainText('queued.');
});

test('the action is there when the list is empty', async ({ page }) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'brain_request' && args.method === 'GET' && args.path.startsWith('/v1/entities')) {
        return Promise.resolve({ status: 200, body: JSON.stringify({ items: [], truncated: false }) });
      }
      return original(command, args);
    };
  `);
  await page.goto('/#/entities');
  await expect(page.getByRole('heading', { name: 'No names yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Find names in older claims' }).click();
  await expect(page.getByRole('status').first()).toContainText('3 claims queued');
});

test('a refused backfill shows the server’s reason', async ({ page }) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'brain_request' && args.path === '/v1/entities/backfill') {
        return Promise.resolve({ status: 403, body: JSON.stringify({ title: 'Forbidden', status: 403, detail: 'Finding names needs a user session.' }) });
      }
      return original(command, args);
    };
  `);
  await page.goto('/#/entities');
  await page.getByRole('button', { name: 'Find names in older claims' }).click();
  await expect(page.getByRole('alert')).toContainText('Finding names needs a user session.');
  await expect(page.getByRole('button', { name: 'Find names in older claims' })).toBeEnabled();
});

test('pressing the button twice queues once', async ({ page }) => {
  await page.goto('/#/entities');
  await expect(entityRow(page, 'Halcyon')).toBeVisible();
  await page
    .getByRole('button', { name: 'Find names in older claims' })
    .dblclick({ force: true })
    .catch(() => undefined);
  await expect(page.getByRole('status').first()).toContainText('3 claims queued');
  expect(await backfillCalls(page)).toHaveLength(1);
});

test('a session that can only read is told why finding names is unavailable', async ({ page }) => {
  await page.addInitScript(`
    const original = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      const result = await original(command, args);
      if (command === 'brain_request' && args.path === '/v1/me') {
        const me = JSON.parse(result.body);
        me.spaces.forEach((space) => { space.role = 'reader'; });
        return { status: 200, body: JSON.stringify(me) };
      }
      return result;
    };
  `);
  await page.goto('/#/entities');
  await expect(page.getByRole('button', { name: 'Find names in older claims' })).toBeDisabled();
  await expect(page.getByText(/finding names needs write access/)).toBeVisible();
});

// --- Home ---------------------------------------------------------------------------------

test('home says how many things need you and lists them most urgent first', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^\d+ things? needs? you\.$/);

  const needs = page.getByRole('region', { name: 'Needs you' }).getByRole('listitem');
  // A claim in doubt outranks a proposal, which outranks an open question.
  await expect(needs.nth(0)).toContainText('claim in doubt');
  await expect(needs.nth(1)).toContainText(/proposals? to review/);
  await expect(needs.nth(2)).toContainText('2open questions');

  await needs.nth(2).getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Open questions', level: 1 })).toBeVisible();
  await expect(page.getByText('Does the effect hold below 10 °C?')).toBeVisible();
});

test('a source home could not read says so instead of showing zero', async ({ page }) => {
  await page.goto('/');
  // The stub has no inbox, so its count is unknown, not 0.
  const inbox = page.getByRole('link', { name: /^Inbox: not checked yet/ });
  await expect(inbox).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('All caught up.');
});

test('home shows the notes spine with each note’s state and leads to the note', async ({
  page,
}) => {
  await page.goto('/');
  const notes = page.getByRole('region', { name: 'Notes' });
  await expect(notes.getByText('Plating hypothesis')).toBeVisible();
  await expect(notes.getByText('Transcribing')).toBeVisible();
  await expect(notes.getByText('2 voices')).toBeVisible();

  await notes.getByRole('link', { name: /Plating hypothesis/ }).click();
  await expect(page).toHaveURL(/#\/voice\?open=ev-voice-1/);
  await expect(page.getByRole('button', { name: /Plating hypothesis/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
});

test('a written note is saved from the home dock into a space that can take it', async ({
  page,
}) => {
  await page.goto('/');
  const dock = page.getByRole('complementary', { name: 'Capture' });
  // Research is read-only for this session, so it is not offered.
  await expect(dock.getByRole('option', { name: 'Research' })).toHaveCount(0);
  await expect(dock.getByRole('button', { name: 'Record a voice note' })).toBeVisible();

  const save = dock.getByRole('button', { name: 'Save note' });
  await expect(save).toBeDisabled();
  await dock.getByLabel('Write a note').fill('Plating starts at the anode edge.');
  await save.click();
  await expect(dock.getByRole('status').filter({ hasText: 'Saved to Engineering' })).toBeVisible();
  await expect(dock.getByLabel('Write a note')).toHaveValue('');

  const captures = (await bridgeCalls(page)).filter(
    (call) => call.command === 'brain_request' && call.args.path === '/v1/captures',
  );
  expect(captures).toHaveLength(1);
  expect(JSON.parse(captures[0]!.args.body ?? '{}')).toMatchObject({
    space_id: 'space-1',
    text: 'Plating starts at the anode edge.',
  });
});

test('the missions strip leads to a mission and offers a new one', async ({ page }) => {
  await page.goto('/');
  const missions = page.getByRole('region', { name: /Missions/ });
  await expect(missions.getByRole('link', { name: /New mission/ })).toBeVisible();
  await missions.getByRole('link', { name: /Cell degradation review/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Cell degradation review', level: 1 }),
  ).toBeVisible();
});

// --- Missions -----------------------------------------------------------------------------

test('creating a mission asks three plain questions and opens the new mission', async ({
  page,
}) => {
  await page.goto('/#/missions');
  await page.getByRole('button', { name: 'New mission' }).click();
  const create = page.getByRole('button', { name: 'Create mission' });
  await expect(create).toBeDisabled();
  await expect(page.getByText('Organization', { exact: true })).toBeVisible();
  await page.getByLabel('What is it called?').fill('Cell degradation review');
  await page.getByLabel('What are you trying to do?').fill('Find the cause.');
  await create.click();
  await expect(page).toHaveURL(/#\/missions\/mission-1$/);
});

test('a mission offers only the moves its state allows, and asks why before blocking', async ({
  page,
}) => {
  await page.goto('/#/missions/mission-1');
  const state = page.getByRole('region', { name: 'Mission state' });
  await expect(state.getByText('Active', { exact: true })).toBeVisible();
  await expect(state.getByRole('button', { name: 'Start' })).toHaveCount(0);

  await state.getByRole('button', { name: 'Mark blocked' }).click();
  const confirm = state.getByRole('button', { name: 'Mark blocked' });
  await expect(confirm).toBeDisabled();
  await state.getByRole('textbox').fill('Waiting for the second rig');
  await confirm.click();

  const moves = (await bridgeCalls(page)).filter(
    (call) => call.command === 'brain_request' && call.args.path?.endsWith('/transitions'),
  );
  expect(moves).toHaveLength(1);
  expect(JSON.parse(moves[0]!.args.body ?? '{}')).toMatchObject({
    to_state: 'blocked',
    reason: 'Waiting for the second rig',
  });
});

test('an open question is answered in place', async ({ page }) => {
  await page.goto('/#/questions');
  await page.getByRole('button', { name: 'Answer' }).first().click();
  await page.getByLabel(/Answer to: Does the effect hold/).fill('Yes, down to 5 °C.');
  await page.getByRole('button', { name: 'Save answer' }).click();

  const answers = (await bridgeCalls(page)).filter(
    (call) => call.command === 'brain_request' && call.args.path === '/v1/open-loops/loop-1/answer',
  );
  expect(answers).toHaveLength(1);
});

/** Accounts on the desktop (core ADR 0026): Rust signs in, so the WebView holds no token. */
const calls = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __BRIDGE_CALLS__: { command: string; args: unknown }[] })
        .__BRIDGE_CALLS__,
  );

test('a password sign-in is made by the app, to the address typed', async ({ page }) => {
  await page.addInitScript(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) =>
      command === 'session_status'
        ? Promise.resolve({ connected: false, base_url: null, organization_id: null })
        : invoke(command, args);
  `);
  await page.goto('/');
  await page.getByLabel('Server address').fill('192.168.1.20:8080');
  await expect(page.getByText(/this connection is not encrypted/i)).toBeVisible();
  await page.getByLabel('Username').fill('ines');
  await page.getByLabel('Password', { exact: true }).fill('not the password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('That username or password is not correct.');

  await page.getByLabel('Password', { exact: true }).fill('correct horse battery');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();

  const login = (await calls(page)).filter((call) => call.command === 'session_login').at(-1);
  expect(login?.args).toEqual({
    baseUrl: 'http://192.168.1.20:8080',
    username: 'ines',
    password: 'correct horse battery',
  });
  // Only the address is remembered, and no request from the interface carries the password.
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('horse');
  const requests = (await calls(page)).filter((call) => call.command === 'brain_request');
  expect(JSON.stringify(requests)).not.toContain('horse');
});

test('a refused session returns to sign-in and forgets the credential', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.evaluate(() => {
    const internals = (
      window as unknown as {
        __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> };
      }
    ).__TAURI_INTERNALS__;
    const invoke = internals.invoke;
    internals.invoke = (command, args) =>
      command === 'brain_request'
        ? Promise.resolve({ status: 401, body: '{"title":"Unauthenticated","status":401}' })
        : invoke(command, args);
  });
  await page.getByRole('link', { name: /audit/i }).click();
  await expect(page.getByText(/your session ended/i)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  expect((await calls(page)).some((call) => call.command === 'session_sign_out')).toBe(true);
});

test('a removal that answers with nothing is not reported as a failure', async ({ page }) => {
  await page.addInitScript(`
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = (command, args) => {
      if (command === 'brain_request' && args.path.endsWith('/leave')) {
        window.__LEFT__ = true;
        return Promise.resolve({ status: 204, body: '' });
      }
      if (command === 'brain_request' && args.path.endsWith('/members')) {
        return Promise.resolve({ status: 200, body: '{"items":[],"next_cursor":null}' });
      }
      // The invite form reads who else there is.
      if (command === 'brain_request' && args.path === '/v1/people') {
        return Promise.resolve({ status: 200, body: '{"items":[],"next_cursor":null}' });
      }
      return invoke(command, args);
    };
  `);
  await page.goto('/#/spaces');
  await page.getByRole('button', { name: 'Leave Research' }).click();
  await page.getByRole('button', { name: 'Leave organization' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as { __LEFT__?: boolean }).__LEFT__))
    .toBe(true);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
