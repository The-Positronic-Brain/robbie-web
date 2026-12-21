import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EDGE_ENCODING,
  EDGE_KINDS,
  KIND_ENCODING,
  NODE_KINDS,
  STATE_ENCODING,
  allFilters,
  buildGraph,
  collapseNode,
  cycle,
  describeNode,
  entityTypeOf,
  expandNode,
  focusView,
  hiddenCount,
  iconFor,
  nodeRadius,
  overviewView,
  passingNeighbours,
  pickInDirection,
  searchNodes,
  showAllView,
  toggleIn,
  truncateLabel,
  visibleIds,
  wrapLabel,
  type InputGraph,
  type InputNode,
  type View,
} from './model.ts';

const node = (
  id: string,
  kind: InputNode['kind'],
  label = id,
  detail: string | null = null,
  extra: Partial<InputNode> = {},
): InputNode => ({ id, kind, label, space_id: 's', detail, at: null, ...extra });

/** mission m ← claims c1..c3; c1 ← evidence e1; c2 rests on c1; c3 contradicts c2; Ines named by c1, c2. */
const small: InputGraph = {
  nodes: [
    node('m', 'mission', 'Launch'),
    node('c1', 'claim', 'The launch is in March.', 'fact'),
    node('c2', 'claim', 'Hiring must finish by February.', 'commitment'),
    node('c3', 'claim', 'Hiring can wait until April.'),
    node('e1', 'evidence', 'Planning note', 'audio_upload'),
    node('p1', 'entity', 'Ines', 'person'),
    node('x', 'entity', 'Halcyon', 'spaceship'),
  ],
  edges: [
    { source: 'c1', target: 'm', kind: 'in_mission', detail: null },
    { source: 'c2', target: 'm', kind: 'in_mission', detail: null },
    { source: 'c3', target: 'm', kind: 'in_mission', detail: null },
    { source: 'e1', target: 'c1', kind: 'supports', detail: null },
    { source: 'c2', target: 'c1', kind: 'depends_on', detail: null },
    { source: 'c3', target: 'c2', kind: 'contradicts', detail: null },
    { source: 'c1', target: 'p1', kind: 'mentions', detail: null },
    { source: 'c2', target: 'p1', kind: 'mentions', detail: null },
    { source: 'ghost', target: 'c1', kind: 'supports', detail: null },
    { source: 'c1', target: 'c1', kind: 'depends_on', detail: null },
  ],
};

test('every node kind, edge kind and claim state has an encoding with a non-colour cue', () => {
  for (const kind of NODE_KINDS) {
    assert.ok(KIND_ENCODING[kind].icon);
    assert.ok(KIND_ENCODING[kind].shape);
  }
  for (const kind of EDGE_KINDS) assert.ok(EDGE_ENCODING[kind].label);
  // No two edge kinds share both a dash pattern and a head: a line is never told apart by
  // colour alone.
  const seen = new Set<string>();
  for (const kind of EDGE_KINDS) {
    const e = EDGE_ENCODING[kind];
    const key = `${e.dash.join(',')}|${e.head}`;
    assert.ok(!seen.has(key), `edge style of ${kind} duplicates another`);
    seen.add(key);
  }
  // The four states differ in outline, not only in colour.
  const outlines = new Set(Object.values(STATE_ENCODING).map((s) => s.outline));
  assert.equal(outlines.size, Object.keys(STATE_ENCODING).length);
  // Each kind has its own shape.
  assert.equal(new Set(NODE_KINDS.map((k) => KIND_ENCODING[k].shape)).size, NODE_KINDS.length);
});

test('buildGraph drops dangling and self lines and computes degree and support', () => {
  const g = buildGraph(small);
  assert.equal(g.edges.length, 8);
  assert.equal(g.byId.get('c1')!.degree, 4);
  assert.equal(g.byId.get('c1')!.supportCount, 1);
  assert.deepEqual(g.neighbours.get('p1'), ['c1', 'c2']);
  assert.equal(g.byId.get('x')!.degree, 0);
});

test('claim state: contradiction contests both ends, the review queue marks doubt', () => {
  const g = buildGraph(small, { inDoubt: new Set(['c1']) });
  assert.equal(g.byId.get('c2')!.state, 'contested');
  assert.equal(g.byId.get('c3')!.state, 'contested');
  assert.equal(g.byId.get('c1')!.state, 'in_doubt');
  assert.equal(g.byId.get('m')!.state, null);
  const withdrawn = buildGraph({
    nodes: [node('a', 'claim', 'a', null, { review_state: 'superseded' })],
    edges: [],
  });
  assert.equal(withdrawn.byId.get('a')!.state, 'withdrawn');
});

test('entity types and icons', () => {
  assert.equal(entityTypeOf('place'), 'place');
  assert.equal(entityTypeOf('spaceship'), 'other');
  assert.equal(entityTypeOf(null), 'other');
  assert.equal(iconFor('entity', 'organization'), 'building-2');
  assert.equal(iconFor('evidence', 'audio_upload'), 'mic');
  assert.equal(iconFor('evidence', 'note'), 'file-text');
  const g = buildGraph(small);
  assert.equal(describeNode(g.byId.get('p1')!), 'Person: Ines');
  assert.equal(describeNode(g.byId.get('c1')!), 'Claim: The launch is in March.');
});

test('importance grows with lines and evidence, and is bounded', () => {
  const base = { kind: 'claim' as const, degree: 0, supportCount: 0 };
  assert.ok(nodeRadius({ ...base, degree: 8 }) > nodeRadius(base));
  assert.ok(nodeRadius({ ...base, supportCount: 3 }) > nodeRadius(base));
  assert.ok(nodeRadius({ ...base, degree: 1_000_000 }) <= KIND_ENCODING.claim.baseRadius + 14);
});

test('filters hide kinds, states and edge kinds, and neighbours follow', () => {
  const g = buildGraph(small);
  const f = allFilters();
  assert.deepEqual(passingNeighbours(g, 'c1', f), ['c2', 'e1', 'm', 'p1']);
  const noEntities = { ...f, kinds: toggleIn(f.kinds, 'entity') };
  assert.deepEqual(passingNeighbours(g, 'c1', noEntities), ['c2', 'e1', 'm']);
  const noMentions = { ...f, edges: toggleIn(f.edges, 'mentions') };
  assert.deepEqual(passingNeighbours(g, 'c1', noMentions), ['c2', 'e1', 'm']);
  const noContested = { ...f, states: toggleIn(f.states, 'contested') };
  assert.deepEqual(passingNeighbours(g, 'c1', noContested), ['e1', 'm', 'p1']);
  // A claim state filter never hides non-claims.
  assert.ok(visibleIds(g, showAllView(g, noContested), noContested).has('p1'));
});

test('toggleIn does not mutate its input', () => {
  const a = new Set(['x']);
  const b = toggleIn(a, 'y');
  assert.equal(a.size, 1);
  assert.equal(b.size, 2);
  assert.equal(toggleIn(b, 'y').size, 1);
});

test('focus shows the point and one hop; two hops reach further', () => {
  const g = buildGraph(small);
  const f = allFilters();
  const one = visibleIds(g, focusView(g, 'e1', f, 1), f);
  assert.deepEqual([...one].sort(), ['c1', 'e1']);
  const two = visibleIds(g, focusView(g, 'e1', f, 2), f);
  assert.deepEqual([...two].sort(), ['c1', 'c2', 'e1', 'm', 'p1']);
});

test('expanding adds neighbours and counts hidden ones; collapsing takes them away', () => {
  const g = buildGraph(small);
  const f = allFilters();
  let view = focusView(g, 'e1', f, 1);
  let visible = visibleIds(g, view, f);
  assert.equal(hiddenCount(g, 'c1', visible, f), 3);
  assert.equal(hiddenCount(g, 'e1', visible, f), 0);

  view = expandNode(view, 'c1');
  visible = visibleIds(g, view, f);
  assert.deepEqual([...visible].sort(), ['c1', 'c2', 'e1', 'm', 'p1']);
  assert.equal(hiddenCount(g, 'c1', visible, f), 0);
  assert.equal(expandNode(view, 'c1'), view);

  // Open one more level, then collapse c1: c2's expansion goes with it.
  view = expandNode(view, 'c2');
  assert.ok(visibleIds(g, view, f).has('c3'));
  const collapsed = collapseNode(g, view, 'c1', f);
  assert.deepEqual([...visibleIds(g, collapsed, f)].sort(), ['c1', 'e1']);
  assert.deepEqual(collapsed.expanded, ['e1']);
});

test('a collapsed point that is still reached another way stays', () => {
  const g = buildGraph(small);
  const f = allFilters();
  let view: View = { seeds: ['c1', 'c2'], expanded: [] };
  view = expandNode(expandNode(view, 'c1'), 'c2');
  view = collapseNode(g, view, 'c1', f);
  const visible = visibleIds(g, view, f);
  // p1 and m are still reached through c2.
  assert.ok(visible.has('p1') && visible.has('m'));
  assert.ok(!visible.has('e1'));
});

test('a small graph opens whole; a large one opens on its busiest hubs within budget', () => {
  const g = buildGraph(small);
  const f = allFilters();
  assert.equal(visibleIds(g, overviewView(g, f), f).size, 7);

  const nodes: InputNode[] = [];
  const edges: InputGraph['edges'][number][] = [];
  for (let h = 0; h < 6; h++) {
    nodes.push(node(`hub${h}`, 'entity', `Hub ${h}`, 'project'));
    for (let i = 0; i < 20 + h; i++) {
      nodes.push(node(`c${h}-${i}`, 'claim'));
      edges.push({ source: `c${h}-${i}`, target: `hub${h}`, kind: 'mentions', detail: null });
    }
  }
  const big = buildGraph({ nodes, edges });
  const view = overviewView(big, f, 30, 4);
  const visible = visibleIds(big, view, f);
  assert.ok(visible.size <= 30, `visible ${visible.size}`);
  assert.ok(visible.has('hub5'), 'the busiest hub is in');
  assert.ok(visible.size < big.nodes.length);
  // Deterministic.
  assert.deepEqual(overviewView(big, f, 30, 4), view);
  // A hub brings only some of its neighbours and says how many it keeps back.
  assert.equal(hiddenCount(big, 'hub5', visible, f), 25 - 4);
  // The picture is a map of several hubs, not one hub's crowd.
  assert.ok([...visible].filter((id) => id.startsWith('hub')).length >= 3);
});

test('search ranks prefix matches first, ignores accents and case, needs every word', () => {
  const g = buildGraph({
    nodes: [
      node('a', 'claim', 'Plan the launch'),
      node('b', 'entity', 'Lucía', 'person'),
      node('c', 'claim', 'The launch party'),
      node('d', 'claim', 'Unrelated'),
    ],
    edges: [],
  });
  assert.deepEqual(
    searchNodes(g, 'launch').map((n) => n.id),
    ['a', 'c'],
  );
  assert.deepEqual(
    searchNodes(g, 'LUCIA').map((n) => n.id),
    ['b'],
  );
  assert.deepEqual(
    searchNodes(g, 'the launch').map((n) => n.id),
    ['c', 'a'],
  );
  assert.deepEqual(searchNodes(g, '   '), []);
  assert.deepEqual(searchNodes(g, 'nothing here'), []);
});

test('truncateLabel cuts at a word and says so', () => {
  assert.equal(truncateLabel('short', 20), 'short');
  assert.equal(truncateLabel('  spaced   out  ', 20), 'spaced out');
  assert.equal(
    truncateLabel('The launch is in March, as agreed with everyone', 22),
    'The launch is in…',
  );
  assert.ok(truncateLabel('Supercalifragilisticexpialidocious', 10).endsWith('…'));
  assert.ok(truncateLabel('Supercalifragilisticexpialidocious', 10).length <= 10);
});

test('wrapLabel wraps to the width, caps the lines and ellipsises the rest', () => {
  const measure = (s: string) => s.length;
  assert.deepEqual(wrapLabel('one two three', 20, 2, measure), ['one two three']);
  assert.deepEqual(wrapLabel('one two three four', 9, 3, measure), ['one two', 'three', 'four']);
  const capped = wrapLabel('alpha beta gamma delta epsilon zeta', 11, 2, measure);
  assert.equal(capped.length, 2);
  assert.equal(capped[0], 'alpha beta');
  assert.ok(capped[1]!.endsWith('…'));
  assert.ok(capped.every((l) => measure(l) <= 11));
  assert.deepEqual(wrapLabel('', 10, 2, measure), []);
});

test('arrow keys pick the nearest point in that direction, or nothing', () => {
  const from = { x: 0, y: 0 };
  const near = [
    { id: 'r', x: 100, y: 20 },
    { id: 'r2', x: 300, y: 0 },
    { id: 'd', x: 10, y: 90 },
    { id: 'l', x: -80, y: -10 },
    { id: 'diag', x: 100, y: 100 },
  ];
  assert.equal(pickInDirection(from, near, 'right'), 'r');
  assert.equal(pickInDirection(from, near, 'down'), 'd');
  assert.equal(pickInDirection(from, near, 'left'), 'l');
  assert.equal(pickInDirection(from, near, 'up'), null);
});

test('cycle wraps in both directions', () => {
  assert.equal(cycle(['a', 'b', 'c'], 'c', 1), 'a');
  assert.equal(cycle(['a', 'b', 'c'], 'a', -1), 'c');
  assert.equal(cycle(['a', 'b', 'c'], null, 1), 'a');
  assert.equal(cycle(['a', 'b', 'c'], null, -1), 'c');
  assert.equal(cycle(['a', 'b', 'c'], 'zzz', 1), 'a');
  assert.equal(cycle([], 'a', 1), null);
});
