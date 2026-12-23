import { readableStatement } from '../voices.ts';
/** An accepted claim beside the new wording proposed for it. Neither is chosen in advance. */
export function Wording({ old, proposed }: { old: string; proposed: string }) {
  return (
    <div className="wording">
      <div>
        <span className="chip chip--gold">Accepted now</span>
        <p className="statement">{readableStatement(old)}</p>
      </div>
      <div>
        <span className="chip chip--quiet">Proposed wording</span>
        <p className="statement">{readableStatement(proposed)}</p>
      </div>
    </div>
  );
}
