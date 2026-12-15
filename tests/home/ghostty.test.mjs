// Ghostty beside foot: one systemd service holds every window, as foot's server does; D-Bus starts it for the first window and it quits 5 minutes after the last.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const repo = new URL('../../', import.meta.url).pathname;
const read = (f) => readFileSync(join(repo, f), 'utf8');

// A service started with the session would sit 5 minutes with no window and quit, so only D-Bus starts it.
test('ghostty comes from its COPR and its service is not started with the graphical session', () => {
  assert.match(read('packages.toml'), /^name = "ghostty"\narch = "all"\ncopr = "scottames\/ghostty"$/m);
  assert.equal(existsSync(join(repo, 'home/dot_config/systemd/user/graphical-session.target.wants/symlink_app-com.mitchellh.ghostty.service')), false);
});

// Ghostty's systemd page: a class in the config file can break the unit's D-Bus activation.
test('the ghostty config sets no class and quits 5 minutes after the last window closes', () => {
  const conf = read('home/dot_config/ghostty/config.ghostty');
  assert.doesNotMatch(conf, /^class *=/m);
  assert.match(conf, /^quit-after-last-window-closed = true$/m);
  assert.match(conf, /^quit-after-last-window-closed-delay = 5m$/m);
});

// A plain escape=end_search would eat every Escape, so kak and vim would never see one.
test('Escape ends a search only when one is open', () => {
  const binds = read('home/dot_config/ghostty/config.ghostty').split('\n').filter((l) => /^keybind = .*escape=/.test(l));
  assert.deepEqual(binds, ['keybind = performable:escape=end_search']);
});
