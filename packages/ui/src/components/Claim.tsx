import { doubtWords } from '../note-deletion';
import { Swords, TriangleAlert } from 'lucide-react';
import { SpaceTag } from './Spaces';
import { Wording } from './Wording';
import { UnnamedVoices } from './UnnamedVoices';
import { proposalNote, readableStatement } from '../voices.ts';
import { STANDING_HELP, STANDING_LABEL, standingOf, type StandingInput } from '../standing';

/**
 * A claim, rendered as statement + apparatus.
 *
 * The wide column is what the claim says; the narrow line beneath is where it came from and
 * what is outstanding against it. Standing is carried by the rail rather than a badge, so it
 * is legible at a glance down a column of twenty claims without reading a single label.
 */
export function Claim({
  claim,
  justFlagged,
  noteId,
  children,
}: {
  claim: StandingInput & {
    id: string;
    statement: string;
    confidence?: number | null;
    source_type?: string;
    model_id?: string | null;
    support_count?: string;
    space_id?: string;
    source_corrected?: boolean;
    replaces?: { claim_id: string; statement: string }[];
    correction_of?: { claim_id: string; statement: string } | null;
  };
  /** Set briefly after a cascade flags this claim, to animate its rail. */
  justFlagged?: boolean;
  /** The note it was read from, where the screen already knows it. */
  noteId?: string;
  children?: React.ReactNode;
}) {
  const standing = standingOf(claim);
  const accepted = claim.review_state === 'accepted';
  const old = accepted ? null : claim.correction_of;

  return (
    <article
      className={`standing standing--${standing}${justFlagged ? ' standing--just-flagged' : ''}`}
    >
      {old ? (
        <Wording old={old.statement} proposed={claim.statement} />
      ) : (
        <p className="statement measure">{readableStatement(claim.statement)}</p>
      )}
      {/* For a proposal: accepting without naming stays possible. */}
      {claim.review_state === 'proposed' ? (
        <UnnamedVoices
          statement={claim.statement}
          spaceId={claim.space_id}
          noteId={noteId ?? proposalNote(claim)}
        />
      ) : null}

      {claim.source_corrected ? (
        <p className="review-note">
          The note was corrected after this was read from it.{' '}
          {accepted ? 'Check that it still holds.' : 'Check it against the note before accepting.'}
        </p>
      ) : null}
      {claim.replaces?.map((earlier) => (
        <p key={earlier.claim_id} className="muted replaced">
          Replaces the earlier wording: “{readableStatement(earlier.statement)}”
        </p>
      ))}

      {claim.needs_review_reason ? (
        // Never hidden and never abbreviated: this sentence is the entire reason the claim is
        // in front of the reader.
        <p className="review-note">{doubtWords(claim.needs_review_reason)}</p>
      ) : null}

      <div className="apparatus">
        {/* The map's badges: a warning triangle for doubt, crossed swords for a conflict. */}
        <span
          className={`standing-label standing-label--${standing}`}
          title={STANDING_HELP[standing]}
        >
          {standing === 'flagged' ? <TriangleAlert size={13} aria-hidden="true" /> : null}
          {standing === 'contradicted' ? <Swords size={13} aria-hidden="true" /> : null}
          {STANDING_LABEL[standing]}
        </span>
        {/*
          Who acted is never hidden or simplified (§0.5). Three cases, kept distinct because
          they carry different weight: a model proposing on its own authority, a person
          submitting something a model drafted, and a person asserting it themselves. A UI
          that collapsed the middle case into either neighbour would misattribute it.
        */}
        {claim.source_type === 'model' ? (
          <span>· proposed by {claim.model_id ?? 'a model'}</span>
        ) : claim.model_id ? (
          <span>· drafted by {claim.model_id}, submitted by a person</span>
        ) : claim.source_type === 'user' ? (
          <span>· asserted by a person</span>
        ) : null}
        {typeof claim.confidence === 'number' ? (
          <span>· confidence {claim.confidence.toFixed(2)}</span>
        ) : null}
        {claim.support_count !== undefined ? (
          <span>
            ·{' '}
            {Number(claim.support_count) === 0
              ? 'no evidence attached'
              : `${claim.support_count} piece(s) of evidence`}
          </span>
        ) : null}
        <SpaceTag spaceId={claim.space_id} />
        <span className="mono" style={{ color: 'var(--ink-faint)' }}>
          {claim.id.slice(0, 8)}
        </span>
      </div>

      {children ? <div style={{ marginTop: 'var(--s3)' }}>{children}</div> : null}
    </article>
  );
}
