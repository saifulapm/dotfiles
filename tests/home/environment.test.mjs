// environment.d gives the systemd user manager Electron's Wayland hint, Chromium's flags and OAuth client, the ssh-agent socket, the Android SDK, mise's shims and Claude Code's presence marker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = new URL('../../', import.meta.url).pathname;
const dir = join(repo, 'home/dot_config/environment.d');
const read = (f) => readFileSync(join(dir, f), 'utf8');
const generator = '/usr/lib/systemd/user-environment-generators/30-systemd-environment-d-generator';

test('chromium gets v1\'s flags, the rendered theme and the tab-closing extension on one CHROMIUM_USER_FLAGS line, without the v1 extension', () => {
  const lines = read('60-chromium.conf').split('\n').filter((l) => l.startsWith('CHROMIUM_USER_FLAGS='));
  assert.equal(lines.length, 1);
  assert.equal(
    lines[0],
    'CHROMIUM_USER_FLAGS=--ozone-platform-hint=auto --force-color-profile=srgb --no-default-browser-check --enable-features=TouchpadOverscrollHistoryNavigation,WaylandPerSurfaceScale,WaylandUiScale,OverlayScrollbar --disable-features=AimEnabled,AiMode,AiModeOmniboxEntryPoint,AiModePageActionIconView,AiModeEntryPointAlwaysNavigates,AiModeStartPack,AimEligibilityService,AimUrlNavigation,AimUrlInterceptPassthrough,Compose,LensOverlay,OptimizationGuideOnDeviceModel,OptimizationGuideModelDownloading,WallpaperSearch --load-extension=${HOME}/.local/state/dots/theme-out/chromium-theme,${HOME}/.local/share/dots/chromium-tabs',
  );
  assert.doesNotMatch(read('60-chromium.conf'), /\.dotfiles/);
});

// Fedora's build leaves the remoting OAuth clients unset, so --oauth2-client-id alone (Omarchy's way) still reads as no client and keeps sign-in off; the defaults fill every client.
test('chromium gets Google Chrome\'s OAuth client as its default, so Google sign-in and sync work', () => {
  assert.match(read('60-chromium.conf'), /^GOOGLE_DEFAULT_CLIENT_ID=77185425430\.apps\.googleusercontent\.com$/m);
  assert.match(read('60-chromium.conf'), /^GOOGLE_DEFAULT_CLIENT_SECRET=OTJgUOQcT7lO7GsGZq2G4IlT$/m);
});

test('Electron apps draw on Wayland', () => {
  assert.match(read('40-wayland.conf'), /^ELECTRON_OZONE_PLATFORM_HINT=wayland$/m);
});

test('SSH_AUTH_SOCK points at the user ssh-agent socket', () => {
  assert.match(read('65-ssh-agent.conf'), /^SSH_AUTH_SOCK=\$\{XDG_RUNTIME_DIR\}\/ssh-agent\.socket$/m);
});

test('ssh-agent.socket is enabled at login from the packaged unit', () => {
  assert.equal(readFileSync(join(repo, 'home/dot_config/systemd/user/sockets.target.wants/symlink_ssh-agent.socket'), 'utf8').trim(), '/usr/lib/systemd/user/ssh-agent.socket');
});

// An agent a caller starts lives in the caller's unit and dies with it, mail-sync's every 15 minutes, and its cached passphrase with it.
test('gpg-agent.socket is enabled at login from the packaged unit', () => {
  assert.equal(readFileSync(join(repo, 'home/dot_config/systemd/user/sockets.target.wants/symlink_gpg-agent.socket'), 'utf8').trim(), '/usr/lib/systemd/user/gpg-agent.socket');
});

// mpv's ytdl hook in Dekho's trailer unit runs PATH's yt-dlp, the pin in ~/.local/bin, which needs a deno only mise has; the shims come last, so they shadow nothing.
test('the user manager finds mise\'s deno through its shims, after every other dir', () => {
  assert.match(read('75-mise.conf'), /^PATH=\$\{PATH\}:\$\{HOME\}\/\.local\/share\/mise\/shims$/m);
});

test('the environment.d generator expands every file', { skip: !existsSync(generator) }, () => {
  const home = mkdtempSync(join(tmpdir(), 'envd-'));
  mkdirSync(join(home, 'environment.d'));
  for (const f of ['40-wayland.conf', '60-chromium.conf', '65-ssh-agent.conf', '70-android.conf', '75-mise.conf', '80-claude-presence.conf']) copyFileSync(join(dir, f), join(home, 'environment.d', f));
  const out = execFileSync(generator, { env: { XDG_CONFIG_HOME: home, XDG_RUNTIME_DIR: '/run/user/1000', HOME: home, PATH: '/usr/bin' }, encoding: 'utf8' });
  assert.match(out, /^ELECTRON_OZONE_PLATFORM_HINT=wayland$/m);
  assert.match(out, /^SSH_AUTH_SOCK=\/run\/user\/1000\/ssh-agent\.socket$/m);
  assert.match(out, /^CLAUDE_CLIENT_PRESENCE_FILE=\/run\/user\/1000\/dots-present$/m);
  assert.match(out, new RegExp(`^ANDROID_HOME=${home}/Android/Sdk$`, 'm'));
  assert.match(out, new RegExp(`^PATH=${home}/\\.cargo/bin:/usr/bin:${home}/\\.local/bin:${home}/Android/Sdk/platform-tools:${home}/Android/Sdk/cmdline-tools/latest/bin:${home}/Android/Sdk/emulator:${home}/\\.local/share/mise/shims$`, 'm'));
  assert.match(out, /^CHROMIUM_USER_FLAGS=.*--force-color-profile=srgb.*AimEnabled/m);
  assert.match(out, /^GOOGLE_DEFAULT_CLIENT_ID=77185425430\.apps\.googleusercontent\.com$/m);
  assert.match(out, new RegExp(`^CHROMIUM_USER_FLAGS=.* --load-extension=${home}/\\.local/state/dots/theme-out/chromium-theme,${home}/\\.local/share/dots/chromium-tabs"?$`, 'm'));
});

// Claude Code sends a Remote Control session's push to the phone only while this file is missing; the shell keeps it while someone is at the screen, and a shell whose unit stopped can no longer say so.
test('the user manager, fish and the shell\'s unit name one presence marker in the runtime dir', (t) => {
  assert.match(read('80-claude-presence.conf'), /^CLAUDE_CLIENT_PRESENCE_FILE=\$\{XDG_RUNTIME_DIR\}\/dots-present$/m);
  const home = mkdtempSync(join(tmpdir(), 'presence-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const fish = execFileSync('fish', ['--no-config', '-c', `source ${join(repo, 'home/dot_config/fish/config.fish')}; echo $CLAUDE_CLIENT_PRESENCE_FILE`], {
    env: { HOME: home, XDG_RUNTIME_DIR: '/run/user/1000', XDG_STATE_HOME: join(home, 'state'), PATH: process.env.PATH },
    encoding: 'utf8',
  });
  assert.equal(fish.trim(), '/run/user/1000/dots-present');
  const unit = readFileSync(join(repo, 'home/dot_config/systemd/user/dots-shell.service'), 'utf8');
  assert.match(unit, /^ExecStopPost=\/usr\/bin\/rm -f %t\/dots-present$/m);
});

// Quickshell's crash handler re-runs a crashed shell in place and opens a report window, so systemd never sees the crash and the window can take focus over the lock; Restart=always brings the shell back instead.
test('the shell runs without Quickshell\'s crash handler', () => {
  const unit = readFileSync(join(repo, 'home/dot_config/systemd/user/dots-shell.service'), 'utf8');
  assert.match(unit, /^Environment=QS_DISABLE_CRASH_HANDLER=1$/m);
});
