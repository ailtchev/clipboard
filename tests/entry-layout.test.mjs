import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const app = readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8');
const message = readFileSync(new URL('../src/components/ChatMessage.vue', import.meta.url), 'utf8');

test('a wide entry cannot widen the list or push the entry buttons out of view', () => {
  assert.match(app, /\.entries-list \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  assert.match(message, /\.entry-card \{[^}]*min-width: 0/);
  assert.match(message, /\.entry-content \{[^}]*min-width: 0[^}]*overflow-x: auto/);
  assert.match(message, /\.entry-content\.is-clamped \{[^}]*overflow-x: auto; overflow-y: hidden/);
});
