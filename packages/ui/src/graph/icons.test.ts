import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ICON_NAMES } from './model.ts';
import { iconData, iconPathData, shapeToPath } from './icons.ts';

test('every icon the picture uses exists in lucide and yields path data', () => {
  for (const name of ICON_NAMES) {
    assert.ok(iconData(name), `lucide has no data for ${name}`);
    assert.ok(iconPathData(name).length > 10, `${name} has no path`);
    assert.ok(!/NaN|undefined/.test(iconPathData(name)), `${name} has a bad number`);
  }
});

test('shapes convert to path data', () => {
  assert.equal(shapeToPath(['line', { x1: 1, y1: 2, x2: 3, y2: 4 }]), 'M1 2L3 4');
  assert.equal(shapeToPath(['polyline', { points: '1 2 3 4 5 6' }]), 'M1 2L3 4L5 6');
  assert.ok(shapeToPath(['circle', { cx: 12, cy: 7, r: 4 }]).startsWith('M8 7a4 4'));
  assert.equal(shapeToPath(['rect', { x: 2, y: 3, width: 4, height: 5 }]), 'M2 3h4v5h-4Z');
  assert.equal(shapeToPath(['blob', {}]), '');
});
