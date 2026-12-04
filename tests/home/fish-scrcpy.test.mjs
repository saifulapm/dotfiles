// The scrcpy fish function against a stub scrcpy that prints its arguments and a stub niri that answers with a focused output, or with nothing when NIRI_GONE is set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fn = new URL('../../home/dot_config/fish/functions/scrcpy.fish', import.meta.url).pathname;

function scrcpy(args, extra = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'fish-scrcpy-')));
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'scrcpy'), '#!/bin/sh\necho "$*"\n', { mode: 0o755 });
  writeFileSync(join(bin, 'niri'), '#!/bin/sh\n[ -n "$NIRI_GONE" ] && exit 1\n[ "$*" = "msg --json focused-output" ] && echo \'{"name":"DP-3","logical":{"x":0,"y":0,"width":2048,"height":1281,"scale":1.25}}\'\n', { mode: 0o755 });
  const r = spawnSync('fish', ['--no-config', '-c', `source ${fn}; scrcpy ${args}`], { encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}`, HOME: root, ...extra } });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

// scrcpy opens a phone as tall as the screen allows, and sets the width from the phone's shape when it is given only a height.
test('scrcpy opens at half the focused screen\'s height, ahead of the arguments it was given', () => {
  assert.equal(scrcpy('-s emulator-5554 --no-audio'), '--window-height=640 -s emulator-5554 --no-audio\n');
  assert.equal(scrcpy(''), '--window-height=640\n');
});

test('a call that names a window size keeps its own', () => {
  assert.equal(scrcpy('--window-height=900 -d'), '--window-height=900 -d\n');
  assert.equal(scrcpy('--window-width 400'), '--window-width 400\n');
});

test('without niri scrcpy runs as it was called', () => {
  assert.equal(scrcpy('-d', { NIRI_GONE: '1' }), '-d\n');
});
