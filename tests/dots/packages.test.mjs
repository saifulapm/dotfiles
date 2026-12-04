// packages.toml, read the way the packages script's awk reads it: one [[package]] block per entry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const toml = readFileSync(new URL('../../packages.toml', import.meta.url), 'utf8');
const entries = toml
  .split(/^\[\[package\]\]$/m)
  .slice(1)
  .map((block) => Object.fromEntries([...block.matchAll(/^(\w+) *= *"([^"]*)"$/gm)].map((m) => [m[1], m[2]])));
const byName = new Map(entries.map((e) => [e.name, e]));

const everyArch = [
  'chromium', 'tailscale', 'pipewire', 'wireplumber', 'brightnessctl', 'wf-recorder', 'grim', 'slurp', 'wlrctl',
  'ydotool', 'tesseract', 'tesseract-langpack-eng', 'tesseract-langpack-ben', 'zbar', 'python3-gobject', 'just',
  'mpv', 'mpv-mpris', 'imv', 'zathura', 'zathura-pdf-mupdf', 'pass-otp', 'ffmpeg', 'ruby', 'rubypick', 'golang',
  'gtk4', 'gtk4-devel-tools', 'wlr-protocols-devel', 'wayland-devel', 'libadwaita', 'lynx', 'php-cli', 'php-fpm', 'php-mbstring', 'php-xml', 'php-pdo', 'php-intl', 'php-process', 'php-mysqlnd', 'php-pgsql', 'php-gd', 'php-bcmath', 'php-pecl-redis6', 'composer', 'caddy', 'podman',
];
const macOnly = ['arm-none-eabi-gcc-cs', 'libva-devel', 'binutils', 'kernel-headers'];

test('every daily package is declared for every arch with a reason', () => {
  for (const name of everyArch) {
    assert.equal(byName.get(name)?.arch, 'all', `${name} arch`);
    assert.match(byName.get(name).why, /\w/, `${name} why`);
  }
});

test('the AVD firmware and VA driver build tools are declared for the Macs only', () => {
  for (const name of macOnly) {
    assert.equal(byName.get(name)?.arch, 'aarch64', `${name} arch`);
    assert.match(byName.get(name).why, /\w/, `${name} why`);
  }
});

// Asahi's fix for a macOS 27 volume that lost its bootable flag, run by hand from Linux when macOS will not boot; nothing depends on it, so a cleanup's autoremove took it from both Macs.
test('asahi-fix27 is declared for the Macs only', () => {
  assert.equal(byName.get('asahi-fix27')?.arch, 'aarch64');
  assert.match(byName.get('asahi-fix27').why, /\w/);
});

// The tools Saiful and his agents reach for (v2.2): delta and difft for diffs, gm, shellcheck, dig and docker for the agents.
test('the everyday CLI tools are declared for every arch, and eza is not', () => {
  for (const name of ['git-delta', 'difftastic', 'tree', 'yq', 'glow', 'gum', 'tokei', 'trash-cli', 'uv', 'ShellCheck', 'GraphicsMagick', 'bind-utils', 'podman-docker', 'NetworkManager-tui', 'git-lfs', 'podman-compose']) {
    assert.equal(byName.get(name)?.arch, 'all', `${name} arch`);
    assert.match(byName.get(name).why, /\w/, `${name} why`);
  }
  assert.equal(byName.has('eza'), false);
  // dots-bt-agent replaced bt-agent, bluez-tools' only use.
  assert.equal(byName.has('bluez-tools'), false);
  // Fedora 45 retired tealdeer, so kak's :tldr gets it from mise.
  assert.equal(byName.has('tealdeer'), false);
});

// The shell, Chromium and the clipboard endpoint use these, and a minimal Fedora need not have them: pipewire-utils' pw-dump and pw-link for Control's audio and the HomePod, bluez's bluetoothd behind Control's Bluetooth, qt6-qtimageformats for Files' WebP, TIFF and AVIF previews, libxml2_2.13's libxml2.so.2, which aqua's hurl links (Fedora 45's libxml2 is .so.16), helix-parsers' grammars, which kak's tree-sitter reads from $HELIX_RUNTIME (only a weak dependency of helix), libnotify's notify-send, which dots-taildrop calls, and xdg-desktop-portal-gnome, the screencast and screenshot portal niri-portals.conf names first (only a weak dependency of niri).
test('what the shell and Chromium call is declared, not left to the base image', () => {
  for (const name of ['upower', 'power-profiles-daemon', 'ddcutil', 'pipewire-pulseaudio', 'pandoc-cli', 'pipewire-utils', 'bluez', 'qt6-qtimageformats', 'libxml2_2.13', 'helix-parsers', 'libnotify', 'xdg-desktop-portal-gnome']) {
    assert.equal(byName.get(name)?.arch, 'all', `${name} arch`);
    assert.match(byName.get(name).why, /\w/, `${name} why`);
  }
});

// Fedora's ffmpeg-free also answers to "ffmpeg", so a plain dnf install of it succeeds without RPM Fusion's build.
test('ffmpeg comes from RPM Fusion free', () => {
  assert.equal(byName.get('ffmpeg')?.rpmfusion, 'free');
});

// The NUC's Intel wifi, video decode and Vulkan; Fedora's libva-intel-media-driver leaves out codecs RPM Fusion's build has, and mpv's gpu-next draws on Vulkan there.
test('the NUC\'s wifi firmware, VA driver, vainfo and Vulkan driver are declared for x86_64 only', () => {
  assert.equal(byName.get('iwlwifi-mvm-firmware')?.arch, 'x86_64');
  assert.equal(byName.get('intel-media-driver')?.arch, 'x86_64');
  assert.equal(byName.get('intel-media-driver').rpmfusion, 'nonfree');
  assert.equal(byName.get('libva-utils')?.arch, 'x86_64');
  assert.equal(byName.get('mesa-vulkan-drivers')?.arch, 'x86_64');
  for (const name of ['iwlwifi-mvm-firmware', 'intel-media-driver', 'libva-utils', 'mesa-vulkan-drivers']) assert.match(byName.get(name).why, /\w/, `${name} why`);
});

// Google's adb, aapt2 and NDK hosts are x86_64 only, so the Macs take adb from Fedora and build scrcpy against RPM Fusion's ffmpeg.
test('the mobile toolchain\'s packages: JDK 25, clang and lld everywhere, adb and scrcpy\'s build deps on the Macs', () => {
  for (const name of ['java-25-openjdk-devel', 'clang', 'lld']) assert.equal(byName.get(name)?.arch, 'all', `${name} arch`);
  for (const name of ['android-tools', 'SDL3-devel', 'libusb1-devel']) assert.equal(byName.get(name)?.arch, 'aarch64', `${name} arch`);
  assert.equal(byName.get('ffmpeg-devel').rpmfusion, 'free');
  for (const name of ['java-25-openjdk-devel', 'clang', 'lld', 'android-tools', 'SDL3-devel', 'libusb1-devel', 'ffmpeg-devel']) assert.match(byName.get(name).why, /\w/, `${name} why`);
});

// xtool is an AppImage, which mounts itself with fuse3's fusermount3, and it and pymobiledevice3 reach a cabled iPhone through usbmuxd.
test('the iPhone tools\' packages: fuse3 and usbmuxd on every arch', () => {
  for (const name of ['fuse3', 'usbmuxd']) {
    assert.equal(byName.get(name)?.arch, 'all', `${name} arch`);
    assert.match(byName.get(name).why, /\w/, `${name} why`);
  }
});

// The add-ons picked from awesome-niri (2026-10-27): clicking from the keyboard, reading raw input events, one app over ssh.
test('wl-kbptr, wev and waypipe are declared for every arch', () => {
  for (const name of ['wl-kbptr', 'wev', 'waypipe']) {
    assert.equal(byName.get(name)?.arch, 'all', `${name} arch`);
    assert.match(byName.get(name).why, /\w/, `${name} why`);
  }
});

// Every machine is a remote and a viewer: wayvnc serves, and wlvncc builds from its pin against these on both arches.
test('wayvnc and everything wlvncc builds against are declared for every arch', () => {
  const build = [
    'meson', 'ninja-build', 'pkgconf-pkg-config', 'libdrm-devel', 'ffmpeg-devel', 'mesa-libgbm-devel',
    'libxkbcommon-devel', 'pixman-devel', 'wayland-devel', 'libglvnd-devel', 'lzo-devel', 'zlib-ng-compat-devel', 'libjpeg-turbo-devel', 'openssl-devel',
  ];
  for (const name of ['wayvnc', ...build]) {
    assert.equal(byName.get(name)?.arch, 'all', `${name} arch`);
    assert.match(byName.get(name).why, /\w/, `${name} why`);
  }
  assert.equal(byName.get('ffmpeg-devel').rpmfusion, 'free');
});

// yt-dlp is a versions.toml pin of the release binary now; the rpm is removed, not declared.
test('yt-dlp is not a package', () => {
  assert.equal(byName.has('yt-dlp'), false);
});

// A YouTube title can be in any script; with no Korean face Hangul drew as tofu (finding JDNBNDZX).
test('a CJK face covering Hangul, kana and Han is declared for every arch', () => {
  assert.equal(byName.get('google-noto-sans-cjk-vf-fonts')?.arch, 'all');
});

// aria2c downloads a magnet link or a .torrent; the fish function torrent wraps it.
test('aria2 is declared for every arch', () => {
  assert.equal(byName.get('aria2')?.arch, 'all');
  assert.match(byName.get('aria2').why, /\w/);
});
