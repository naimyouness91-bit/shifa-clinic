import test from 'node:test';
import assert from 'node:assert/strict';
import { getGreeting } from './greeting.js';

const pad = (n) => String(n).padStart(2, '0');

// Les bornes sont vérifiées dans l'ordre chronologique d'une journée locale.
const cases = [
  [0, 0, 'Bonsoir'],
  [4, 59, 'Bonsoir'],
  [5, 0, 'Bonjour'],
  [11, 59, 'Bonjour'],
  [12, 0, 'Bon après-midi'],
  [17, 59, 'Bon après-midi'],
  [18, 0, 'Bonsoir'],
  [23, 59, 'Bonsoir'],
];

for (const [hours, minutes, expected] of cases) {
  test(`${pad(hours)}:${pad(minutes)} -> ${expected}`, () => {
    // Heure locale : new Date(y, m, d, h, min) et non une chaîne UTC.
    assert.equal(getGreeting(new Date(2026, 11, 18, hours, minutes, 0)), expected);
  });
}

test('utilise par défaut la date courante', () => {
  assert.equal(getGreeting(), getGreeting(new Date()));
});
