/**
 * A stand-in for the Tauri IPC boundary.
 *
 * The Rust side has its own tests (`cargo test`) covering containment, grants, scanning and
 * URL handling. What those cannot cover is the interface: whether a changed file actually
 * reads as changed, whether a folder with no capture grant offers no way to capture, whether
 * the disclosure bar names where the bytes are going.
 *
 * So these tests run the real production bundle in a browser with the IPC boundary replaced.
 * Everything above `invoke` is the shipped code; everything below it is this file.
 */

export const ME = {
  user: { id: 'u1', display_name: 'Alice Meridian', email: 'alice@example.test' },
  organizations: [{ id: 'org-1', name: 'Acme', slug: 'acme' }],
  spaces: [
    { id: 'space-1', name: 'Engineering', organization_id: 'org-1', role: 'owner' },
    { id: 'space-2', name: 'Research', organization_id: 'org-1', role: 'reader' },
  ],
  device_id: 'device-1',
};

/**
 * Two voice notes: one transcribed with two voices, one still waiting.
 *
 * Both states matter. A note is durable and playable the moment its upload finishes, and the
 * transcript follows — or never arrives, on an installation with no transcription provider
 * (ADR 0018). The interface must render the wait rather than hide the note.
 */
export const VOICE_NOTES = [
  {
    id: 'ev-voice-1',
    space_id: 'space-1',
    title: 'Plating hypothesis',
    media_type: 'audio/webm',
    byte_size: 48_000,
    ingest_state: 'segmented',
    ingest_error: null,
    duration_ms: 9000,
    language: 'en',
    speaker_count: 2,
    transcript_confidence: 0.91,
    transcript_edited_at: null,
    diarization_unavailable: false,
    created_at: '2026-08-27T18:04:00Z',
    occurred_at: '2026-08-27T18:03:51Z',
    sensitivity: 'internal',
  },
  {
    id: 'ev-voice-2',
    space_id: 'space-1',
    title: 'Quick reminder',
    media_type: 'audio/webm',
    byte_size: 6000,
    ingest_state: 'parsed',
    ingest_error: null,
    duration_ms: 2000,
    language: null,
    speaker_count: null,
    transcript_confidence: null,
    transcript_edited_at: null,
    diarization_unavailable: false,
    created_at: '2026-08-27T19:00:00Z',
    occurred_at: null,
    sensitivity: 'internal',
  },
];

export const VOICE_DETAIL = {
  ...VOICE_NOTES[0],
  transcript: [
    {
      id: 'seg-1',
      ordinal: 0,
      content: 'The anode edge is where the plating starts.',
      start_ms: 0,
      end_ms: 3200,
      speaker: 'speaker_1',
      original_content: null,
      original_speaker: null,
      edited_at: null,
    },
    {
      // Corrected by a person, so the interface has something to mark and something to offer
      // to restore. `original_content` is what the model produced (§3.9).
      id: 'seg-2',
      ordinal: 1,
      content: 'Agreed, and it tracks with the capacity drop.',
      start_ms: 3600,
      end_ms: 9000,
      speaker: 'speaker_2',
      original_content: 'Agreed, and it tracks with the capacity drip.',
      original_speaker: 'speaker_2',
      edited_at: '2026-08-27T18:20:00Z',
    },
  ],
};

export const FOLDERS = [
  {
    id: 'folder-notes',
    label: 'field-notes',
    path: '/home/alice/field-notes',
    grants: { read: true, capture: true, git: false },
    added_at: '2026-08-01T09:00:00Z',
    space_id: 'space-1',
    present: true,
  },
  {
    id: 'folder-archive',
    label: 'archive',
    path: '/home/alice/archive',
    grants: { read: true, capture: false, git: false },
    added_at: '2026-08-02T09:00:00Z',
    space_id: null,
    present: true,
  },
  {
    id: 'folder-repo',
    label: 'cell-model',
    path: '/home/alice/src/cell-model',
    grants: { read: true, capture: true, git: true },
    added_at: '2026-08-03T09:00:00Z',
    space_id: 'space-2',
    present: true,
  },
  {
    id: 'folder-external',
    label: 'external-drive',
    path: '/media/alice/external-drive',
    grants: { read: true, capture: true, git: false },
    added_at: '2026-07-14T09:00:00Z',
    space_id: 'space-2',
    present: false,
  },
];

/** One file in each of the four standings, so the rail vocabulary is exercised end to end. */
export const CHANGESET = {
  scanned_at: '2026-08-28T07:15:00Z',
  skipped: { 'too large': 2, 'not text': 1 },
  entries: [
    {
      path: 'interviews/2026-08-14-lundqvist.md',
      size: 18_400,
      modified: '2026-08-27T18:04:00Z',
      sha256: 'c81e728d9d4c2f636f067f89cc14862c9b5f2a01d7e4b8c30a1f6d5e2b9c7a83',
      text: true,
      standing: 'changed',
      evidence_id: 'ev-1',
      captured_at: '2026-08-20T10:00:00Z',
      blocked: null,
    },
    {
      path: 'inbox/thermal-runaway.md',
      size: 3_120,
      modified: '2026-08-28T06:40:00Z',
      sha256: 'eccbc87e4b5ce2fe28308fd9f2a7baf3a1d4e6c8b0927f3e5a6d1c4b8e2f7a90',
      text: true,
      standing: 'new',
      evidence_id: null,
      captured_at: null,
      blocked: null,
    },
    {
      path: 'reference/battery-chemistry.md',
      size: 41_900,
      modified: '2026-08-11T12:00:00Z',
      sha256: 'a87ff679a2f3e71d9181a67b7542122c4f2e8d6b1a9c3e5f7d0b2a4c6e8f0a12',
      text: true,
      standing: 'captured',
      evidence_id: 'ev-2',
      captured_at: '2026-08-11T12:30:00Z',
      blocked: null,
    },
    {
      path: 'inbox/scratch.md',
      size: 900,
      modified: null,
      sha256: '',
      text: false,
      standing: 'gone',
      evidence_id: 'ev-3',
      captured_at: '2026-08-05T08:00:00Z',
      blocked: 'No longer on disk. The evidence it produced is unaffected.',
    },
    {
      path: 'assets/spectrogram.png',
      size: 240_000,
      modified: '2026-08-19T15:00:00Z',
      sha256: 'd41d8cd98f00b204e9800998ecf8427e6a1b3c5d7e9f0a2b4c6d8e0f1a3b5c7d',
      text: false,
      standing: 'new',
      evidence_id: null,
      captured_at: null,
      blocked: 'Not a text file. Only text capture is implemented (§11.1).',
    },
  ],
};

const MISSIONS = {
  items: [
    {
      id: 'mission-1',
      space_id: 'space-1',
      title: 'Cell degradation review',
      objective: 'Establish why pack capacity falls off after 400 cycles.',
      state: 'active',
      priority: 1,
      due_at: null,
      updated_at: '2026-08-27T19:00:00Z',
      open_loop_count: '2',
      claims_needing_review: '1',
    },
  ],
};

/** What the mission screen and the open-questions list read for the one mission above. */
export const MISSION_SNAPSHOT = {
  mission: {
    id: 'mission-1',
    organization_id: 'org-1',
    space_id: 'space-1',
    intent_id: null,
    title: 'Cell degradation review',
    objective: 'Establish why pack capacity falls off after 400 cycles.',
    definition_of_done: 'A cause is named and two tests agree with it.',
    state: 'active',
    state_reason: null,
    priority: 1,
    due_at: null,
    closed_at: null,
    created_by: 'u1',
    created_at: '2026-08-01T09:00:00Z',
    updated_at: '2026-08-27T19:00:00Z',
    sensitivity: 'internal',
  },
  revision: 12,
  open_loops: [
    {
      id: 'loop-1',
      question: 'Does the effect hold below 10 °C?',
      loop_type: 'question',
      blocked_on: null,
      due_at: null,
    },
    {
      id: 'loop-2',
      question: 'Cycling data from the second rig',
      loop_type: 'waiting_on',
      blocked_on: 'Porto lab',
      due_at: null,
    },
  ],
  recent_decisions: [],
  verified_claims: [
    { id: 'claim-held', statement: 'Capacity falls faster after 400 cycles.', confidence: 0.9 },
  ],
  claims_needing_review: [],
  open_contradictions: [],
  artifacts: [],
};

const MISSION_TIMELINE = {
  items: [
    {
      sequence: 1,
      event_type: 'mission.created',
      aggregate_type: 'mission',
      aggregate_id: 'mission-1',
      actor_id: 'u1',
      occurred_at: '2026-08-01T09:00:00Z',
      payload: {},
    },
    {
      sequence: 4,
      event_type: 'claim.accepted',
      aggregate_type: 'claim',
      aggregate_id: 'claim-held',
      actor_id: 'u1',
      occurred_at: '2026-08-20T10:00:00Z',
      payload: {},
    },
  ],
};

const GRAPH = {
  nodes: [
    {
      id: 'cl-premise',
      kind: 'claim',
      label: 'The launch is in March.',
      space_id: 'sp-1',
      detail: 'fact',
      at: '2026-12-01T10:00:00Z',
    },
    {
      id: 'cl-derived',
      kind: 'claim',
      label: 'Hiring must finish by February.',
      space_id: 'sp-1',
      detail: 'commitment',
      at: '2026-12-02T10:00:00Z',
    },
    {
      id: 'ev-plan',
      kind: 'evidence',
      label: 'Planning note',
      space_id: 'sp-1',
      detail: 'user',
      at: '2026-11-30T10:00:00Z',
    },
    {
      id: 'ev-mail',
      kind: 'evidence',
      label: 'Supplier email',
      space_id: 'sp-1',
      detail: 'user',
      at: '2026-12-03T10:00:00Z',
    },
    {
      id: 'en-mariana',
      kind: 'entity',
      label: 'Mariana',
      space_id: 'sp-1',
      detail: 'person',
      at: '2026-12-01T10:00:00Z',
    },
  ],
  edges: [
    { source: 'ev-plan', target: 'cl-premise', kind: 'supports', detail: 'supports' },
    { source: 'ev-mail', target: 'cl-derived', kind: 'refutes', detail: 'refutes' },
    { source: 'cl-derived', target: 'cl-premise', kind: 'depends_on', detail: 'derived_from' },
    { source: 'cl-premise', target: 'en-mariana', kind: 'mentions', detail: null },
    { source: 'cl-derived', target: 'en-mariana', kind: 'mentions', detail: null },
  ],
  truncated: false,
};

const REVIEW_QUEUE = {
  items: [
    {
      id: 'claim-1',
      space_id: 'space-1',
      mission_id: 'mission-1',
      statement: 'Capacity fade above 400 cycles is dominated by lithium plating at the anode.',
      claim_type: 'causal',
      review_state: 'accepted',
      confidence: 0.72,
      source_type: 'model',
      model_id: 'local/qwen3-32b',
      needs_review_reason: 'A premise beneath this was corrected.',
      needs_review_since: '2026-08-27T18:10:00Z',
      created_at: '2026-08-20T10:05:00Z',
      support_count: '3',
    },
    {
      id: 'claim-2',
      space_id: 'space-1',
      mission_id: 'mission-1',
      statement: 'Charging above 0.8C at low temperature accelerates the effect.',
      claim_type: 'causal',
      review_state: 'proposed',
      confidence: 0.44,
      source_type: 'model',
      model_id: 'local/qwen3-32b',
      needs_review_reason: null,
      needs_review_since: null,
      created_at: '2026-08-27T18:12:00Z',
      support_count: '1',
    },
  ],
};

/**
 * The entity rows the stub starts from. A row with `merged_into` set is another name for that
 * row, exactly as in core ADR 0025; the list shows roots and folds the rest into `other_names`.
 *
 * Invented names only. "Mariana" exists in both spaces on purpose: the list must say which
 * space each belongs to, and a merge must only ever offer targets from the same one.
 */
export const ENTITY_ROWS = [
  {
    id: 'en-mariana',
    space_id: 'space-1',
    name: 'Mariana',
    kind: 'person',
    merged_into: null,
    claims: ['cl-premise', 'cl-derived'],
  },
  {
    id: 'en-ines-duarte',
    space_id: 'space-1',
    name: 'Ines Duarte',
    kind: 'person',
    merged_into: null,
    claims: ['cl-derived'],
  },
  {
    id: 'en-ines',
    space_id: 'space-1',
    name: 'Ines',
    kind: 'person',
    merged_into: null,
    claims: ['cl-premise'],
  },
  {
    id: 'en-halcyon',
    space_id: 'space-1',
    name: 'Halcyon',
    kind: 'project',
    merged_into: null,
    claims: ['cl-premise'],
  },
  {
    id: 'en-halcyon-alias',
    space_id: 'space-1',
    name: 'Project Halcyon',
    kind: 'project',
    merged_into: 'en-halcyon',
    claims: ['cl-derived'],
  },
  {
    id: 'en-porto',
    space_id: 'space-1',
    name: 'Porto',
    kind: 'place',
    merged_into: null,
    claims: ['cl-derived'],
  },
  {
    id: 'en-porto-lab',
    space_id: 'space-1',
    name: 'Porto Lab',
    kind: 'place',
    merged_into: 'en-porto',
    claims: [],
  },
  {
    id: 'en-mariana-r',
    space_id: 'space-2',
    name: 'Mariana',
    kind: 'person',
    merged_into: null,
    claims: ['cl-r-1', 'cl-r-2'],
  },
  {
    id: 'en-lisbon',
    space_id: 'space-2',
    name: 'Lisbon',
    kind: 'place',
    merged_into: null,
    claims: ['cl-r-1'],
  },
];

/**
 * A small, stateful Brain Server for entities, running inside the page. It keeps the rules the
 * interface has to live with rather than answering from a table: a name belongs to one root
 * (409 with its owner otherwise), a merge needs two roots in one space, a split of the name an
 * entity is displayed under is refused, and a repeated command id is answered with the first
 * result instead of being applied twice.
 *
 * `window.__ENTITY_LOG__` records every change (applied or replayed). Setting
 * `window.__DROP_NEXT_RESPONSE__` makes the next change take effect and then fail in transit,
 * which is the case a retry has to survive.
 */
const ENTITY_BACKEND = `
  (() => {
    const rows = __ROWS__;
    const graphClaims = new Set(['cl-premise', 'cl-derived']);
    const log = [];
    const replay = new Map();
    window.__ENTITY_LOG__ = log;
    // The server's cleanEntityName and entityKey: what the display form and the persistent
    // key of a name are. The key is set when a row is made and a rename never changes it.
    const clean = (name) =>
      name.normalize('NFKC').replace(/\\s+/g, ' ')
        .replace(/^[\\s"'\u201c\u201d\u2018\u2019\`.,;:!?()[\\]{}-]+|[\\s"'\u201c\u201d\u2018\u2019\`.,;:!?()[\\]{}-]+$/gu, '')
        .slice(0, 80).trim();
    const keyOf = (name) =>
      clean(name).normalize('NFKD').replace(/\\p{M}+/gu, '').toLowerCase()
        .replace(/[^\\p{L}\\p{N}]+/gu, ' ').trim();
    rows.forEach((row) => { row.key = keyOf(row.name); });
    const reply = (status, body) => ({ status, body: JSON.stringify(body) });
    const problem = (status, title, detail, extra) =>
      reply(status, Object.assign({ type: 'about:blank', title, status, detail }, extra || {}));
    const byId = (id) => rows.find((row) => row.id === id);
    const rootOf = (row) => (row.merged_into ? rootOf(byId(row.merged_into)) : row);
    const groupOf = (root) => rows.filter((row) => rootOf(row) === root);
    const owner = (spaceId, key) => {
      const hit = rows.find((row) => row.space_id === spaceId && row.key === key);
      return hit ? rootOf(hit) : null;
    };
    const claimsOf = (root) => [...new Set(groupOf(root).flatMap((row) => row.claims))];
    const roots = (spaceIds) =>
      rows.filter((row) => !row.merged_into && spaceIds.includes(row.space_id));

    // Claims waiting for names. A backfill takes them all (a second one finds none: they are
    // already waiting), and the "worker" finishes before the next list read, adding one entity.
    let backlog = 3;
    let workerPending = false;
    const finishWork = () => {
      if (!workerPending) return;
      workerPending = false;
      rows.push({ id: 'en-tiago', space_id: 'space-1', name: 'Tiago Reis', key: 'tiago reis', kind: 'person', merged_into: null, claims: ['cl-premise'] });
    };
    const list = (spaceIds) => ({
      items: roots(spaceIds)
        .map((root) => ({
          id: root.id,
          space_id: root.space_id,
          name: root.name,
          kind: root.kind,
          claim_count: claimsOf(root).length,
          other_names: groupOf(root)
            .filter((row) => row !== root)
            .map((row) => ({ id: row.id, name: row.name })),
        }))
        .sort((a, b) => b.claim_count - a.claim_count || a.name.localeCompare(b.name)),
      truncated: false,
    });

    const graph = (base) => {
      const nodes = base.nodes.filter((node) => node.kind !== 'entity');
      const edges = base.edges.filter((edge) => edge.kind !== 'mentions');
      for (const root of rows.filter((row) => !row.merged_into && row.space_id === 'space-1')) {
        const seen = claimsOf(root).filter((id) => graphClaims.has(id));
        if (seen.length === 0) continue;
        nodes.push({ id: root.id, kind: 'entity', label: root.name, space_id: 'sp-1', detail: root.kind, at: '2026-12-01T10:00:00Z' });
        for (const claim of seen) edges.push({ source: claim, target: root.id, kind: 'mentions', detail: null });
      }
      return Object.assign({}, base, { nodes, edges });
    };

    const apply = (op, id, body) => {
      const row = byId(id);
      if (!row || row.space_id !== body.space_id) return problem(404, 'Not Found', 'No such entity.');
      if (op === 'merge') {
        const target = byId(body.target_id);
        if (!target || target.space_id !== row.space_id) return problem(404, 'Not Found', 'No such target in this space.');
        if (row.merged_into || target.merged_into || target === row)
          return problem(409, 'Conflict', 'Both must be roots, and different.');
        row.merged_into = target.id;
        return reply(200, { source_id: row.id, target_id: target.id });
      }
      if (op === 'split') {
        if (!row.merged_into) return problem(409, 'Conflict', 'It is not another name.');
        const parent = byId(row.merged_into);
        const subtree = (node) => [node].concat(rows.filter((r) => r.merged_into === node.id).flatMap(subtree));
        const detached = new Set(subtree(row).map((member) => member.key));
        const ancestors = (node) => (node ? [node].concat(ancestors(byId(node.merged_into))) : []);
        // The real rule: some ancestor is displayed under a name whose key lies in the part
        // being cut off, so the entity would be left showing a name that belongs elsewhere.
        if (ancestors(parent).some((ancestor) => detached.has(keyOf(ancestor.name))))
          return problem(409, 'Conflict', 'That name is what the entity is called now. Rename the entity first, then split it.');
        row.merged_into = null;
        return reply(200, { entity_id: row.id, former_root_id: parent.id });
      }
      if (row.merged_into) return problem(409, 'Conflict', 'It is another name, not a root.');
      const name = clean(String(body.name || ''));
      const key = keyOf(name);
      if (!key) return problem(400, 'Bad Request', 'That name has nothing usable in it.');
      const holder = owner(row.space_id, key);
      if (holder && holder !== row)
        return problem(409, 'Conflict', 'That name already belongs to another entity.', { entity_id: holder.id, entity_name: holder.name });
      let nameId = holder ? null : 'name-' + (rows.length + 1);
      if (!holder) rows.push({ id: nameId, space_id: row.space_id, name, key, kind: row.kind, merged_into: row.id, claims: [] });
      if (op === 'rename') {
        row.name = name;
        return reply(200, { entity_id: row.id, name, name_id: nameId });
      }
      return reply(200, { entity_id: row.id, name_id: nameId, created: !holder });
    };

    return {
      handle(args) {
        const url = new URL(args.path, 'http://stub');
        if (args.method === 'POST' && url.pathname === '/v1/entities/backfill') {
          const sent = JSON.parse(args.body);
          log.push({ op: 'backfill', spaces: sent.space_ids });
          if (window.__BACKFILL_BACKLOG__ !== undefined) {
            backlog = window.__BACKFILL_BACKLOG__;
            window.__BACKFILL_BACKLOG__ = undefined;
          }
          const claims = backlog;
          backlog = 0;
          if (claims > 0) workerPending = true;
          return reply(202, { jobs: claims > 0 ? 1 : 0, claims });
        }
        if (args.method === 'GET' && url.pathname === '/v1/entities') {
          finishWork();
          return reply(200, list((url.searchParams.get('space_ids') || '').split(',')));
        }
        if (args.method === 'GET' && url.pathname === '/v1/graph') return reply(200, graph(__GRAPH__));
        const match = url.pathname.match(/^\\/v1\\/entities\\/([^/]+)\\/(merge|split|names|rename)$/);
        if (args.method !== 'POST' || !match) return null;
        const op = match[2] === 'names' ? 'name' : match[2];
        const body = JSON.parse(args.body);
        const cached = replay.get(body.client_command_id);
        let result;
        if (cached) {
          result = cached;
          log.push({ op, id: match[1], command: body.client_command_id, applied: false });
        } else {
          result = apply(op, match[1], body);
          if (result.status === 200) replay.set(body.client_command_id, result);
          log.push({ op, id: match[1], command: body.client_command_id, applied: result.status === 200 });
        }
        if (window.__DROP_NEXT_RESPONSE__) {
          window.__DROP_NEXT_RESPONSE__ = false;
          return Promise.reject('The network dropped.');
        }
        return result;
      },
    };
  })()
`;

/**
 * Installed with `page.addInitScript`, so it is in place before the bundle boots. Serialised
 * into the page, which is why the fixtures above are inlined into the returned function
 * rather than referenced across the boundary.
 */
export function stubScript(fixtures: { folders: typeof FOLDERS; changeset: typeof CHANGESET }) {
  return `
    (() => {
      const folders = ${JSON.stringify(fixtures.folders)};
      const changeset = ${JSON.stringify(fixtures.changeset)};
      const calls = [];
      window.__BRIDGE_CALLS__ = calls;
      const entities = ${ENTITY_BACKEND.replace('__ROWS__', JSON.stringify(ENTITY_ROWS)).replace('__GRAPH__', JSON.stringify(GRAPH))};

      const routes = {
        '/v1/me': ${JSON.stringify(ME)},
        '/v1/missions': ${JSON.stringify(MISSIONS)},
        '/v1/claims/review-queue': ${JSON.stringify(REVIEW_QUEUE)},
        '/v1/audit': { items: [] },
        '/v1/evidence/audio': ${JSON.stringify({ items: VOICE_NOTES, next_cursor: null })},
        '/v1/evidence/ev-voice-1/audio': ${JSON.stringify(VOICE_DETAIL)},
      };

      const handlers = {
        session_status: () => ({
          connected: true,
          base_url: 'http://127.0.0.1:8080',
          organization_id: 'org-1',
          session: 1,
        }),
        session_sign_out: () => ({
          stored_removed: true,
          server_unreachable: false,
          session_ended: true,
        }),
        session_login: (args) =>
          args.password === 'correct horse battery'
            ? {
                status: 200,
                problem: null,
                session: {
                  connected: true,
                  base_url: args.baseUrl,
                  organization_id: 'org-1',
                  session: 2,
                },
              }
            : {
                status: 401,
                problem: JSON.stringify({ title: 'Unauthenticated', status: 401 }),
                session: { connected: false, base_url: null, organization_id: null, session: 1 },
              },
        bridge_facts: () => ({
          max_capture_bytes: 1000000,
          skipped_directories: ['.git', 'node_modules', 'target', 'dist', 'build', '.venv'],
          device_id: '01930000-0000-7000-8000-0000000000ad',
        }),
        brain_request: (args) => {
          const entityResponse = entities.handle(args);
          if (entityResponse) return entityResponse;
          // Writes first: the read table is matched by prefix, and a correction's path shares
          // its prefix with the note it corrects.
          if (args.method === 'PATCH' && args.path.endsWith('/transcript')) {
            const sent = JSON.parse(args.body);
            return {
              status: 200,
              body: JSON.stringify({
                evidence_id: 'ev-voice-1',
                command_id: '01930000-0000-7000-8000-00000000c0de',
                status: 'accepted',
                corrected: sent.segments.length,
                reverted: 0,
              }),
            };
          }
          if (args.method === 'POST' && args.path === '/v1/captures') {
            return {
              status: 201,
              body: JSON.stringify({ evidence_id: 'ev-text-1', status: 'received' }),
            };
          }
          if (args.method === 'POST' && args.path === '/v1/missions') {
            return { status: 201, body: JSON.stringify({ mission_id: 'mission-1' }) };
          }
          if (args.method === 'POST' && args.path === '/v1/missions/mission-1/transitions') {
            const sent = JSON.parse(args.body);
            return { status: 200, body: JSON.stringify({ to: sent.to_state, revision: 13 }) };
          }
          if (args.method === 'POST' && args.path.startsWith('/v1/open-loops/') && args.path.endsWith('/answer')) {
            return { status: 200, body: JSON.stringify({ status: 'answered' }) };
          }
          // A mission's own reads, ahead of the list: the table below matches by prefix.
          if (args.path.startsWith('/v1/missions/mission-1/timeline')) {
            return { status: 200, body: JSON.stringify(${JSON.stringify(MISSION_TIMELINE)}) };
          }
          if (args.path.startsWith('/v1/missions/mission-1?')) {
            return { status: 200, body: JSON.stringify(${JSON.stringify(MISSION_SNAPSHOT)}) };
          }
          if (args.method === 'POST' && args.path === '/v1/claims/proposals') {
            return {
              status: 201,
              body: JSON.stringify({
                claim_id: '01930000-0000-7000-8000-00000000c1a1',
                status: 'accepted',
                review_state: 'proposed',
                support_count: 1,
              }),
            };
          }
          const key = Object.keys(routes).find((route) => args.path.startsWith(route));
          return key
            ? { status: 200, body: JSON.stringify(routes[key]) }
            : { status: 404, body: JSON.stringify({ title: 'Not Found', status: 404 }) };
        },
        // A recording's bytes, base64. The desktop cannot hand an audio element a URL: its
        // credential is in the Rust process, and an audio src attribute cannot carry one. So
        // the bytes cross IPC and the interface builds an object URL on this side.
        brain_fetch_audio: () => 'AAAA',
        brain_upload_chunk: () => ({
          status: 200,
          body: JSON.stringify({
            upload_id: 'up-1',
            space_id: 'space-1',
            status: 'completed',
            byte_size: 4,
            received_bytes: 4,
            max_chunk_bytes: 1048576,
            expires_at: '2026-08-28T00:00:00Z',
            evidence_id: 'ev-voice-3',
          }),
        }),
        realtime_start: () => null,
        realtime_stop: () => null,
        vault_list: () => ({ folders, to_authorise_again: 0 }),
        vault_scan: () => changeset,
        vault_git: () => ({
          repository: true,
          branch: 'main',
          head: 'a1b2c3d',
          status: [{ code: 'M', path: 'interviews/2026-08-14-lundqvist.md' }],
          log: [
            {
              sha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
              author: 'Alice Meridian',
              at: '2026-08-27T18:00:00Z',
              subject: 'Add plating notes from the Lundqvist interview',
            },
          ],
        }),
        vault_preview: () => 'Cycle 412. Capacity 81.3%.\\nPlating suspected at the anode edge.',
        vault_capture: (args) =>
          args.paths.map((path) => {
            const known = changeset.entries.find((entry) => entry.path === path);
            const replayed = known && known.standing === 'captured';
            return {
              path,
              ok: true,
              evidence_id: known?.evidence_id ?? 'ev-new',
              status: replayed ? 'replayed' : 'accepted',
              error: null,
            };
          }),
        vault_open: () => null,
        vault_set_grants: (args) => ({ ...folders[0], grants: args.grants }),
        vault_set_space: () => folders[0],
        vault_forget: () => null,
        vault_authorize: () => folders[0],
        'plugin:event|listen': () => 1,
        'plugin:event|unlisten': () => null,
      };

      window.__TAURI_INTERNALS__ = {
        transformCallback: (callback) => {
          const id = Math.floor(Math.random() * 1e9);
          window['_' + id] = callback;
          return id;
        },
        invoke: (command, args) => {
          calls.push({ command, args });
          const handler = handlers[command];
          if (!handler) return Promise.reject('No stub for ' + command);
          return Promise.resolve(handler(args ?? {}));
        },
      };
    })();
  `;
}
