// The image-preview mod (home/dot_claude/skills/image-preview): its sizing and routing, and the tmux pane script with a stub tmux.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fitBox, route } from '../../home/dot_claude/skills/image-preview/hooks/sizing.ts';

const root = new URL('../../home/dot_claude/skills/image-preview/', import.meta.url).pathname;
const foot = { width: 11, height: 36 };

// Ghostty stretches a picture over its box, so a square image must get a box of square pixels, not two rows per column.
test('a square image gets a box as tall in pixels as it is wide, in foot-shaped cells', () => {
  const box = fitBox(1000, 1000, foot, 60, 20);
  assert.deepEqual(box, { columns: 60, rows: 18, width: 660, height: 648 });
});

test('a tall image is held to the row limit and narrowed to keep its shape', () => {
  assert.deepEqual(fitBox(500, 2000, foot, 60, 20), { columns: 16, rows: 20, width: 176, height: 720 });
});

test('a small image keeps its own size instead of being blown up to the column limit', () => {
  assert.deepEqual(fitBox(100, 50, foot, 60, 20), { columns: 10, rows: 2, width: 110, height: 72 });
});

test('foot inside tmux gets the sixel pane; Ghostty, kitty, no tmux, or no sixel get the inline row', () => {
  const features = '256,RGB,sixel,sync';
  assert.equal(route({ tmux: true, termname: 'foot', features }), 'pane');
  assert.equal(route({ tmux: true, termname: 'xterm-ghostty', features }), 'inline');
  assert.equal(route({ tmux: true, termname: 'xterm-kitty', features }), 'inline');
  assert.equal(route({ tmux: false, termname: 'foot', features }), 'inline');
  assert.equal(route({ tmux: true, termname: 'foot', features: '256,RGB,sync' }), 'inline');
});

// A stub tmux that keeps the pane option in a file and logs each call, so the script's choices show.
function stubTmux() {
  const dir = mkdtempSync(join(tmpdir(), 'image-preview-'));
  const bin = join(dir, 'bin');
  spawnSync('mkdir', [bin]);
  writeFileSync(join(bin, 'tmux'), `#!/bin/bash
echo "$*" >>"${dir}/calls"
case "$1" in
  show) cat "${dir}/opt" 2>/dev/null || true ;;
  set) echo "$5" >"${dir}/opt" ;;
  split-window) echo %9 ;;
  display) [[ $4 == %dead ]] && exit 1; echo @1 ;;
esac
`);
  chmodSync(join(bin, 'tmux'), 0o755);
  const run = () => spawnSync(join(root, 'scripts/image-preview-pane'), ['%1', '/pics/a b.png', 'image 1 · a b.png'], {
    env: { ...process.env, PATH: bin + delimiter + process.env.PATH }, encoding: 'utf8',
  });
  const calls = () => readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n');
  return { dir, run, calls, setOpt: (v) => writeFileSync(join(dir, 'opt'), v + '\n'), done: () => rmSync(dir, { recursive: true }) };
}

test('the first image opens one pane beside Claude without taking the focus, and names it on Claude\'s pane', () => {
  const t = stubTmux();
  try {
    assert.equal(t.run().status, 0);
    const calls = t.calls();
    assert.ok(calls.some((c) => /^split-window -h -d -l 40% -t %1 -P -F #\{pane_id\} \S+\/image-preview-view \/pics\/a b\.png image 1/.test(c)), calls.join('\n'));
    assert.ok(calls.includes('set -p -t %1 @image-preview-pane %9'), calls.join('\n'));
  } finally { t.done(); }
});

test('a later image redraws the same pane instead of opening another', () => {
  const t = stubTmux();
  try {
    t.setOpt('%9');
    assert.equal(t.run().status, 0);
    const calls = t.calls();
    assert.ok(calls.some((c) => c.startsWith('respawn-pane -k -t %9 ')), calls.join('\n'));
    assert.ok(!calls.some((c) => c.startsWith('split-window')), calls.join('\n'));
  } finally { t.done(); }
});

test('a pane the person closed is replaced by a new one', () => {
  const t = stubTmux();
  try {
    t.setOpt('%dead');
    assert.equal(t.run().status, 0);
    assert.ok(t.calls().some((c) => c.startsWith('split-window')));
  } finally { t.done(); }
});

test('the mod ships as a plugin of modules and ImageMagick is a package', () => {
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'hooks/hooks.json'), 'utf8')), { modules: ['./register.tsx'] });
  assert.equal(JSON.parse(readFileSync(join(root, 'dot_claude-plugin/plugin.json'), 'utf8')).name, 'image-preview');
  assert.match(readFileSync(new URL('../../packages.toml', import.meta.url), 'utf8'), /^name = "ImageMagick"$/m);
});
