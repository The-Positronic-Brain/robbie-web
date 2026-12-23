/**
 * A stand-in for the Brain Server's account surface: enough state to see what the interface
 * sends, and to take a session away from under it. Invented people only.
 */
import type { Page, Route } from '@playwright/test';

const STAMP = '2026-12-01T10:00:00Z';

export interface StubPerson {
  id: string;
  username: string;
  display_name: string;
  role: 'owner' | 'admin' | 'member' | 'guest';
  password: string;
  disabled_at: string | null;
}

interface StubSpace {
  id: string;
  name: string;
  kind: 'personal' | 'project' | 'home';
  members: Record<string, 'owner' | 'editor' | 'contributor' | 'reader'>;
}

export interface StubNote {
  id: string;
  space_id: string;
  kind: 'audio' | 'text';
  title: string;
  /** The redacted text; null while it has not been scanned. */
  text: string | null;
  raw?: string;
  ingest_state?: string;
  at: string;
  claims?: { proposed?: number; accepted?: number; in_doubt?: number };
  title_is_auto?: boolean;
  /** Claims shown under the note on a mission it is linked to. */
  mission_claims?: Record<string, unknown>[];
}

const ENTITIES = [
  { id: 'ent-1', name: 'Halcyon', kind: 'organization' },
  { id: 'ent-2', name: 'Meridian', kind: 'project' },
];

export interface Call {
  method: string;
  path: string;
  url: string;
  body: Record<string, unknown> | null;
  authorization: string | null;
}

const person = (
  id: string,
  username: string,
  display_name: string,
  role: StubPerson['role'],
): StubPerson => ({
  id,
  username,
  display_name,
  role,
  password: 'correct horse battery',
  disabled_at: null,
});

/** A second of silence, so a player has something to load. */
function silence(): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + 8000, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(8000, 24);
  header.writeUInt32LE(8000, 28);
  header.writeUInt16LE(1, 32);
  header.writeUInt16LE(8, 34);
  header.write('data', 36);
  header.writeUInt32LE(8000, 40);
  return Buffer.concat([header, Buffer.alloc(8000, 128)]);
}

export class BrainStub {
  people: StubPerson[] = [
    person('u-ines', 'ines', 'Ines', 'owner'),
    person('u-lucia', 'lucia', 'Lucia', 'member'),
    person('u-mariana', 'mariana', 'Mariana', 'member'),
  ];
  spaces: StubSpace[] = [
    { id: 's-ines', name: 'Ines', kind: 'personal', members: { 'u-ines': 'owner' } },
    { id: 's-lucia', name: 'Lucia', kind: 'personal', members: { 'u-lucia': 'owner' } },
    {
      id: 's-porto',
      name: 'Porto',
      kind: 'project',
      members: { 'u-lucia': 'owner', 'u-ines': 'editor' },
    },
    {
      id: 's-meridian',
      name: 'Meridian',
      kind: 'project',
      members: { 'u-mariana': 'owner', 'u-lucia': 'reader' },
    },
  ];
  /** Mission titles by space, to see who is shown what. */
  /** `origin` is the space a moved mission was made in, which its id keeps naming. */
  missions: { space_id: string; title: string; origin?: string }[] = [
    { space_id: 's-ines', title: 'Ines private plan' },
    { space_id: 's-lucia', title: 'Lucia private plan' },
    { space_id: 's-porto', title: 'Porto launch' },
  ];
  voiceNotes: Record<string, unknown>[] = [];
  pageSize = 100;
  calls: Call[] = [];
  sessions = new Map<string, string>();
  codes = new Map<string, string>();
  throttle = false;
  devices: Record<string, unknown>[] = [];
  /** A server with the unified notes and mission links; without it those routes are 404. */
  household = false;
  notes: StubNote[] = [];
  /** `${missionId} ${noteId}` of what a person linked, and of what they refused. */
  links = new Set<string>();
  refused = new Set<string>();
  suggestions: { note: string; mission: string }[] = [];
  /** Pages of suggestions that come back empty before the one with them. */
  emptyPages = 0;
  dismissConflicts = false;
  /** Somebody else decides just before the next decision arrives, leaving this standing. */
  decidedElsewhere: 'linked' | 'refused' | null = null;
  /** Decision version of each pair that has one. */
  versions = new Map<string, number>();
  /** Missions whose snapshot answers only when released. */
  held = new Map<string, () => void>();
  holds = new Set<string>();
  removed = new Set<string>();
  about: Record<string, string[]> = {};
  /** The review queue, and the answers to asking for corrected notes to be read again. */
  queue: Record<string, unknown>[] = [];
  rereads: Record<string, unknown>[] = [];
  /** Lines of the one recording that has a transcript. */
  lines: { id: string; content: string; speaker?: string | null }[] = [];
  /** Set to refuse the next correction with this status. */
  refuseTranscript: number | null = null;
  /** What deleting a note would do, by note id; a note not named here can be deleted. */
  deletion = new Map<string, Record<string, unknown>>();
  /** Set to refuse the next deletion with this status. */
  refuseDeletion: number | null = null;
  /** A server from before names could be changed. */
  noRename = false;
  /** Set to refuse renaming a note that exists, or the next upload. */
  refuseRename = false;
  refuseUpload = false;
  /** Who may move missions, and what the next move is refused with. */
  canMove = true;
  refuseMove: number | null = null;
  /** The organization the next sign-in lands in. */
  organization = 'org-1';
  private sockets: { send(data: string): void }[] = [];
  private issued = 0;

  /** A change arriving on every open stream. */
  announce(eventType: string): void {
    for (const socket of this.sockets) {
      socket.send(JSON.stringify({ type: 'change', eventType }));
    }
  }

  /** As if an administrator disabled the account, or the session ran out. */
  revokeAll(): void {
    this.sessions.clear();
  }

  calledWith(method: string, path: string): Call[] {
    return this.calls.filter((call) => call.method === method && call.path === path);
  }

  async install(page: Page): Promise<void> {
    await page.route('**/v1/**', (route) => this.answer(route));
    await page.routeWebSocket(/\/v1\/realtime/, (socket) => {
      this.sockets.push(socket);
    });
  }

  private openSession(user: StubPerson) {
    const token = `session-${++this.issued}`;
    this.sessions.set(token, user.id);
    return {
      access_token: token,
      token_type: 'Bearer',
      expires_at: '2027-01-01T00:00:00Z',
      user: { id: user.id, display_name: user.display_name, username: user.username },
      organization_id: this.organization,
      organizations: [],
    };
  }

  private newCode(userId: string) {
    const code = `SETUP-CODE-${String(++this.issued).padStart(4, '0')}`;
    this.codes.set(code, userId);
    return { user_id: userId, setup_code: code, expires_at: '2026-12-22T10:00:00Z' };
  }

  private me(user: StubPerson) {
    return {
      user: {
        id: user.id,
        display_name: user.display_name,
        username: user.username,
        email: null,
        created_at: STAMP,
      },
      device_id: null,
      organizations: [
        {
          id: this.organization,
          name: 'Halcyon',
          slug: 'halcyon',
          kind: 'shared',
          created_at: STAMP,
          role: user.role,
        },
      ],
      spaces: this.spaces
        .filter((space) => space.members[user.id])
        .map((space) => ({
          id: space.id,
          organization_id: 'org-1',
          slug: space.id,
          name: space.name,
          kind: space.kind,
          created_at: STAMP,
          role: space.members[user.id],
        })),
    };
  }

  private noteRow(note: StubNote) {
    return {
      id: note.id,
      space_id: note.space_id,
      kind: note.kind,
      source_type: 'user',
      title: note.title,
      title_is_auto: note.title_is_auto ?? false,
      preview: note.text,
      captured_at: note.at,
      created_at: note.at,
      ingest_state: note.ingest_state ?? 'indexed',
      duration_ms: note.kind === 'audio' ? 4000 : null,
      mission_id: null,
      transcript_edited_at: null,
      claims: { proposed: 0, accepted: 0, in_doubt: 0, ...note.claims },
    };
  }

  private brief(note: StubNote) {
    return { evidence_id: note.id, title: note.title, kind: note.kind, created_at: note.at };
  }

  private mission(id: string) {
    const at = this.missions.findIndex((m, i) => `m-${i}-${m.origin ?? m.space_id}` === id);
    return this.missions[at] ? { id, ...this.missions[at] } : undefined;
  }

  private householdAnswer(
    path: string,
    method: string,
    url: URL,
    body: Record<string, unknown> | null,
    mine: StubSpace[],
  ): { status: number; body?: unknown } | null {
    const asked = (url.searchParams.get('space_ids') ?? '').split(',');
    const readable = (space: string) => mine.some((s) => s.id === space);
    const suggested = () =>
      this.suggestions.filter(
        ({ note, mission }) =>
          !this.links.has(`${mission} ${note}`) && !this.refused.has(`${mission} ${note}`),
      );
    const reason = { kind: 'name', terms: ['Porto'], entity: null, claim: null };
    const ok = (value: unknown) => ({ status: 200, body: value });

    if (path === '/v1/notes') {
      const kind = url.searchParams.get('kind');
      const q = url.searchParams.get('q')?.toLowerCase();
      const all = this.notes.filter(
        (n) =>
          asked.includes(n.space_id) &&
          readable(n.space_id) &&
          (!kind || n.kind === kind) &&
          (!q || `${n.title} ${n.text}`.toLowerCase().includes(q)),
      );
      const from = Number(url.searchParams.get('cursor') ?? 0);
      const to = from + Math.min(Number(url.searchParams.get('limit') ?? 50), this.pageSize);
      return ok({
        items: all.slice(from, to).map((n) => this.noteRow(n)),
        next_cursor: to < all.length ? String(to) : null,
        total: all.length,
      });
    }
    const one = path.match(/^\/v1\/notes\/([^/]+)$/);
    if (one) {
      const note = this.notes.find((n) => n.id === one[1] && readable(n.space_id));
      if (!note) return { status: 404, body: { title: 'Not Found', status: 404 } };
      const segmented = note.ingest_state === undefined;
      return ok({
        ...this.noteRow(note),
        segments: segmented
          ? [{ id: 'seg-1', ordinal: 0, content: note.text ?? note.raw, heading_path: null }]
          : [],
        unprocessed_text: segmented ? null : (note.raw ?? null),
      });
    }
    const counted = path.match(/^\/v1\/evidence\/([^/]+)\/deletion$/);
    const erased = path.match(/^\/v1\/evidence\/([^/]+)$/);
    const target = counted?.[1] ?? (method === 'DELETE' ? erased?.[1] : undefined);
    if (target) {
      const note = this.notes.find((n) => n.id === target && readable(n.space_id));
      if (!note) return { status: 404, body: { title: 'Not Found', status: 404 } };
      const effect = {
        can_delete: true,
        claims_deleted: 0,
        claims_flagged: 0,
        missions: 0,
        ...this.deletion.get(target),
      };
      if (counted) return ok(effect);
      if (this.refuseDeletion) {
        const status = this.refuseDeletion;
        return { status, body: { title: 'Refused', status, detail: 'Try again later.' } };
      }
      this.notes = this.notes.filter((n) => n !== note);
      return ok({ claims_deleted: effect.claims_deleted, claims_flagged: effect.claims_flagged });
    }
    const of = path.match(/^\/v1\/evidence\/([^/]+)\/missions$/);
    if (of) {
      const id = of[1]!;
      return ok({
        evidence_id: id,
        confirmed: [...this.links]
          .map((pair) => pair.split(' '))
          .filter(([, note]) => note === id)
          .map(([mission]) => ({
            mission_id: mission,
            title: this.mission(mission!)!.title,
            state: 'active',
            decision_version: this.versions.get(`${mission} ${id}`) ?? 0,
          })),
        dismissed: [...this.refused]
          .map((pair) => pair.split(' '))
          .filter(([, note]) => note === id)
          .map(([mission]) => ({
            mission_id: mission,
            title: this.mission(mission!)!.title,
            state: 'active',
            decision_version: this.versions.get(`${mission} ${id}`) ?? 0,
          })),
        suggested: suggested()
          .filter((s) => s.note === id)
          .map((s) => ({
            mission_id: s.mission,
            title: this.mission(s.mission)!.title,
            state: 'active',
            reason,
            decision_version: this.versions.get(`${s.mission} ${id}`) ?? 0,
          })),
      });
    }
    if (path === '/v1/mission-suggestions') {
      const page = Number(url.searchParams.get('cursor') ?? 0);
      if (asked.length > 10) return { status: 400, body: { title: 'Too many', status: 400 } };
      if (page < this.emptyPages) return ok({ items: [], next_cursor: String(page + 1) });
      const items = this.notes
        .filter((n) => asked.includes(n.space_id))
        .flatMap((n) => {
          const missions = suggested()
            .filter((s) => s.note === n.id)
            .map((s) => ({
              mission_id: s.mission,
              title: this.mission(s.mission)!.title,
              state: 'active',
              reason,
              decision_version: this.versions.get(`${s.mission} ${n.id}`) ?? 0,
            }));
          return missions.length
            ? [{ ...this.brief(n), space_id: n.space_id, excerpt: n.text ?? '', missions }]
            : [];
        });
      return ok({ items, next_cursor: null });
    }
    const decision = path.match(/^\/v1\/missions\/([^/]+)\/notes(?:\/([^/]+)\/(unlink|dismiss))?$/);
    if (decision && method === 'POST') {
      const [, mission, inPath, verb] = decision;
      const note = inPath ?? String(body?.evidence_id);
      const pair = `${mission} ${note}`;
      const version = this.versions.get(pair) ?? 0;
      if (this.decidedElsewhere) {
        const linked = this.decidedElsewhere === 'linked';
        this.decidedElsewhere = null;
        this.links[linked ? 'add' : 'delete'](pair);
        this.refused[linked ? 'delete' : 'add'](pair);
        this.versions.set(pair, version + 1);
        return { status: 409, body: { title: 'Conflict', status: 409 } };
      }
      const expected = body?.expected_decision_version;
      if (expected !== undefined && expected !== version) {
        return { status: 409, body: { title: 'Conflict', status: 409 } };
      }
      this.versions.set(pair, version + 1);
      if (!verb) {
        this.links.add(pair);
        this.refused.delete(pair);
      } else {
        this.links.delete(pair);
        this.refused.add(pair);
      }
      return ok({
        mission_id: mission,
        evidence_id: note,
        linked: !verb,
        decision_version: version + 1,
        status: 'accepted',
      });
    }
    const about = path.match(/^\/v1\/missions\/([^/]+)\/entities$/);
    if (about) {
      this.about[about[1]!] = body?.entity_ids as string[];
      return ok({ mission_id: about[1], entity_ids: body?.entity_ids, status: 'accepted' });
    }
    if (path === '/v1/entities') {
      return ok({
        items: ENTITIES.map((e) => ({
          ...e,
          space_id: 's-porto',
          claim_count: 1,
          other_names: [],
        })),
        truncated: false,
      });
    }
    if (path.endsWith('/timeline')) return ok({ items: [] });
    const snapshot = path.match(/^\/v1\/missions\/(m-[^/]+)$/);
    if (snapshot && method === 'GET') {
      const mission = this.mission(snapshot[1]!)!;
      if (this.removed.has(mission.id) || !readable(mission.space_id))
        return { status: 404, body: { status: 404 } };
      const note = (id: string) => this.notes.find((n) => n.id === id)!;
      const linked = [...this.links]
        .map((pair) => pair.split(' '))
        .filter(([m]) => m === mission.id)
        .map(([, id]) => ({
          ...this.brief(note(id!)),
          linked_at: STAMP,
          linked_by: null,
          decision_version: this.versions.get(`${mission.id} ${id}`) ?? 0,
          claims: note(id!).mission_claims ?? [],
        }));
      return ok({
        mission: {
          id: mission.id,
          space_id: mission.space_id,
          title: mission.title,
          objective: 'Ship it',
          definition_of_done: null,
          state: 'active',
          state_reason: null,
        },
        version: 1,
        revision: 2,
        open_loops: [],
        recent_decisions: [],
        verified_claims: [],
        claims_needing_review: [],
        open_contradictions: [],
        artifacts: [],
        linked_notes: linked,
        linked_note_count: linked.length,
        suggested_notes: suggested()
          .filter((s) => s.mission === mission.id)
          .map((s) => ({
            ...this.brief(note(s.note)),
            reason,
            decision_version: this.versions.get(`${mission.id} ${s.note}`) ?? 0,
          })),
        entities: ENTITIES.filter((e) => this.about[mission.id]?.includes(e.id)).map(
          ({ id, name, kind }) => ({ id, name, kind }),
        ),
      });
    }
    return null;
  }

  private async answer(route: Route): Promise<void> {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const raw = request.postData();
    const body = raw && raw.startsWith('{') ? (JSON.parse(raw) as Record<string, unknown>) : null;
    const authorization = request.headers()['authorization'] ?? null;
    this.calls.push({ method, path, url: request.url(), body, authorization });

    const send = (status: number, value?: unknown) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        ...(value === undefined ? {} : { body: JSON.stringify(value) }),
      });
    const problem = (status: number, detail: string, more: object = {}) =>
      send(status, { type: 'about:blank', title: 'Refused', status, detail, ...more });

    if (path === '/v1/auth/login') {
      if (this.throttle) return problem(429, 'Too many', { retry_after_seconds: 600 });
      const user = this.people.find(
        (p) => p.username === body?.username && p.password === body?.password && !p.disabled_at,
      );
      return user ? send(200, this.openSession(user)) : problem(401, 'Not correct.');
    }
    if (path === '/v1/auth/setup') {
      const id = this.codes.get(String(body?.code));
      const user = this.people.find((p) => p.id === id);
      if (!user) return problem(401, 'Not valid.');
      this.codes.delete(String(body?.code));
      user.password = String(body?.password);
      return send(200, this.openSession(user));
    }

    const token = authorization?.replace('Bearer ', '') ?? '';
    const user = this.people.find((p) => p.id === this.sessions.get(token));
    if (!user) return problem(401, 'Authentication required');
    const mine = this.spaces.filter((space) => space.members[user.id]);
    const asked = (url.searchParams.get('space_ids') ?? '').split(',');

    if (path === '/v1/me') return send(200, this.me(user));
    if (path === '/v1/auth/logout') {
      this.sessions.delete(token);
      return send(204);
    }
    if (path === '/v1/auth/password') {
      if (body?.current_password !== user.password) return problem(403, 'Not correct.');
      user.password = String(body?.new_password);
      return send(204);
    }
    if (path === '/v1/people') {
      return send(200, {
        items: this.people.map(({ id, display_name, username }) => ({
          id,
          display_name,
          username,
        })),
        next_cursor: null,
      });
    }
    if (path.startsWith('/v1/admin/')) {
      if (user.role !== 'owner' && user.role !== 'admin') return problem(403, 'Not an admin.');
      if (path === '/v1/admin/people' && method === 'GET') {
        return send(200, {
          items: this.people.map((p) => ({
            id: p.id,
            display_name: p.display_name,
            username: p.username,
            role: p.role,
            created_at: STAMP,
            disabled_at: p.disabled_at,
            has_password: p.password !== '',
            setup_code_expires_at: null,
          })),
          next_cursor: null,
        });
      }
      if (path === '/v1/admin/people') {
        const added = person(
          `u-${String(body?.username)}`,
          String(body?.username),
          String(body?.display_name),
          body?.role as StubPerson['role'],
        );
        added.password = '';
        this.people.push(added);
        return send(201, this.newCode(added.id));
      }
      const [, , , , id, action] = path.split('/');
      const target = this.people.find((p) => p.id === id);
      if (!target) return problem(404, 'No such person.');
      if (action === 'setup-code') return send(201, this.newCode(target.id));
      if (body?.role) target.role = body.role as StubPerson['role'];
      if (body?.disabled !== undefined) target.disabled_at = body.disabled ? STAMP : null;
      return send(204);
    }

    if (path === '/v1/spaces' && method === 'POST') {
      const space: StubSpace = {
        id: `s-${++this.issued}`,
        name: String(body?.name),
        kind: body?.kind as 'project' | 'home',
        members: { [user.id]: 'owner' },
      };
      this.spaces.push(space);
      return send(
        201,
        this.me(user).spaces.find((s) => s.id === space.id),
      );
    }
    const member = path.match(/^\/v1\/spaces\/([^/]+)\/(members|leave)(?:\/([^/]+))?$/);
    if (member) {
      const space = mine.find((s) => s.id === member[1]);
      if (!space) return problem(404, 'No such space.');
      if (member[2] === 'leave') {
        delete space.members[user.id];
        return send(204);
      }
      if (method === 'GET') {
        return send(200, {
          items: Object.entries(space.members).map(([id, role]) => {
            const p = this.people.find((x) => x.id === id)!;
            return {
              id,
              display_name: p.display_name,
              username: p.username,
              role,
              created_at: STAMP,
            };
          }),
          next_cursor: null,
        });
      }
      if (method === 'POST') {
        if (this.throttle) return problem(429, 'Too many', { retry_after_seconds: 600 });
        const invited = this.people.find((p) =>
          body?.username ? p.username === body.username : p.id === body?.user_id,
        );
        if (!invited) return problem(404, 'No such person.');
        if (space.members[invited.id]) return problem(409, 'Already a member.');
        space.members[invited.id] = body?.role as never;
      }
      if (method === 'PATCH') space.members[member[3]!] = body?.role as never;
      if (method === 'DELETE') delete space.members[member[3]!];
      return send(204);
    }

    if (this.household) {
      const answered = this.householdAnswer(path, method, url, body, mine);
      const id = path.split('/').at(-1)!;
      if (answered && method === 'GET' && this.holds.delete(id)) {
        await new Promise<void>((release) => this.held.set(id, release));
      }
      if (answered) return send(answered.status, answered.body);
    }

    if (path.startsWith('/v1/uploads')) {
      if (this.refuseUpload) return problem(503, 'Storage is busy.');
      const done = method !== 'POST';
      return send(done ? 200 : 201, {
        upload_id: 'up-1',
        space_id: String(body?.space_id ?? ''),
        status: done ? 'completed' : 'open',
        byte_size: Number(body?.byte_size ?? 0),
        received_bytes: 0,
        max_chunk_bytes: 1048576,
        evidence_id: done ? 'ev-new' : null,
      });
    }
    const named = /^\/v1\/evidence\/([^/]+)$/.exec(path);
    if (named && method === 'PATCH') {
      if (this.noRename) {
        return send(404, { statusCode: 404, message: `Route PATCH:${path} not found` });
      }
      const note = this.notes.find((n) => n.id === named[1]);
      if (!note && named[1] !== 'ev-new') return problem(404, 'Not found.');
      if (this.refuseRename) return problem(403, 'You cannot write here.');
      const title = body?.title as string | null;
      if (note) {
        note.title = title ?? 'Robbie’s name';
        note.title_is_auto = title === null;
      }
      return send(200, { title: note?.title ?? title, title_is_auto: title === null });
    }
    if (path === '/v1/captures') {
      return send(201, { evidence_id: 'ev-1', status: 'received' });
    }
    const moving = /^\/v1\/missions\/m-(\d+)-[^/]+\/move$/.exec(path);
    if (moving) {
      const at = Number(moving[1]);
      const mission = this.missions[at]!;
      const id = `m-${at}-${mission.origin ?? mission.space_id}`;
      const linked = [...this.links].filter((pair) => pair.startsWith(`${id} `)).length;
      const effect = { notes_unlinked: linked, claims_unlinked: 0 };
      if (method === 'GET') {
        return send(200, {
          can_move: this.canMove,
          ...effect,
          entities_unlinked: 0,
          questions: 0,
          decisions: 0,
        });
      }
      if (this.refuseMove) return problem(this.refuseMove, 'It changed meanwhile.');
      mission.origin ??= mission.space_id;
      mission.space_id = String(body?.to_space_id);
      return send(200, { mission_id: id, space_id: mission.space_id, version: 2, ...effect });
    }
    if (path === '/v1/missions' && method === 'POST') {
      const space_id = String(body?.space_id);
      this.missions.push({ space_id, title: String(body?.title) });
      return send(201, { mission_id: `m-${this.missions.length - 1}-${space_id}` });
    }
    if (path === '/v1/missions' && method === 'GET') {
      return send(200, {
        items: this.missions
          .map((m, i) => ({ ...m, at: i }))
          .filter((m) => asked.includes(m.space_id) && mine.some((s) => s.id === m.space_id))
          .map((m) => ({
            id: `m-${m.at}-${m.origin ?? m.space_id}`,
            space_id: m.space_id,
            title: m.title,
            objective: 'Ship it',
            state: 'active',
            priority: 0,
            due_at: null,
            updated_at: STAMP,
            open_loop_count: '0',
            claims_needing_review: '0',
          })),
      });
    }
    if (path === '/v1/claims/review-queue') {
      return send(200, { items: this.queue.filter((c) => asked.includes(String(c.space_id))) });
    }
    if (path === '/v1/realtime/tickets') return send(201, { ticket: 't-1', expires_in: 30 });
    const accept = /^\/v1\/claims\/([^/]+)\/accept$/.exec(path);
    if (accept) {
      const claim = this.queue.find((c) => c.id === accept[1]);
      if (!claim) return problem(404, 'Not found.');
      if (body?.expected_version !== claim.version) return problem(409, 'Version conflict.');
      this.queue = this.queue.filter((c) => c !== claim);
      return send(200, { review_state: 'accepted', version: Number(claim.version) + 1 });
    }
    if (path === '/v1/evidence/reread-corrected') {
      return send(202, this.rereads.shift() ?? { notes: 0, marked: 0, doubted: 0, more: false });
    }
    if (/^\/v1\/evidence\/[^/]+\/content$/.test(path)) {
      return route.fulfill({ contentType: 'audio/wav', body: silence() });
    }
    const recording = /^\/v1\/evidence\/([^/]+)\/(audio|transcript)$/.exec(path);
    if (recording && recording[2] === 'transcript') {
      const patches = body?.segments as { id: string; content?: string; speaker?: string }[];
      if (this.refuseTranscript) {
        const status = this.refuseTranscript;
        this.refuseTranscript = null;
        return problem(status, 'Try again later.');
      }
      for (const patch of patches) {
        Object.assign(
          this.lines.find((l) => l.id === patch.id)!,
          patch,
        );
      }
      return send(200, {
        evidence_id: recording[1],
        command_id: 'c-1',
        status: 'accepted',
        corrected: patches.length,
        reverted: 0,
      });
    }
    if (recording) {
      return send(200, {
        id: recording[1],
        ingest_state: 'indexed',
        ingest_error: null,
        diarization_unavailable: false,
        transcript: this.lines.map((line, ordinal) => ({
          ...line,
          ordinal,
          start_ms: ordinal * 1000,
          end_ms: ordinal * 1000 + 900,
          speaker: line.speaker ?? null,
          original_content: null,
          edited_at: null,
        })),
      });
    }
    if (path === '/v1/evidence/audio') {
      return send(200, { items: this.voiceNotes, next_cursor: null });
    }
    if (path === '/v1/notifications') return send(200, { items: [], unread_count: 0 });
    if (path === '/v1/devices') return send(200, { items: this.devices });
    if (path === '/v1/devices/enrollments') {
      this.issued += 1;
      return send(201, {
        code: this.issued > 2 ? `PAIR-${this.issued}` : 'PAIR-1234',
        expires_at: '2026-12-22T10:00:00Z',
      });
    }
    // One accepted claim and the person it names in every space, never shared between two.
    if (path === '/v1/graph') {
      const drawn = mine.filter((space) => asked.includes(space.id));
      const node = (id: string, kind: string, label: string, space_id: string) => ({
        id,
        kind,
        label,
        space_id,
        detail: kind === 'entity' ? 'person' : null,
        at: null,
      });
      return send(200, {
        nodes: drawn.flatMap((space) => [
          node(`c-${space.id}`, 'claim', `The ${space.name} plan is agreed`, space.id),
          node(`e-${space.id}`, 'entity', 'Mariana', space.id),
        ]),
        edges: drawn.map((space) => ({
          source: `c-${space.id}`,
          target: `e-${space.id}`,
          kind: 'mentions',
          detail: null,
        })),
        truncated: false,
      });
    }
    return problem(404, 'Not stubbed.');
  }
}
