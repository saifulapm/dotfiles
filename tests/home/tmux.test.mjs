// A throwaway tmux server on the repo's tmux.conf, started from bash as an agent's or a script's would be.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const conf = new URL('../../home/dot_config/tmux/tmux.conf', import.meta.url).pathname;

test('a new tmux pane runs fish, whatever shell started the server', (t) => {
  const sock = `dots-tmux-${process.pid}`;
  const env = { ...process.env, SHELL: '/bin/bash' };
  delete env.TMUX;
  const tmux = (...a) => execFileSync('tmux', ['-L', sock, ...a], { env, encoding: 'utf8' }).trim();
  t.after(() => { try { tmux('kill-server'); } catch {} });
  tmux('-f', conf, 'new-session', '-d', '-x', '80', '-y', '24');
  tmux('split-window', '-d');
  let commands = '';
  for (let i = 0; i < 50 && commands !== 'fish\nfish'; i++) {
    execFileSync('sleep', ['0.1']);
    commands = tmux('list-panes', '-F', '#{pane_current_command}');
  }
  assert.equal(commands, 'fish\nfish');
});

// centre would centre the windows between the session and the folder, so a long session name pushes them right.
test('the tmux bar sits at the top, as the page\'s running head, its windows centred on the whole bar', (t) => {
  const sock = `dots-tmux-top-${process.pid}`;
  const env = { ...process.env };
  delete env.TMUX;
  const tmux = (...a) => execFileSync('tmux', ['-L', sock, ...a], { env, encoding: 'utf8' }).trim();
  t.after(() => { try { tmux('kill-server'); } catch {} });
  tmux('-f', conf, 'new-session', '-d', '-x', '80', '-y', '24');
  assert.equal(tmux('show', '-gv', 'status-position'), 'top');
  assert.equal(tmux('show', '-gv', 'status-justify'), 'absolute-centre');
});

// amx gives each agent pane the colours of whatever terminal its view last ran on, an iPhone over ssh among them, so every attach puts the scheme's back.
test('attaching a client runs dots tmux-style in the background', (t) => {
  const sock = `dots-tmux-hook-${process.pid}`;
  const env = { ...process.env };
  delete env.TMUX;
  const tmux = (...a) => execFileSync('tmux', ['-L', sock, ...a], { env, encoding: 'utf8' }).trim();
  t.after(() => { try { tmux('kill-server'); } catch {} });
  tmux('-f', conf, 'new-session', '-d', '-x', '80', '-y', '24');
  assert.match(tmux('show-hooks', '-g', 'client-attached'), /run-shell -b "dots tmux-style"/);
});

// Claude Code draws a mod's images (kitty graphics) inside tmux only when tmux passes them through.
test('tmux passes terminal images through to the outer terminal', (t) => {
  const sock = `dots-tmux-pass-${process.pid}`;
  const env = { ...process.env };
  delete env.TMUX;
  const tmux = (...a) => execFileSync('tmux', ['-L', sock, ...a], { env, encoding: 'utf8' }).trim();
  t.after(() => { try { tmux('kill-server'); } catch {} });
  tmux('-f', conf, 'new-session', '-d', '-x', '80', '-y', '24');
  assert.equal(tmux('show', '-gv', 'allow-passthrough'), 'on');
});

// tmux drops a sixel image whose data passes input-buffer-size; at the 1 MiB default a photo the width of a 90-column pane in foot is lost.
test('tmux takes sixel images of several megabytes', (t) => {
  const sock = `dots-tmux-sixel-${process.pid}`;
  const env = { ...process.env };
  delete env.TMUX;
  const tmux = (...a) => execFileSync('tmux', ['-L', sock, ...a], { env, encoding: 'utf8' }).trim();
  t.after(() => { try { tmux('kill-server'); } catch {} });
  tmux('-f', conf, 'new-session', '-d', '-x', '80', '-y', '24');
  assert.equal(tmux('show', '-sv', 'input-buffer-size'), String(16 * 1024 * 1024));
});
