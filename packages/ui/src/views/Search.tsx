import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useLatest, useNotesChanged } from '../hooks';
import { SpaceFilter, SpaceTag, useViewScope } from '../components/Spaces';
import type { SearchResponse } from '@robbie-brain/sdk';
import { useClient } from '../session';
import { Empty, ErrorNote, Panel } from '../components/Bits';
import { FileText, Search as SearchIcon } from 'lucide-react';
import { Glyph } from '../components/Glyph';

export function Search() {
  const { client } = useClient();
  const view = useViewScope();
  const latest = useLatest();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  /** The words of the results on screen. */
  const asked = useRef('');
  // A deleted note leaves the results at once; the same search is made again.
  useNotesChanged(
    useCallback(() => {
      if (!asked.current) return;
      const current = latest();
      setResults(null);
      client
        .search({ query: asked.current, space_ids: view.ids, limit: 20 })
        .then((response) => {
          if (current()) setResults(response);
        })
        .catch(setError);
    }, [client, view.ids.join(','), latest]),
  );

  // Results belong to the scope they were asked in.
  useEffect(() => {
    latest();
    asked.current = '';
    setResults(null);
    setBusy(false);
  }, [view.scope, latest]);

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="square" tone="claim" icon={SearchIcon} size={44} />
          <div>
            <h1>Search</h1>
            <p className="muted measure" style={{ marginTop: 'var(--s2)' }}>
              Searches only what you can reach, and every result carries the passage it matched.
            </p>
          </div>
        </div>
      </div>

      <form
        className="row searchbar"
        role="search"
        style={{ marginBottom: 'var(--s5)' }}
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setError(null);
          const current = latest();
          asked.current = query;
          client
            // Scope is explicit on every query (§3.6). There is no "everything" option in
            // this UI because there is none in the API.
            .search({ query, space_ids: view.ids, limit: 20 })
            .then((response) => {
              if (current()) setResults(response);
            })
            .catch(setError)
            .finally(() => setBusy(false));
        }}
      >
        <input
          className="input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search captured evidence"
          aria-label="Search captured evidence"
          required
        />
        <button className="btn btn--primary" disabled={busy}>
          {busy ? 'Searching…' : 'Search'}
        </button>
      </form>

      <ErrorNote error={error} />
      <SpaceFilter view={view} />

      {results === null ? null : results.hits.length === 0 ? (
        <Empty
          title="No matches"
          glyph={<Glyph shape="square" tone="claim" outline="dotted" icon={SearchIcon} size={52} />}
        >
          Nothing you can read matches that. Try fewer words, or capture the source first.
        </Empty>
      ) : (
        <Panel title="Results" count={results.hits.length}>
          <div className="stack">
            {results.hits.map((hit) => (
              // A hit is a note (evidence), so it wears the note's hexagon, not a claim's rail.
              <article key={hit.evidence_id} className="hit">
                <Glyph shape="hexagon" tone="note" icon={FileText} size={32} />
                <div className="hit__body">
                  <h3>{hit.title ?? 'Untitled'}</h3>
                  {hit.citations.slice(0, 2).map((citation) => (
                    <p
                      key={citation.segment_id}
                      className="measure"
                      style={{ marginTop: 'var(--s2)', color: 'var(--ink-muted)' }}
                    >
                      <Snippet text={citation.snippet} />
                    </p>
                  ))}
                  <div className="apparatus">
                    {sourceLabel(hit) ? <span>{sourceLabel(hit)} ·</span> : null}
                    <SpaceTag spaceId={hit.space_id} />
                    <span>matched by {hit.matched_by.join(' + ')}</span>
                    <span>· {hit.citations.length} passage(s)</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <p className="apparatus" style={{ marginTop: 'var(--s4)' }}>
            {results.total_candidates} candidate passage(s) · {results.took_ms} ms
          </p>
        </Panel>
      )}
    </>
  );
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

/**
 * A snippet with its matched terms in bold, rendered as text, never as HTML.
 *
 * Snippets are the document's own words, and documents include imported notes and text an
 * agent captured. Rendering them as HTML ran any markup they carried in this session (and, in
 * the desktop app, next to the file bridge). A current server escapes them; an older one does
 * not, so this splits on `<b>` alone and lets React escape everything else either way.
 */
function Snippet({ text }: { text: string }) {
  const parts = text.split(/(<b>|<\/b>)/);
  let bold = false;
  return (
    <>
      {parts.map((part, index) => {
        if (part === '<b>') {
          bold = true;
          return null;
        }
        if (part === '</b>') {
          bold = false;
          return null;
        }
        const plain = part.replace(/&(amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity]!);
        return bold ? <b key={index}>{plain}</b> : <Fragment key={index}>{plain}</Fragment>;
      })}
    </>
  );
}

/**
 * Where a hit came from, when it is not the person's own words (ADR 0024). Read defensively:
 * a server older than the label sends none, and then nothing is shown.
 */
function sourceLabel(hit: object): string | null {
  const source = (hit as { source_type?: string }).source_type;
  switch (source) {
    case 'import':
      return 'imported';
    case 'model':
      return 'captured by an agent';
    case 'connector':
      return 'from a connector';
    case 'system':
      return 'written by the server';
    default:
      return null;
  }
}
