import { useCallback, useEffect, useState } from 'react';
import type { ReviewQueueClaim } from '@robbie-brain/sdk';
import { useClient, useSession } from '../session';
import { acceptRefusal } from '../corrected';
import { RereadCorrected } from '../components/RereadCorrected';
import { useLatest } from '../hooks';
import { SpaceFilter, useViewScope } from '../components/Spaces';
import { Claim } from '../components/Claim';
import { Empty, ErrorNote, Loading, Panel } from '../components/Bits';
import { Check, Quote, TriangleAlert } from 'lucide-react';
import { Glyph } from '../components/Glyph';

/**
 * The review queue (Epic K03).
 *
 * This is the screen the product exists for. Two different things land here and the
 * difference matters, so they are separated rather than merged into one list:
 *
 *   Proposed      — an agent suggested it; nothing relies on it yet. Decide whether to accept.
 *   Held, in doubt — already accepted and acted upon, but a premise beneath it moved
 *                    (ADR 0012). Decide whether it still holds.
 *
 * The second is the more urgent of the two: work has already been done on those claims. So it
 * is listed first.
 */
export function Review() {
  const { client } = useClient();
  const view = useViewScope();
  const latest = useLatest();
  const [claims, setClaims] = useState<ReviewQueueClaim[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  /** Why the last accept did not go through; kept here because its card may move or go. */
  const [notice, setNotice] = useState('');
  const { subscribe } = useSession();

  const load = useCallback(() => {
    if (view.ids.length === 0) {
      setClaims([]);
      return;
    }
    const current = latest();
    client
      .reviewQueue(view.ids)
      .then((response) => {
        if (!current()) return;
        setClaims(response.items);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (current()) setError(cause);
      });
  }, [client, view.ids.join(','), latest]);

  useEffect(load, [load]);
  useEffect(
    () =>
      subscribe((change) => {
        if (change.eventType?.startsWith('claim.')) load();
      }),
    [subscribe, load],
  );

  const inDoubt = claims?.filter((c) => c.needs_review_since) ?? [];
  const proposed = claims?.filter((c) => !c.needs_review_since) ?? [];

  return (
    <>
      <div className="page-head">
        <div className="page-head__title">
          <Glyph shape="square" tone="claim" icon={Quote} size={44} filled />
          <div>
            <h1>Review</h1>
            <p className="muted measure" style={{ marginTop: 'var(--s2)' }}>
              Agents propose; you decide. Nothing here is believed by the system until you accept
              it, and nothing stops being believed until you say so.
            </p>
          </div>
        </div>
      </div>

      <ErrorNote error={error} />
      <SpaceFilter view={view} />
      <RereadCorrected viewed={view.ids} onDone={load} />
      <p className="review-note reread__notice" role="status">
        {notice}
      </p>

      {claims === null ? (
        <Loading rows={5} />
      ) : claims.length === 0 ? (
        <Empty
          title="Nothing waiting on you"
          glyph={<Glyph shape="circle" tone="note" icon={Check} size={52} filled />}
        >
          When an agent proposes a claim, or a correction casts doubt on something already accepted,
          it appears here.
        </Empty>
      ) : (
        <>
          {inDoubt.length > 0 ? (
            <Panel
              title="Held, but in doubt"
              count={inDoubt.length}
              glyph={<Glyph shape="square" tone="warning" icon={TriangleAlert} size={32} />}
            >
              <p className="muted measure" style={{ marginBottom: 'var(--s4)' }}>
                These are still in use. A premise beneath each one changed, so they are worth
                re-reading before anything else relies on them further.
              </p>
              <div className="stack">
                {inDoubt.map((claim) => (
                  <Claim key={claim.id} claim={claim}>
                    <ReviewActions claim={claim} onDone={load} onNotice={setNotice} />
                  </Claim>
                ))}
              </div>
            </Panel>
          ) : null}

          {proposed.length > 0 ? (
            <Panel
              title="Proposed"
              count={proposed.length}
              glyph={<Glyph shape="square" tone="claim" outline="dashed" icon={Quote} size={32} />}
            >
              <p className="muted measure" style={{ marginBottom: 'var(--s4)' }}>
                Suggestions. Nothing relies on these yet.
              </p>
              <div className="stack">
                {proposed.map((claim) => (
                  <Claim key={claim.id} claim={claim}>
                    <ReviewActions claim={claim} onDone={load} onNotice={setNotice} />
                  </Claim>
                ))}
              </div>
            </Panel>
          ) : null}
        </>
      )}
    </>
  );
}

export function ReviewActions({
  claim,
  onDone,
  onNotice,
}: {
  claim: ReviewQueueClaim;
  onDone: () => void;
  /** Says why an accept did not go through. Without it, said here. */
  onNotice?: (words: string) => void;
}) {
  const { client } = useClient();
  const [refused, setRefused] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [flagged, setFlagged] = useState<number | null>(null);

  const hasEvidence = Number(claim.support_count) > 0;
  const alreadyHeld = Boolean(claim.needs_review_since);

  const say = onNotice ?? setRefused;
  // Always naming the version on screen: a claim changed since then is refused, not accepted.
  const accept = (userAssertion: boolean, replacesClaimId?: string) => {
    setBusy(true);
    setError(null);
    say('');
    client
      .acceptClaim(claim.id, userAssertion, {
        ...(claim.version !== undefined ? { expectedVersion: claim.version } : {}),
        ...(replacesClaimId !== undefined ? { replacesClaimId } : {}),
      })
      .then(onDone)
      .catch((cause: unknown) => {
        const words = acceptRefusal((cause as { status?: number }).status, claim.statement);
        if (!words) return setError(cause);
        say(words);
        onDone();
      })
      .finally(() => setBusy(false));
  };
  const old = alreadyHeld ? null : claim.correction_of;

  if (flagged !== null) {
    return (
      <p className="review-note">
        {flagged === 0
          ? 'Withdrawn. Nothing else depended on it.'
          : `Withdrawn. ${flagged} claim(s) that depended on it are now marked for re-reading.`}
      </p>
    );
  }

  return (
    <div className="stack--tight stack">
      <div className="row row--wrap">
        {alreadyHeld ? (
          <button
            className="btn btn--small btn--primary"
            disabled={busy}
            // Clearing the flag is expressed as accepting the claim again: the reader has
            // re-examined it and it still holds.
            onClick={() => accept(true)}
          >
            Still holds
          </button>
        ) : old ? (
          // Two equal choices: replacing is never what happens by default.
          <>
            <button
              className="btn btn--small"
              disabled={busy}
              onClick={() => accept(!hasEvidence, old.claim_id)}
            >
              Replace the old one
            </button>
            <button className="btn btn--small" disabled={busy} onClick={() => accept(!hasEvidence)}>
              Keep both
            </button>
          </>
        ) : (
          <button
            className="btn btn--small btn--primary"
            disabled={busy}
            // §11.3 — a claim with no evidence can only be accepted as a personal assertion,
            // so the button says which one the reader is doing.
            onClick={() => accept(!hasEvidence)}
          >
            {hasEvidence ? 'Accept' : 'Accept on my word'}
          </button>
        )}
        <button
          className="btn btn--small btn--danger"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            client
              .retractClaim(claim.id, 'Reviewed and rejected')
              .then((response) => setFlagged(response.flagged_dependents.length))
              .catch(setError)
              .finally(() => setBusy(false));
          }}
        >
          Withdraw
        </button>
      </div>

      {old ? (
        <p className="muted" style={{ fontSize: 13 }}>
          Keeping both leaves the old one in use, marked as in doubt.
        </p>
      ) : null}
      {refused ? (
        <p className="review-note" role="status">
          {refused}
        </p>
      ) : null}

      {!hasEvidence && !alreadyHeld ? (
        <p className="muted" style={{ fontSize: 13 }}>
          No evidence is attached, so accepting this records it on your authority rather than on a
          source.
        </p>
      ) : null}

      <ErrorNote error={error} />
    </div>
  );
}
