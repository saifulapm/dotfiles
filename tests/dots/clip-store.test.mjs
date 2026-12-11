// dots-clip-store as wl-paste --watch runs it, with cliphist replaced by a stub that logs its calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawn } from 'node:child_process';

const bin = new URL('../../bin/', import.meta.url).pathname;

function scratch() {
  const root = mkdtempSync(join(tmpdir(), 'dots-clip-'));
  const stubs = join(root, 'stubs');
  mkdirSync(stubs);
  const log = join(root, 'cliphist.log');
  writeFileSync(join(stubs, 'cliphist'), `#!/bin/sh\necho "$*" >>'${log}'\ncat >/dev/null\n`);
  chmodSync(join(stubs, 'cliphist'), 0o755);
  const env = { ...process.env, XDG_STATE_HOME: join(root, 'state'), PATH: stubs + delimiter + process.env.PATH };
  delete env.CLIPBOARD_STATE;
  return { env, log };
}

// Starts the store with text on stdin and the pipe left open, as an owner that stalls mid-copy leaves it.
function stalled(env, text) {
  const p = spawn(join(bin, 'dots-clip-store'), [], { env, stdio: ['pipe', 'ignore', 'ignore'] });
  p.stdin.write(text);
  return { p, done: new Promise((resolve) => p.on('close', (code) => resolve(code))) };
}

// A stalled owner kept the wl-paste watcher's run alive, so no later copy reached the history.
test('a copy whose owner never closes the pipe ends the run within 5 s and stores nothing', async () => {
  const { env, log } = scratch();
  const t0 = Date.now();
  const { p, done } = stalled(env, 'half a clip');
  const code = await Promise.race([done, new Promise((r) => setTimeout(() => r('still running'), 5000))]);
  p.kill('SIGKILL');
  p.stdin.destroy();
  assert.equal(code, 0, `after ${Date.now() - t0} ms the run was ${code}`);
  assert.equal(existsSync(log) && readFileSync(log, 'utf8').includes('store'), false);
});

test('a copy whose owner closes the pipe is stored', async () => {
  const { env, log } = scratch();
  const p = spawn(join(bin, 'dots-clip-store'), [], { env, stdio: ['pipe', 'ignore', 'ignore'] });
  p.stdin.end('a whole clip');
  assert.equal(await new Promise((resolve) => p.on('close', resolve)), 0);
  assert.match(readFileSync(log, 'utf8'), /-max-items 500 store/);
  // The history holds whatever was copied, passwords not marked sensitive among it, so only the user reads its dir.
  assert.equal(statSync(join(env.XDG_STATE_HOME, 'dots')).mode & 0o777, 0o700);
});

// A copy lives in its owner, so closing the app it came from left nothing to paste; the watcher hears that as CLIPBOARD_STATE=nil.
function emptied(held) {
  const root = mkdtempSync(join(tmpdir(), 'dots-clip-'));
  const stubs = join(root, 'stubs');
  mkdirSync(stubs);
  const log = join(root, 'calls.log');
  const stub = (name, body) => {
    writeFileSync(join(stubs, name), `#!/bin/sh\necho "${name} $*" >>'${log}'\n${body}\n`);
    chmodSync(join(stubs, name), 0o755);
  };
  stub('cliphist', `case "$*" in *list*) printf '7\\tthe newest clip\\n3\\tan older one\\n' ;; *'decode 7'*) printf 'the newest clip' ;; esac`);
  stub('wl-paste', held ? 'echo text/plain' : 'echo "No selection" >&2; exit 1');
  stub('wl-copy', `cat >'${root}/offered'`);
  mkdirSync(join(root, 'state/dots'), { recursive: true });
  writeFileSync(join(root, 'state/dots/clips.db'), '');
  const env = { ...process.env, XDG_STATE_HOME: join(root, 'state'), PATH: stubs + delimiter + process.env.PATH, CLIPBOARD_STATE: 'nil' };
  return { env, root, log };
}

async function runEmptied(env) {
  const p = spawn(join(bin, 'dots-clip-store'), [], { env, stdio: ['pipe', 'ignore', 'ignore'] });
  p.stdin.end();
  return new Promise((resolve) => p.on('close', resolve));
}

test('when the app a copy came from closes, the newest clip is offered again', async () => {
  const { env, root, log } = emptied(false);
  assert.equal(await runEmptied(env), 0);
  assert.equal(readFileSync(join(root, 'offered'), 'utf8'), 'the newest clip');
  assert.doesNotMatch(readFileSync(log, 'utf8'), /store/);
});

test('an emptied clipboard that something has filled again is left to it', async () => {
  const { env, root } = emptied(true);
  assert.equal(await runEmptied(env), 0);
  assert.equal(existsSync(join(root, 'offered')), false);
});

test('an emptied clipboard with no history offers nothing', async () => {
  const { env, root } = emptied(false);
  rmSync(join(root, 'state/dots/clips.db'));
  assert.equal(await runEmptied(env), 0);
  assert.equal(existsSync(join(root, 'offered')), false);
});

// dots-pass clears a password after 45 s and the clipboard must then be empty, not hold the copy before it.
test('an emptied clipboard whose last copy was sensitive stays empty, and the next plain copy ends that', async () => {
  const { env, root } = emptied(false);
  const sensitive = spawn(join(bin, 'dots-clip-store'), [], { env: { ...env, CLIPBOARD_STATE: 'sensitive' }, stdio: ['pipe', 'ignore', 'ignore'] });
  sensitive.stdin.end('hunter2');
  assert.equal(await new Promise((resolve) => sensitive.on('close', resolve)), 0);
  assert.equal(await runEmptied(env), 0);
  assert.equal(existsSync(join(root, 'offered')), false);
  const plain = spawn(join(bin, 'dots-clip-store'), [], { env: { ...env, CLIPBOARD_STATE: 'data' }, stdio: ['pipe', 'ignore', 'ignore'] });
  plain.stdin.end('a plain copy');
  assert.equal(await new Promise((resolve) => plain.on('close', resolve)), 0);
  assert.equal(await runEmptied(env), 0);
  assert.equal(readFileSync(join(root, 'offered'), 'utf8'), 'the newest clip');
});
