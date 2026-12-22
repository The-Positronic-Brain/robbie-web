/**
 * What the home screen says about the brain, derived from lists other screens own.
 *
 * Pure on purpose, and the same rules as the phone's `HomeSummary.kt`: the ordering and the
 * wording of "what needs you" are the parts worth testing without a browser, and the two
 * clients must not disagree about them.
 *
 * Every count is `number | null`, and null means "could not be read", never zero. A list that
 * failed to load must not read as an empty one: "nothing needs you" is a claim, and it is only
 * made when every source answered.
 */

/** Where one note is on its way from a recording to something the brain can read. */
export type NoteStage = 'waiting' | 'transcribing' | 'ready' | 'failed';

export function noteStage(ingestState: string): NoteStage {
  switch (ingestState) {
    case 'received':
    case 'stored':
      return 'waiting';
    case 'parsed':
      return 'transcribing';
    case 'failed':
      return 'failed';
    default:
      // segmented, enriched, proposed, reviewed, indexed, available: the words are there.
      return 'ready';
  }
}

/**
 * One thing that waits for a person, in the order they should see it.
 *
 * Urgency, not size: a claim in doubt may already have work resting on it, so it outranks a
 * fresh proposal; an open question blocks a mission, which outranks a message; a note that
 * failed to transcribe is still playable, so it comes last.
 */
export type NeedKind = 'in-doubt' | 'proposals' | 'questions' | 'unread' | 'failed-notes';

export const NEED_ORDER: readonly NeedKind[] = [
  'in-doubt',
  'proposals',
  'questions',
  'unread',
  'failed-notes',
];

export type NeedCounts = Partial<Record<NeedKind, number | null>>;

export interface Need {
  kind: NeedKind;
  count: number;
}

export interface HomeSummary {
  /** What has a count above zero, most urgent first. */
  needs: Need[];
  /** Sources asked for that could not be read. Shown as "Not checked yet", never as 0. */
  unknown: NeedKind[];
  total: number;
  /** Every source asked for answered, and none has anything waiting. */
  allClear: boolean;
}

export function homeSummary(counts: NeedCounts): HomeSummary {
  const asked = NEED_ORDER.filter((kind) => kind in counts);
  const needs: Need[] = [];
  const unknown: NeedKind[] = [];
  for (const kind of asked) {
    const value = counts[kind];
    if (value === null || value === undefined || !Number.isFinite(value)) unknown.push(kind);
    else if (value > 0) needs.push({ kind, count: Math.floor(value) });
  }
  const total = needs.reduce((sum, need) => sum + need.count, 0);
  return { needs, unknown, total, allClear: total === 0 && unknown.length === 0 };
}

/**
 * The one sentence at the top of the home screen.
 *
 * A count, not a repeat of the first row: the rows right below it already say what each thing
 * is, and this is what a screen reader announces when the state changes.
 */
export function homeHeadline(summary: HomeSummary): string {
  if (summary.total === 1) return '1 thing needs you.';
  if (summary.total > 1) return `${summary.total} things need you.`;
  if (summary.allClear) return 'All caught up.';
  return 'Your notes, and what came of them.';
}

/** Words for one need, without its number: "claims in doubt", "proposal to review". */
export function needWords(kind: NeedKind, count: number): string {
  const one = count === 1;
  switch (kind) {
    case 'in-doubt':
      return one ? 'claim in doubt' : 'claims in doubt';
    case 'proposals':
      return one ? 'proposal to review' : 'proposals to review';
    case 'questions':
      return one ? 'open question' : 'open questions';
    case 'unread':
      return one ? 'unread message' : 'unread messages';
    case 'failed-notes':
      return one ? 'note failed to transcribe' : 'notes failed to transcribe';
  }
}

/** What a source is called when it could not be read: "Review queue: not checked yet". */
export const NEED_SOURCE: Record<NeedKind, string> = {
  'in-doubt': 'Review queue',
  proposals: 'Review queue',
  questions: 'Open questions',
  unread: 'Inbox',
  'failed-notes': 'Voice notes',
};

/** Missions that still ask something of a person; done and abandoned ones do not. */
export function isOpenMission(state: string): boolean {
  return state !== 'done' && state !== 'abandoned';
}

export function missionStateLabel(state: string): string {
  switch (state) {
    case 'draft':
      return 'Draft';
    case 'active':
      return 'Active';
    case 'blocked':
      return 'Blocked';
    case 'review':
      return 'In review';
    case 'done':
      return 'Done';
    case 'abandoned':
      return 'Abandoned';
    default:
      return state ? state[0]!.toUpperCase() + state.slice(1) : 'Unknown';
  }
}

/**
 * Where a mission may go next, and what the button says.
 *
 * A mirror of the Brain Server's lifecycle (missions/domain/state-machine.ts), so the screen
 * offers only moves the server accepts; the server still decides, and a refusal is shown with
 * its reason. `reason` marks the moves the server will not take without one.
 */
export interface MissionMove {
  to: string;
  label: string;
  reason: boolean;
}

const MOVE_LABEL: Record<string, string> = {
  active: 'Start',
  blocked: 'Mark blocked',
  review: 'Send to review',
  done: 'Mark done',
  abandoned: 'Abandon',
};

const TRANSITIONS: Record<string, readonly string[]> = {
  draft: ['active', 'abandoned'],
  active: ['review', 'done', 'blocked', 'abandoned'],
  blocked: ['active', 'review', 'abandoned'],
  review: ['done', 'active', 'blocked', 'abandoned'],
  done: ['active'],
  abandoned: ['active'],
};

const NEEDS_REASON = new Set(['blocked', 'abandoned', 'done']);

export function missionMoves(state: string): MissionMove[] {
  return (TRANSITIONS[state] ?? []).map((to) => ({
    to,
    label:
      to === 'active' && state !== 'draft'
        ? state === 'blocked'
          ? 'Unblock'
          : state === 'review'
            ? 'Back to work'
            : 'Reopen'
        : (MOVE_LABEL[to] ?? to),
    reason: NEEDS_REASON.has(to),
  }));
}

/** A journal event in words a person reads: `claim.accepted` → "Claim accepted". */
export function eventWords(eventType: string): string {
  if (eventType === 'mission.entities_changed') return 'What the mission is about changed';
  if (eventType === 'claim.source_marked') return 'Claim read from words since corrected';
  if (eventType === 'claim.source_confirmed') return 'Claim checked against the corrected note';
  const [subject = '', ...rest] = eventType.split('.');
  const verb = rest.join(' ').replace(/_/g, ' ');
  const noun = subject.replace(/_/g, ' ');
  if (!verb) return noun ? noun[0]!.toUpperCase() + noun.slice(1) : 'Event';
  const phrase = `${noun} ${verb}`;
  return phrase[0]!.toUpperCase() + phrase.slice(1);
}

/** Items under the day they happened, newest day first, preserving the given order. */
export function groupByDay<T>(
  items: readonly T[],
  when: (item: T) => string,
  now: Date = new Date(),
): [string, T[]][] {
  const days = new Map<string, T[]>();
  for (const item of items) {
    const label = dayLabel(when(item), now);
    const bucket = days.get(label);
    if (bucket) bucket.push(item);
    else days.set(label, [item]);
  }
  return [...days.entries()];
}

export function dayLabel(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Undated';
  const midnight = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(date)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return date.toLocaleDateString(undefined, { weekday: 'long' });
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}
