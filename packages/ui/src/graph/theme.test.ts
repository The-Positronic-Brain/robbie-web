import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contrastRatio, onColor, themeFor, WARNING } from './theme.ts';

for (const dark of [false, true]) {
  test(`${dark ? 'dark' : 'light'} theme: hues are distinct and legible on the surface`, () => {
    const t = themeFor(dark);
    const hues = Object.values(t.hue);
    assert.equal(new Set(hues).size, hues.length);
    for (const [name, colour] of Object.entries(t.hue)) {
      assert.ok(contrastRatio(colour, t.surface) >= 3, `${name} on the surface`);
      // The icon drawn on a solid fill of that hue must be legible too.
      assert.ok(contrastRatio(colour, t.onHue[name as keyof typeof t.hue]) >= 3, `${name} icon`);
    }
    assert.ok(contrastRatio(t.warning, t.surface) >= 3, 'warning ring');
    assert.ok(contrastRatio(t.critical, t.surface) >= 3, 'critical lines');
    // Status colours are never also category colours.
    assert.ok(!hues.includes(t.warning) && !hues.includes(t.critical));
  });
}

test('onColor picks the more legible of white and near-black', () => {
  assert.equal(onColor('#ffffff'), '#06101f');
  assert.equal(onColor('#06101f'), '#ffffff');
});

test('CSS tokens override the fallbacks and bad values fall back', () => {
  const t = themeFor(false, (name) => (name === '--ink' ? 'rgb(1, 2, 3)' : 'nonsense'));
  assert.equal(t.ink, '#010203');
  assert.equal(t.surface, '#f7fafc');
  assert.ok(WARNING.light && WARNING.dark);
});
