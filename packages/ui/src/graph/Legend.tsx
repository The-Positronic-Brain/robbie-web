import {
  ENTITY_ENCODING,
  EDGE_ENCODING,
  EDGE_KINDS,
  KIND_ENCODING,
  NODE_KINDS,
  STATE_ENCODING,
  type ClaimState,
  type EntityType,
} from './model.ts';
import { EdgeSwatch, NodeSwatch } from './GraphIcon';

const ENTITY_TYPES: EntityType[] = ['person', 'organization', 'project', 'place'];
const STATES: ClaimState[] = ['held', 'in_doubt', 'contested', 'proposed', 'withdrawn'];

/** Everything the picture says with shape, icon, outline and line style, in one place. */
export function Legend() {
  return (
    <div className="graph-legend" role="region" aria-label="Legend">
      <section>
        <h3>Points</h3>
        <ul>
          {NODE_KINDS.filter((k) => k !== 'entity').map((kind) => (
            <li key={kind}>
              <NodeSwatch kind={kind} />
              <span>
                <strong>{KIND_ENCODING[kind].label}</strong>
                <small>{KIND_ENCODING[kind].help}</small>
              </span>
            </li>
          ))}
          {ENTITY_TYPES.map((type) => (
            <li key={type}>
              <NodeSwatch kind="entity" icon={ENTITY_ENCODING[type].icon} />
              <span>
                <strong>{ENTITY_ENCODING[type].label}</strong>
                <small>Named by claims.</small>
              </span>
            </li>
          ))}
        </ul>
        <p className="muted graph-legend__note">Bigger means more connections and more evidence.</p>
      </section>
      <section>
        <h3>Where a claim stands</h3>
        <ul>
          {STATES.map((state) => (
            <li key={state}>
              <NodeSwatch kind="claim" state={state} />
              <span>
                <strong>{STATE_ENCODING[state].label}</strong>
                <small>{STATE_ENCODING[state].help}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3>Lines</h3>
        <ul>
          {EDGE_KINDS.map((kind) => (
            <li key={kind}>
              <EdgeSwatch kind={kind} />
              <span>
                <strong>{EDGE_ENCODING[kind].label}</strong>
                <small>{EDGE_ENCODING[kind].help}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3>Moving around</h3>
        <ul className="graph-legend__keys">
          <li>
            <span>
              <kbd>+N</kbd>
              <small>on a point: neighbours not shown. Click to open them.</small>
            </span>
          </li>
          <li>
            <span>
              <kbd>Click</kbd>
              <small>select and read. Double-click: focus on it.</small>
            </span>
          </li>
          <li>
            <span>
              <kbd>← ↑ → ↓</kbd>
              <small>
                move between points; <kbd>N</kbd> cycles neighbours.
              </small>
            </span>
          </li>
          <li>
            <span>
              <kbd>Enter</kbd>
              <small>
                focus; <kbd>E</kbd> open or close neighbours; <kbd>Esc</kbd> clear.
              </small>
            </span>
          </li>
          <li>
            <span>
              <kbd>+ − 0</kbd>
              <small>zoom in, out, fit. Drag to pan; pinch on touch.</small>
            </span>
          </li>
        </ul>
      </section>
    </div>
  );
}
