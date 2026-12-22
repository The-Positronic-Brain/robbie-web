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
  missions = [
    { space_id: 's-ines', title: 'Ines private plan' },
    { space_id: 's-lucia', title: 'Lucia private plan' },
    { space_id: 's-porto', title: 'Porto launch' },
  ];
  voiceNotes: Record<string, unknown>[] = [];
  calls: Call[] = [];
  sessions = new Map<string, string>();
  codes = new Map<string, string>();
  throttle = false;
  private issued = 0;

  /** As if an administrator disabled the account, or the session ran out. */
  revokeAll(): void {
    this.sessions.clear();
  }

  calledWith(method: string, path: string): Call[] {
    return this.calls.filter((call) => call.method === method && call.path === path);
  }

  async install(page: Page): Promise<void> {
    await page.route('**/v1/**', (route) => this.answer(route));
  }

  private openSession(user: StubPerson) {
    const token = `session-${++this.issued}`;
    this.sessions.set(token, user.id);
    return {
      access_token: token,
      token_type: 'Bearer',
      expires_at: '2027-01-01T00:00:00Z',
      user: { id: user.id, display_name: user.display_name, username: user.username },
      organization_id: 'org-1',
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
          id: 'org-1',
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
      if (method === 'POST') space.members[String(body?.user_id)] = body?.role as never;
      if (method === 'PATCH') space.members[member[3]!] = body?.role as never;
      if (method === 'DELETE') delete space.members[member[3]!];
      return send(204);
    }

    if (path === '/v1/captures') {
      return send(201, { evidence_id: 'ev-1', status: 'received' });
    }
    if (path === '/v1/missions' && method === 'GET') {
      return send(200, {
        items: this.missions
          .filter((m) => asked.includes(m.space_id) && mine.some((s) => s.id === m.space_id))
          .map((m, i) => ({
            id: `m-${i}-${m.space_id}`,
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
    if (path === '/v1/claims/review-queue') return send(200, { items: [] });
    if (path === '/v1/evidence/audio') {
      return send(200, { items: this.voiceNotes, next_cursor: null });
    }
    if (path === '/v1/notifications') return send(200, { items: [], unread_count: 0 });
    if (path === '/v1/devices') return send(200, { items: [] });
    if (path === '/v1/devices/enrollments') {
      return send(201, { code: 'PAIR-1234', expires_at: '2026-12-22T10:00:00Z' });
    }
    return problem(404, 'Not stubbed.');
  }
}
