import { useEffect, useRef, useState } from 'react';
import { Destination, useDestination } from '../components/Spaces';
import { useClient, useSession } from '../session';
import { ErrorNote, Panel } from '../components/Bits';
import { FileText } from 'lucide-react';
import { Glyph } from '../components/Glyph';

/**
 * Text into the brain: a note typed here, or Markdown files brought in (core issue #2).
 *
 * Both are `POST /v1/captures`. A typed note is the person's own; files are declared
 * `source_type: import` (ADR 0024), because a file someone keeps is not necessarily one they
 * wrote, and a search kept to their own words should be able to leave it out.
 */

/** The capture fields the published SDK types do not list yet; the server reads them. */
type CaptureInput = Parameters<ReturnType<typeof useClient>['client']['capture']>[0] & {
  media_type?: 'text/plain' | 'text/markdown';
  source_type?: 'import';
};

const MARKDOWN = /\.(md|markdown|mdown|mkd)$/i;
/** The server's own ceiling is 1 MB of text per capture. */
const MAX_BYTES = 1_000_000;

interface FileOutcome {
  name: string;
  outcome: 'saved' | 'skipped' | 'failed';
  detail?: string;
}

/** Writing a note, or bringing in files, with where it goes. */
export function TextComposer({ onSaved }: { onSaved?: () => void }) {
  const destination = useDestination();
  const { spaceId, spaces } = destination;
  const saved = onSaved ? { onSaved } : {};
  return spaces.length > 0 ? (
    <div className="stack">
      <Destination destination={destination} />
      <Write spaceId={spaceId} {...saved} />
      <Load spaceId={spaceId} {...saved} />
    </div>
  ) : (
    <p className="muted">This session cannot write into any space.</p>
  );
}

export function Notes() {
  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="hexagon" tone="note" icon={FileText} size={44} />
          <div>
            <h1>Text notes</h1>
            <p className="muted measure" style={{ marginTop: 'var(--s2)' }}>
              Write something down, or bring in Markdown files you already keep. Headings and code
              blocks are understood; front matter is kept but not cited.
            </p>
          </div>
        </div>
      </div>

      <TextComposer />
    </>
  );
}

export function Write({ spaceId, onSaved }: { spaceId: string; onSaved?: () => void }) {
  const { client } = useClient();
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);

  return (
    <Panel title="Write a note">
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim() || !spaceId) return;
          setBusy(true);
          setError(null);
          setSaved(null);
          const input: CaptureInput = {
            space_id: spaceId,
            text,
            media_type: 'text/markdown',
            ...(title.trim() ? { title: title.trim() } : {}),
          };
          client
            .capture(input)
            .then(() => {
              // Cleared only after the server has it: a failure leaves the text where it was.
              setSaved(title.trim() || 'Your note');
              setTitle('');
              setText('');
              onSaved?.();
            })
            .catch(setError)
            .finally(() => setBusy(false));
        }}
      >
        <input
          className="input"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Title (optional: the first heading is used otherwise)"
          aria-label="Title"
        />
        <textarea
          className="textarea"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={10}
          placeholder="Markdown works."
          aria-label="Note"
          required
        />
        <div className="row">
          <button className="btn btn--primary" disabled={busy || !text.trim() || !spaceId}>
            {busy ? 'Saving…' : 'Save'}
          </button>
          {saved ? <span className="muted">Saved: {saved}.</span> : null}
        </div>
        <ErrorNote error={error} />
      </form>
    </Panel>
  );
}

export function Load({ spaceId, onSaved }: { spaceId: string; onSaved?: () => void }) {
  const { client } = useClient();
  const [busy, setBusy] = useState(false);
  const [outcomes, setOutcomes] = useState<FileOutcome[]>([]);

  // A batch does not outlive the session that chose it.
  const { expired } = useSession();
  const stop = useRef(false);
  useEffect(() => {
    stop.current = expired;
    return () => {
      stop.current = true;
    };
  }, [expired]);

  const load = async (files: File[]) => {
    setBusy(true);
    setOutcomes([]);
    const results: FileOutcome[] = [];
    // One at a time, in order: a folder of notes is small, and a server that refuses one file
    // says why for that file rather than failing the batch.
    for (const file of files) {
      if (stop.current) break;
      const name = file.webkitRelativePath || file.name;
      if (!MARKDOWN.test(file.name)) {
        results.push({ name, outcome: 'skipped', detail: 'not Markdown' });
      } else if (file.size > MAX_BYTES) {
        results.push({ name, outcome: 'skipped', detail: 'over 1 MB' });
      } else {
        const text = await file.text();
        if (!text.trim()) {
          results.push({ name, outcome: 'skipped', detail: 'empty' });
        } else {
          const input: CaptureInput = {
            space_id: spaceId,
            text,
            media_type: 'text/markdown',
            source_type: 'import',
            occurred_at: new Date(file.lastModified).toISOString(),
            metadata: { source: 'web-upload', path: name, file_size: file.size },
          };
          try {
            await client.capture(input);
            results.push({ name, outcome: 'saved' });
          } catch (error) {
            results.push({
              name,
              outcome: 'failed',
              detail: error instanceof Error ? error.message : String(error),
            });
          }
        }
      }
      setOutcomes([...results]);
    }
    setBusy(false);
    onSaved?.();
  };

  const count = (kind: FileOutcome['outcome']) => outcomes.filter((o) => o.outcome === kind).length;

  return (
    <Panel title="Load Markdown files">
      <div className="stack">
        <p className="muted measure">
          Each file becomes one note, recorded as imported. Loading the same file again does not
          make a second copy. For a whole folder that stays in sync, use the desktop app or{' '}
          <span className="mono">brain import markdown</span>.
        </p>
        {spaceId ? null : <p className="muted">Choose where to save before choosing files.</p>}
        <label className={`filepick${busy ? ' filepick--busy' : ''}`}>
          <FileText size={22} aria-hidden="true" />
          <span>
            <span className="filepick__title">{busy ? 'Loading…' : 'Choose Markdown files'}</span>
            <span className="filepick__hint">.md files, up to 1 MB each</span>
          </span>
          <input
            className="visually-hidden"
            type="file"
            accept=".md,.markdown,.mdown,.mkd,text/markdown"
            multiple
            disabled={busy || !spaceId}
            aria-label="Markdown files"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              if (files.length > 0) void load(files);
            }}
          />
        </label>
        {outcomes.length > 0 ? (
          <>
            <p className="apparatus">
              {count('saved')} saved · {count('skipped')} skipped · {count('failed')} failed
              {busy ? ' · working…' : ''}
            </p>
            <ul className="stack stack--tight" style={{ listStyle: 'none', padding: 0 }}>
              {outcomes.map((o) => (
                <li key={o.name} className={o.outcome === 'failed' ? 'error' : undefined}>
                  <span className="mono">{o.name}</span> — {o.outcome}
                  {o.detail ? ` (${o.detail})` : ''}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </Panel>
  );
}
