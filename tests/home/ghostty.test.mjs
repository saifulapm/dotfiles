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

// Against foot on 2026-12-16 Ghostty took ✳ ⏺ ✖ from other fonts than foot's Adwaita Mono, drew light box lines 1px to foot's 2px, and a cursor short of the cell.
test('ghostty draws symbols, box lines and the cursor as foot does', () => {
  const conf = read('home/dot_config/ghostty/config.ghostty');
  assert.deepEqual(conf.match(/^font-family = .*$/gm), ['font-family = Maple Mono', 'font-family = Symbols Nerd Font Mono', 'font-family = Adwaita Mono']);
  assert.match(conf, /^adjust-box-thickness = 1$/m);
  assert.match(conf, /^adjust-cursor-height = 44%$/m);
});

// At 10.5pt Ghostty's glyphs were 17.5px to foot's 19.2px in the same 11px cell (foot rounds the advance down, Ghostty up); foot's gamma-correct-blending is Ghostty's linear.
test('ghostty draws foot\'s 11.5pt glyphs in foot\'s 11x36 cell, blended as foot blends', () => {
  const conf = read('home/dot_config/ghostty/config.ghostty');
  assert.match(conf, /^font-size = 11\.5$/m);
  assert.match(conf, /^adjust-cell-width = -1$/m);
  assert.match(conf, /^adjust-cell-height = 44%$/m);
  assert.match(conf, /^alpha-blending = linear$/m);
});

// Ghostty's default faint-opacity of 0.5 drew dim text, Claude Code's prompt placeholder among it, fainter than foot does.
test('ghostty dims text as far as foot does', () => {
  assert.match(read('home/dot_config/ghostty/config.ghostty'), /^faint-opacity = 0\.62$/m);
});
