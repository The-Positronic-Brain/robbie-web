import { doubtWords } from '../note-deletion';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ClaimProvenanceView, ReviewQueueClaim } from '@robbie-brain/sdk';
import { ArrowUpRight, Focus, Minus, Plus, X } from 'lucide-react';
import { useNotesChanged } from '../hooks';
import { useClient } from '../session';
import { ErrorNote } from '../components/Bits';
import { ReviewActions } from '../views/Review';
import { Wording } from '../components/Wording';
import { UnnamedVoices } from '../components/UnnamedVoices';
import { proposalNote } from '../voices.ts';
import { STANDING_HELP, STANDING_LABEL, standingOf } from '../standing';
import { ENTITY_KIND } from '../entity-kinds';
import { colourVariable } from '../organizations.ts';
import {
  EDGE_ENCODING,
  KIND_ENCODING,
  STATE_ENCODING,
  describeNode,
  type GNode,
  type GraphData,
} from './model.ts';
import { EdgeSwatch, GraphIcon, nodeSwatchFor } from './GraphIcon';

interface Props {
  node: GNode;
  data: GraphData;
  visible: ReadonlySet<string>;
  hiddenNeighbours: number;
  expanded: boolean;
  queueItem: ReviewQueueClaim | undefined;
  onSelect(id: string): void;
  onFocus(id: string): void;
  onToggleExpand(id: string): void;
  onClose(): void;
  onChanged(): void;
  /** Named when the picture holds more than one. */
  organization: string | undefined;
  organizationSlot: number | null;
}

/**
 * The side panel: what the selected point says, where it stands, what it rests on, and the
 * actions the rest of the app already has. Its list of connections is also the text
 * alternative to the picture, so it names every neighbour, shown or not.
 */
export function Detail({
  node,
  data,
  visible,
  hiddenNeighbours,
  expanded,
  queueItem,
  onSelect,
  onFocus,
  onToggleExpand,
  onClose,
  onChanged,
  organization,
  organizationSlot,
}: Props) {
  const { client, spaceIds } = useClient();
  const [provenance, setProvenance] = useState<ClaimProvenanceView | null>(null);
  const [error, setError] = useState<unknown>(null);

  // A deleted note may have been quoted here: read the provenance again.
  const [round, setRound] = useState(0);
  useNotesChanged(useCallback(() => setRound((n) => n + 1), []));

  useEffect(() => {
    setProvenance(null);
    setError(null);
    if (node.kind !== 'claim') return;
    let current = true;
    client
      .claimProvenance(node.id, spaceIds)
      .then((p) => current && setProvenance(p))
      .catch((cause: unknown) => current && setError(cause));
    return () => {
      current = false;
    };
  }, [client, spaceIds, node.id, node.kind, round]);

  const connections = useMemo(
    () =>
      (data.incident.get(node.id) ?? []).flatMap((edge) => {
        const outgoing = edge.source === node.id;
        const other = data.byId.get(outgoing ? edge.target : edge.source);
        return other ? [{ edge, other, outgoing }] : [];
      }),
    [data, node.id],
  );

  const title =
    node.kind === 'entity'
      ? (ENTITY_KIND[node.detail ?? ''] ?? KIND_ENCODING.entity.label)
      : KIND_ENCODING[node.kind].label;
  const standing = provenance
    ? standingOf({
        review_state: provenance.claim.review_state,
        needs_review_reason: provenance.claim.needs_review_reason,
        retracted_at: provenance.claim.retracted_at,
        contradicted:
          provenance.contradictions.some((c) => c.status === 'open') || node.state === 'contested',
      })
    : null;

  return (
    <aside className="graph-detail" id="graph-detail" tabIndex={-1} aria-label="Selected point">
      <header className="graph-detail__head">
        {nodeSwatchFor(node, 34)}
        <div>
          <h2>{title}</h2>
          <p className="graph-detail__sub">
            {node.state ? STATE_ENCODING[node.state].label : KIND_ENCODING[node.kind].help}
          </p>
        </div>
        <button
          className="graph-iconbtn"
          onClick={onClose}
          aria-label="Clear selection"
          title="Clear selection (Esc)"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      <p className="graph-detail__text">{node.label}</p>
      {organization ? (
        <p className="graph-detail__org">
          <span
            className="orgdot"
            aria-hidden="true"
            style={{ background: colourVariable(organizationSlot) }}
          />
          In {organization}
        </p>
      ) : null}

      <div className="apparatus">
        {node.detail && node.kind !== 'entity' ? (
          <span>{node.detail.replace(/_/g, ' ')}</span>
        ) : null}
        {node.at ? <span>{new Date(node.at).toLocaleString()}</span> : null}
        <span>
          {node.degree} connection{node.degree === 1 ? '' : 's'}
        </span>
        {node.kind === 'claim' ? <span>{node.supportCount} supporting</span> : null}
      </div>

      <div className="graph-detail__actions">
        <button className="btn btn--small btn--primary" onClick={() => onFocus(node.id)}>
          <Focus size={14} aria-hidden="true" /> Focus here
        </button>
        {hiddenNeighbours > 0 || expanded ? (
          <button className="btn btn--small" onClick={() => onToggleExpand(node.id)}>
            {hiddenNeighbours > 0 ? (
              <>
                <Plus size={14} aria-hidden="true" /> Show {hiddenNeighbours} more
              </>
            ) : (
              <>
                <Minus size={14} aria-hidden="true" /> Hide neighbours
              </>
            )}
          </button>
        ) : null}
        {node.kind === 'mission' ? (
          <Link className="btn btn--small" to={`/missions/${node.id}`}>
            <ArrowUpRight size={14} aria-hidden="true" /> Open mission
          </Link>
        ) : null}
        {node.kind === 'entity' ? (
          <Link className="btn btn--small" to={`/entities?entity=${encodeURIComponent(node.id)}`}>
            <ArrowUpRight size={14} aria-hidden="true" /> Rename, merge or add names
          </Link>
        ) : null}
        {node.kind === 'evidence' ? (
          <Link className="btn btn--small" to={node.icon === 'mic' ? '/voice' : '/notes'}>
            <ArrowUpRight size={14} aria-hidden="true" /> Open{' '}
            {node.icon === 'mic' ? 'voice notes' : 'notes'}
          </Link>
        ) : null}
      </div>

      {node.kind === 'claim' ? (
        <section className="graph-detail__section" aria-label="Where this claim stands">
          <ErrorNote error={error} />
          {standing ? (
            <>
              <p>
                <strong>{STANDING_LABEL[standing]}.</strong> {STANDING_HELP[standing]}
              </p>
              {provenance?.claim.source_corrected ? (
                <p className="review-note">The note was corrected after this was read from it.</p>
              ) : null}
              {queueItem?.correction_of && !queueItem.needs_review_since ? (
                <Wording old={queueItem.correction_of.statement} proposed={queueItem.statement} />
              ) : null}
              {provenance?.claim.needs_review_reason ? (
                <p className="review-note">{doubtWords(provenance.claim.needs_review_reason)}</p>
              ) : null}
              {provenance && provenance.support.length > 0 ? (
                <>
                  <h3>Evidence</h3>
                  <ul className="graph-quotes">
                    {provenance.support.map((s, i) => {
                      const source = s.evidence_id ? data.byId.get(s.evidence_id) : undefined;
                      return (
                        <li key={i}>
                          {s.excerpt ? <blockquote>{s.excerpt}</blockquote> : null}
                          {s.source_corrected ? (
                            <p className="muted">These words have been corrected since.</p>
                          ) : null}
                          {source ? (
                            <button className="btn btn--small" onClick={() => onSelect(source.id)}>
                              {source.label}
                            </button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : provenance ? (
                <p className="muted">No evidence attached: this one rests on a person’s word.</p>
              ) : null}
            </>
          ) : error ? null : (
            <div
              className="skeleton"
              style={{ width: '70%' }}
              aria-busy="true"
              aria-label="Loading"
            />
          )}
          {queueItem?.review_state === 'proposed' ? (
            <UnnamedVoices
              statement={queueItem.statement}
              spaceId={queueItem.space_id}
              noteId={
                proposalNote(queueItem) ??
                provenance?.support.find((s) => s.evidence_id)?.evidence_id
              }
            />
          ) : null}
          {queueItem ? (
            <div className="graph-detail__review">
              <ReviewActions claim={queueItem} onDone={onChanged} />
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="graph-detail__section" aria-label="Connections">
        <h3>
          Connections{' '}
          {connections.length > 0 ? <span className="mono muted">{connections.length}</span> : null}
        </h3>
        {connections.length === 0 ? (
          <p className="muted">No connections to anything else drawn here.</p>
        ) : (
          <ul className="graph-connections">
            {connections.map(({ edge, other, outgoing }) => {
              const enc = EDGE_ENCODING[edge.kind];
              const shown = visible.has(other.id);
              return (
                <li key={edge.id}>
                  <EdgeSwatch kind={edge.kind} width={36} />
                  <span className="muted">{outgoing ? enc.label : `${enc.label} this:`}</span>
                  <button
                    className="graph-connection"
                    onClick={() => onSelect(other.id)}
                    title={describeNode(other)}
                  >
                    <GraphIcon name={other.icon} size={14} />
                    <span>{other.label}</span>
                    {shown ? null : <em>not shown</em>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </aside>
  );
}
