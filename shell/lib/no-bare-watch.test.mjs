import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// A watched FileView reads in the background, and its reload() joins a read already running, so a write landing mid-read is lost; Watched.qml reads at once on every change.
const shell = new URL('..', import.meta.url).pathname;

test('no .qml under shell/ but Watched.qml watches a file itself', () => {
  const bare = readdirSync(shell, { recursive: true })
    .filter((f) => f.endsWith('.qml') && f !== 'Watched.qml')
    .filter((f) => /\bwatchChanges\s*:/.test(readFileSync(join(shell, f), 'utf8')));
  assert.deepEqual(bare, []);
});

// Without preload reload() only forgets the contents, so a Watched file is read again with its read().
test('no .qml calls reload() on a Watched file', () => {
  const found = [];
  for (const f of readdirSync(shell, { recursive: true }).filter((f) => f.endsWith('.qml'))) {
    const text = readFileSync(join(shell, f), 'utf8');
    for (const m of text.matchAll(/Watched\s*\{\s*id:\s*(\w+)/g)) if (text.includes(`${m[1]}.reload()`)) found.push(`${f}: ${m[1]}`);
  }
  assert.deepEqual(found, []);
});
