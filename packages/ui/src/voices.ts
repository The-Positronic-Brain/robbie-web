/** Voices of a recording: how their labels read, and what naming them sends. No React in here. */

/** The most lines one transcript correction may carry. */
export const BATCH = 500;
export const MAX_SPEAKER = 100;

const LABEL = /^speaker_(\d+)$/;

export const isUnnamed = (label: string): boolean => LABEL.test(label);

/** A diarizer's label as people read it; a typed name is shown as it is. */
export const voiceName = (label: string): string => label.replace(LABEL, 'Voice $1');

/** For display only: what is stored and sent keeps the label. */
export const readableStatement = (statement: string): string =>
  statement.replace(/\bspeaker_(\d+)\b/g, 'Voice $1');

/** The voices a statement still calls by number. */
export const unnamedVoices = (statement: string): string[] => [
  ...new Set(readableStatement(statement).match(/\bVoice \d+\b/g)),
];

export function noNameWords(voices: readonly string[]): string {
  const last = voices.at(-1);
  return voices.length > 1
    ? `${voices.slice(0, -1).join(', ')} and ${last} have no name yet.`
    : `${last} has no name yet.`;
}

interface Line {
  id: string;
  speaker: string | null;
  content: string;
  edited_at?: string | null;
  original_speaker?: string | null;
}

export interface Voice<L> {
  label: string;
  name: string;
  unnamed: boolean;
  /** The line most likely to tell who it is. */
  longest: L;
}

/** One entry per label, in order of first appearance. */
export function voicesOf<L extends Line>(lines: readonly L[]): Voice<L>[] {
  const found = new Map<string, Voice<L>>();
  for (const line of lines) {
    const label = line.speaker;
    if (!label) continue;
    const voice = found.get(label);
    if (!voice) {
      found.set(label, { label, name: voiceName(label), unnamed: isUnnamed(label), longest: line });
    } else if (line.content.length > voice.longest.content.length) {
      voice.longest = line;
    }
  }
  return [...found.values()];
}

export function quote(content: string, max = 90): string {
  if (content.length <= max) return content;
  const cut = content.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : max).trimEnd()}…`;
}

/** What a person typed where a label was shown: "Voice 2" means the label it stands for. */
export const storedSpeaker = (typed: string, labels: readonly string[]): string =>
  labels.find((label) => voiceName(label) === typed) ?? typed;

/** Every line of each voice given a new name, speaker only. An empty name changes nothing. */
export function renameSegments(
  lines: readonly Line[],
  typed: Readonly<Record<string, string>>,
): { id: string; speaker: string }[] {
  const labels = voicesOf(lines).map((voice) => voice.label);
  return lines.flatMap((line) => {
    const label = line.speaker;
    if (!label) return [];
    const name = (typed[label] ?? '').trim().slice(0, MAX_SPEAKER).trim();
    if (!name) return [];
    const speaker = storedSpeaker(name, labels);
    return speaker === label ? [] : [{ id: line.id, speaker }];
  });
}

export function batches<T>(items: readonly T[], size = BATCH): T[][] {
  const out: T[][] = [];
  for (let at = 0; at < items.length; at += size) out.push(items.slice(at, at + size));
  return out;
}

/**
 * Which of four tints each label gets. It follows the diarizer's voice, which naming does not
 * change, so a voice keeps its colour under its new name.
 */
export function toneByLabel(lines: readonly Line[]): Map<string, number> {
  const heard = (line: Line) => (line.edited_at ? line.original_speaker : line.speaker) ?? '';
  const order: string[] = [];
  const counts = new Map<string, Map<string, number>>();
  for (const line of lines) {
    const machine = heard(line);
    if (machine && !order.includes(machine)) order.push(machine);
    if (!line.speaker) continue;
    const of = counts.get(line.speaker) ?? new Map<string, number>();
    counts.set(line.speaker, of.set(machine, (of.get(machine) ?? 0) + 1));
  }
  const tones = new Map<string, number>();
  for (const [label, of] of counts) {
    // Most of its lines; the first heard on a tie.
    const [machine] = [...of].sort((a, b) => b[1] - a[1])[0]!;
    const at = order.indexOf(machine);
    tones.set(label, ((at < 0 ? order.length : at) % 4) + 1);
  }
  return tones;
}

/** Opens a note with "Name the voices" showing, on either kind of server. */
export const voicesPath = (noteId: string): string =>
  `/voice?open=${encodeURIComponent(noteId)}&voices=name`;

/**
 * The note a proposal was read from, which newer servers send with the review queue.
 *
 * TODO(SDK 0.1.8): read `claim.evidence_id` directly and drop this.
 */
export function proposalNote(claim: object): string | undefined {
  const id = (claim as { evidence_id?: unknown }).evidence_id;
  return typeof id === 'string' && id ? id : undefined;
}
