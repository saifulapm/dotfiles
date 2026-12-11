// The mobile toolchain script on a scratch home, against a scratch versions.toml whose downloads are local files and whose sdkmanager, rustup, swiftly and uv log what they are asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = new URL('../../', import.meta.url).pathname;
const SCRIPT = readFileSync(join(repo, 'home/.chezmoiscripts/run_onchange_after_47-mobile.sh.tmpl'), 'utf8');
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

// sdkmanager logs each call and makes the directory of each package it is asked for, the way the real one lays out the SDK.
const SDKMANAGER = `#!/bin/bash
echo "sdkmanager $*" >> "$HOME/calls.log"
case " $* " in *" --licenses "*) cat > /dev/null; exit 0 ;; esac
root=
for a in "$@"; do
  case $a in --sdk_root=*) root=\${a#--sdk_root=} ;; -*) ;; *) mkdir -p "$root/\${a//;//}" ;; esac
done
`;

// avdmanager logs each call and writes the AVD's ini where the emulator looks for it.
const AVDMANAGER = `#!/bin/bash
echo "avdmanager $*" >> "$HOME/calls.log"
cat > /dev/null
mkdir -p "$HOME/.android/avd"
echo "path=$HOME/.android/avd/$4.avd" > "$HOME/.android/avd/$4.ini"
`;

// swiftly logs each call: init moves it into SWIFTLY_BIN_DIR, and install makes the toolchain and its proxies, whose swift fails when SWIFT_BROKEN is set.
const SWIFTLY = `#!/bin/bash
[ "$1" = --version ] && { echo 1.1.3; exit 0; }
echo "swiftly $*" | sed "s|$HOME/.cache/[^ ]*|<tmp>|g" >> "$HOME/calls.log"
case $1 in
  init) mkdir -p "$SWIFTLY_BIN_DIR"; cp "$0" "$SWIFTLY_BIN_DIR/swiftly" ;;
  install)
    mkdir -p "$SWIFTLY_HOME_DIR/toolchains/$2"
    for b in swift swiftc clang; do printf '#!/bin/sh\\n[ -n "$SWIFT_BROKEN" ] && { echo "error while loading shared libraries" >&2; exit 127; }\\necho "%s"\\n' "$b $2" > "$SWIFTLY_BIN_DIR/$b"; chmod +x "$SWIFTLY_BIN_DIR/$b"; done
    ;;
esac
`;

// uv logs each call and keeps the one tool it was asked for, listing it the way the real one does.
const UV = `#!/bin/bash
if [ "$*" = "tool list" ]; then cat "$HOME/uv-tool" 2>/dev/null; exit 0; fi
echo "uv $*" >> "$HOME/calls.log"
[ -z "$UV_FAIL" ] || exit 2
spec=\${!#}
printf '%s v%s\\n- %s\\n' "\${spec%%==*}" "\${spec##*==}" "\${spec%%==*}" > "$HOME/uv-tool"
`;

// zip <dir> <name> <files>: a zip of the given {path: [body, mode]} files.
function zip(dir, name, files) {
  const work = mkdtempSync(join(dir, 'zip-'));
  for (const [path, [body, mode]] of Object.entries(files)) {
    mkdirSync(join(work, path, '..'), { recursive: true });
    writeFileSync(join(work, path), body, { mode });
  }
  const r = spawnSync('zip', ['-qr', join(dir, name), '.'], { cwd: work, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return join(dir, name);
}

// A source dir with lib.sh and a versions.toml whose toolchain downloads are local zips, plus a home with a rustup that logs.
function world({ tools = '15859902', badSha = false, x86simBadSha = false } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'dots-mobile-')));
  const [src, home, files] = ['src', 'home', 'files'].map((d) => join(root, d));
  mkdirSync(join(src, 'home/.chezmoitemplates'), { recursive: true });
  copyFileSync(join(repo, 'home/.chezmoitemplates/lib.sh'), join(src, 'home/.chezmoitemplates/lib.sh'));
  writeFileSync(join(src, '.chezmoiroot'), 'home\n');
  mkdirSync(join(home, '.cargo/bin'), { recursive: true });
  writeFileSync(join(home, '.cargo/bin/rustup'), '#!/bin/sh\necho "rustup $*" >> "$HOME/calls.log"\n', { mode: 0o755 });
  mkdirSync(join(root, 'bin'));
  writeFileSync(join(root, 'bin/uv'), UV, { mode: 0o755 });
  mkdirSync(files);
  for (const arch of ['aarch64', 'x86_64']) writeFileSync(join(files, `xtool-${arch}.AppImage`), `#!/bin/sh\necho "xtool for ${arch}: $*"\nswift --version\n`);
  writeFileSync(join(files, 'x86sim-x86_64.AppImage'), '#!/bin/sh\necho "x86sim $*"\n');
  const swiftDir = mkdtempSync(join(files, 'swift-'));
  mkdirSync(join(swiftDir, 'swift-6.4.3-RELEASE-fedora41/usr/bin'), { recursive: true });
  writeFileSync(join(swiftDir, 'swift-6.4.3-RELEASE-fedora41/usr/bin/swift'), '#!/bin/sh\n[ -n "$XTOOL_SWIFT_BROKEN" ] && { echo "error while loading shared libraries" >&2; exit 127; }\necho "Swift version 6.4.3"\n', { mode: 0o755 });
  const swiftTar = join(files, 'swift-6.4.3-RELEASE-fedora41.tar.gz');
  const swiftTarred = spawnSync('tar', ['-czf', swiftTar, '-C', swiftDir, 'swift-6.4.3-RELEASE-fedora41'], { encoding: 'utf8' });
  assert.equal(swiftTarred.status, 0, swiftTarred.stderr);
  const toolsZip = zip(files, `commandlinetools-linux-${tools}_latest.zip`, { 'cmdline-tools/bin/sdkmanager': [SDKMANAGER, 0o755], 'cmdline-tools/bin/avdmanager': [AVDMANAGER, 0o755], 'cmdline-tools/NOTICE.txt': [tools, 0o644] });
  const gradleZip = zip(files, 'gradle-9.7.1-bin.zip', { 'gradle-9.7.1/bin/gradle': ['#!/bin/sh\necho "Gradle 9.7.1"\n', 0o755] });
  const swiftlyDir = mkdtempSync(join(files, 'swiftly-'));
  writeFileSync(join(swiftlyDir, 'swiftly'), SWIFTLY, { mode: 0o755 });
  const swiftlyTar = join(files, 'swiftly-1.1.3.tar.gz');
  const tar = spawnSync('tar', ['-czf', swiftlyTar, '-C', swiftlyDir, 'swiftly'], { encoding: 'utf8' });
  assert.equal(tar.status, 0, tar.stderr);
  mkdirSync(join(files, 'arm'));
  for (const f of ['aapt2', 'zipalign']) writeFileSync(join(files, 'arm', f), `arm64 ${f}\n`);
  writeFileSync(join(src, 'versions.toml'), `[[toolchain]]
name = "cmdline-tools"
version = "${tools}"
url = "file://${files}/commandlinetools-linux-{version}_latest.zip"
sha256 = "${badSha ? '0'.repeat(64) : sha(toolsZip)}"

[[toolchain]]
name = "platform"
version = "37.0"
package = "platforms;android-{version}"

[[toolchain]]
name = "build-tools"
version = "37.0.0"
package = "build-tools;{version}"

[[toolchain]]
name = "ndk"
version = "29.0.14206865"
package = "ndk;{version}"

[[toolchain]]
name = "arm-build-tools"
version = "37.0.0"
url = "file://${files}/arm"
sha256.aapt2 = "${sha(join(files, 'arm/aapt2'))}"
sha256.zipalign = "${sha(join(files, 'arm/zipalign'))}"

[[toolchain]]
name = "gradle"
version = "9.7.1"
url = "file://${files}/gradle-{version}-bin.zip"
sha256 = "${sha(gradleZip)}"

[[toolchain]]
name = "swiftly"
version = "1.1.3"
url.aarch64 = "file://${swiftlyTar}"
url.x86_64 = "file://${swiftlyTar}"
sha256.aarch64 = "${sha(swiftlyTar)}"
sha256.x86_64 = "${sha(swiftlyTar)}"

[[toolchain]]
name = "swift"
version = "6.3.3"
platform = "fedora39"

[[toolchain]]
name = "xtool-swift"
version = "6.4.3"
url.aarch64 = "file://${swiftTar}"
url.x86_64 = "file://${swiftTar}"
sha256.aarch64 = "${sha(swiftTar)}"
sha256.x86_64 = "${sha(swiftTar)}"

[[toolchain]]
name = "xtool"
version = "2.0.0-beta.2"
xcode = "27.1"
url.aarch64 = "file://${files}/xtool-aarch64.AppImage"
url.x86_64 = "file://${files}/xtool-x86_64.AppImage"
sha256.aarch64 = "${sha(join(files, 'xtool-aarch64.AppImage'))}"
sha256.x86_64 = "${sha(join(files, 'xtool-x86_64.AppImage'))}"

[[toolchain]]
name = "pymobiledevice3"
version = "11.69.1"

[[toolchain]]
name = "x86sim"
version = "0.12.8"
ios = "24B8117"
url.x86_64 = "file://${files}/x86sim-x86_64.AppImage"
sha256.x86_64 = "${x86simBadSha ? '0'.repeat(64) : sha(join(files, 'x86sim-x86_64.AppImage'))}"
`);
  return { root, src, home, files };
}

// run: renders the script for the given chezmoi arch and runs it on the world's home.
function run(w, arch = 'arm64', extra = {}) {
  const env = { PATH: `${w.root}/bin:${process.env.PATH}`, HOME: w.home, ...extra };
  const rendered = spawnSync('chezmoi', ['--config', join(w.root, 'none.toml'), '--source', w.src, '--override-data', JSON.stringify({ chezmoi: { arch } }), 'execute-template'], { input: SCRIPT, encoding: 'utf8', env });
  assert.equal(rendered.status, 0, rendered.stderr);
  return spawnSync('bash', ['-c', rendered.stdout], { encoding: 'utf8', env });
}

const calls = (w) => (existsSync(join(w.home, 'calls.log')) ? readFileSync(join(w.home, 'calls.log'), 'utf8').trim().split('\n') : []);

test('a fresh machine gets the command-line tools, the SDK packages, Gradle, rustup\'s Android and iPhone targets, Swift and pymobiledevice3', () => {
  const w = world();
  const r = run(w);
  assert.equal(r.status, 0, r.stderr);
  const sdk = join(w.home, 'Android/Sdk');
  assert.deepEqual(calls(w), [
    'rustup target add aarch64-linux-android x86_64-linux-android aarch64-apple-ios',
    `sdkmanager --sdk_root=${sdk} --licenses`,
    `sdkmanager --sdk_root=${sdk} platform-tools platforms;android-37.0 build-tools;37.0.0 ndk;29.0.14206865`,
    'swiftly init --platform fedora39 --skip-install --no-modify-profile --quiet-shell-followup --assume-yes',
    'swiftly install 6.3.3 --use --assume-yes --post-install-file <tmp>',
    'uv tool install --quiet pymobiledevice3==11.69.1',
  ]);
  assert.equal(readFileSync(join(sdk, 'cmdline-tools/latest/NOTICE.txt'), 'utf8'), '15859902');
  for (const dir of ['platform-tools', 'platforms/android-37.0', 'build-tools/37.0.0', 'ndk/29.0.14206865']) assert.ok(existsSync(join(sdk, dir)), dir);
  assert.equal(readlinkSync(join(w.home, '.local/bin/gradle')), join(w.home, '.local/opt/gradle-9.7.1/bin/gradle'));
  assert.equal(spawnSync(join(w.home, '.local/bin/gradle'), { encoding: 'utf8' }).stdout, 'Gradle 9.7.1\n');
});

// run_onchange reruns the script whenever any toolchain line changes, so what is in place must not be fetched or installed again.
test('a second run downloads nothing and asks sdkmanager, swiftly and uv for nothing', () => {
  for (const arch of ['arm64', 'amd64']) {
    const w = world();
    assert.equal(run(w, arch).status, 0);
    rmSync(w.files, { recursive: true });
    rmSync(join(w.home, 'calls.log'));
    const r = run(w, arch);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(calls(w), ['rustup target add aarch64-linux-android x86_64-linux-android aarch64-apple-ios'], arch);
  }
});

test('a newer command-line tools pin replaces the installed tools', () => {
  const w = world();
  assert.equal(run(w).status, 0);
  const moved = world({ tools: '16111833' });
  const r = run({ ...moved, home: w.home });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(w.home, 'Android/Sdk/cmdline-tools/latest/NOTICE.txt'), 'utf8'), '16111833');
});

test('a command-line tools zip with the wrong sha256 stops the script and installs nothing', () => {
  const w = world({ badSha: true });
  const r = run(w);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /dots: mobile: sha256 of .*commandlinetools-linux-15859902_latest\.zip is not 0{64}/);
  assert.equal(existsSync(join(w.home, 'Android/Sdk/cmdline-tools')), false);
});

// Google builds aapt2, zipalign and adb for x86_64 only, and AGP runs the aapt2 it fetches from Maven unless gradle.properties names another.
test('on the Macs the arm64 aapt2 and zipalign replace Google\'s, Gradle is pointed at that aapt2, and adb is Fedora\'s', () => {
  const w = world();
  mkdirSync(join(w.home, '.gradle'));
  writeFileSync(join(w.home, '.gradle/gradle.properties'), 'org.gradle.daemon=false\nandroid.aapt2FromMavenOverride=/old/build-tools/36.0.0/aapt2\n');
  const r = run(w, 'arm64');
  assert.equal(r.status, 0, r.stderr);
  const bt = join(w.home, 'Android/Sdk/build-tools/37.0.0');
  for (const f of ['aapt2', 'zipalign']) {
    assert.equal(readFileSync(join(bt, f), 'utf8'), `arm64 ${f}\n`);
    assert.equal(statSync(join(bt, f)).mode & 0o777, 0o755, f);
  }
  assert.equal(readFileSync(join(w.home, '.gradle/gradle.properties'), 'utf8'), `org.gradle.daemon=false\nandroid.aapt2FromMavenOverride=${bt}/aapt2\n`);
  for (const f of ['adb', 'fastboot']) assert.equal(readlinkSync(join(w.home, 'Android/Sdk/platform-tools', f)), `/usr/bin/${f}`);
});

test('x86_64 keeps Google\'s build tools and adb and leaves gradle.properties alone', () => {
  const w = world();
  const r = run(w, 'amd64');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(w.home, 'Android/Sdk/build-tools/37.0.0/aapt2')), false);
  assert.equal(existsSync(join(w.home, '.gradle/gradle.properties')), false);
  assert.equal(existsSync(join(w.home, 'Android/Sdk/platform-tools/adb')), false);
});

// swiftly's bin dir also proxies clang and lld, which would shadow the distribution clang the engine's Android linker runs on the Macs.
test('Swift comes through swiftly, and only swift and swiftc are linked into ~/.local/bin', () => {
  const w = world();
  const r = run(w);
  assert.equal(r.status, 0, r.stderr);
  const bin = join(w.home, '.local/share/swiftly/bin');
  for (const b of ['swift', 'swiftc']) assert.equal(readlinkSync(join(w.home, '.local/bin', b)), join(bin, b));
  assert.equal(spawnSync(join(w.home, '.local/bin/swift'), { encoding: 'utf8' }).stdout, 'swift 6.3.3\n');
  assert.equal(existsSync(join(w.home, '.local/bin/clang')), false);
});

// swiftly checks a toolchain's system packages with yum, which on dnf5 answers yes for any package the repos have, so the script runs swift itself.
test('a Swift that does not run stops the script', () => {
  const w = world();
  const r = run(w, 'arm64', { SWIFT_BROKEN: '1' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /dots: mobile: Swift 6\.3\.3 does not run: error while loading shared libraries/);
});

// xtool builds with the swift first on PATH and needs Swift 6.4, whose own build system cannot read Fedora 45's linker version, so that Swift is xtool's alone and the swift on PATH stays swiftly's. An AppImage needs FUSE, which a container has none of, so the script never runs xtool.
test('xtool is this arch\'s AppImage behind a script that puts its own Swift first on PATH', () => {
  for (const [arch, name] of [['arm64', 'aarch64'], ['amd64', 'x86_64']]) {
    const w = world();
    const r = run(w, arch);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(statSync(join(w.home, '.local/opt/xtool-2.0.0-beta.2/xtool')).mode & 0o777, 0o755);
    const xtool = spawnSync(join(w.home, '.local/bin/xtool'), ['dev', 'build'], { encoding: 'utf8', env: { PATH: `${w.home}/.local/bin:${process.env.PATH}`, HOME: w.home } });
    assert.equal(xtool.stdout, `xtool for ${name}: dev build\nSwift version 6.4.3\n`);
    assert.equal(spawnSync(join(w.home, '.local/bin/swift'), { encoding: 'utf8' }).stdout, 'swift 6.3.3\n');
    assert.equal(readFileSync(join(w.home, '.local/opt/xtool-swift/.dots-version'), 'utf8'), '6.4.3\n');
    assert.match(r.stdout, /^dots: mobile: Swift 6\.4\.3 for xtool$/m);
    assert.match(r.stdout, /^dots: mobile: xtool 2\.0\.0-beta\.2$/m);
  }
});

test('an xtool Swift at another version is replaced, with nothing of the old one left', () => {
  const w = world();
  const swift = join(w.home, '.local/opt/xtool-swift');
  mkdirSync(join(swift, 'usr/lib'), { recursive: true });
  writeFileSync(join(swift, 'usr/lib/old.so'), 'old');
  writeFileSync(join(swift, '.dots-version'), '6.4.0\n');
  const r = run(w);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(swift, '.dots-version'), 'utf8'), '6.4.3\n');
  assert.equal(existsSync(join(swift, 'usr/lib/old.so')), false);
  assert.equal(spawnSync(join(swift, 'usr/bin/swift'), { encoding: 'utf8' }).stdout, 'Swift version 6.4.3\n');
});

test('an xtool Swift that does not run stops the script', () => {
  const w = world();
  const r = run(w, 'arm64', { XTOOL_SWIFT_BROKEN: '1' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /dots: mobile: xtool's Swift 6\.4\.3 does not run: error while loading shared libraries/);
});

test('a pymobiledevice3 at another version is replaced by the pinned one', () => {
  const w = world();
  writeFileSync(join(w.home, 'uv-tool'), 'pymobiledevice3 v11.0.0\n- pymobiledevice3\n');
  const r = run(w);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(calls(w).filter((c) => c.startsWith('uv')), ['uv tool install --quiet pymobiledevice3==11.69.1']);
  assert.match(r.stdout, /^dots: mobile: pymobiledevice3 11\.69\.1$/m);
});

test('a pymobiledevice3 that uv cannot install stops the script', () => {
  const w = world();
  const r = run(w, 'arm64', { UV_FAIL: '1' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /dots: mobile: uv could not install pymobiledevice3 11\.69\.1/);
});

// The iPhone SDK comes out of an Xcode .xip that Apple hands only to a signed-in browser, and the sign-in makes a certificate on the Apple team, so the script names both steps and takes neither.
test('a machine without the iPhone SDK or xtool\'s sign-in is told the next step for each, and one with both is told nothing', () => {
  const w = world();
  const r = run(w);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^dots: mobile: no iPhone SDK yet\. Next: download Xcode 27\.1's \.xip from developer\.apple\.com\/download\/all, then xtool sdk install <the \.xip>$/m);
  assert.match(r.stdout, /^dots: mobile: xtool is not signed in\. Next: xtool auth login$/m);
  mkdirSync(join(w.home, '.config/xtool/darwin.xtoolsdk'), { recursive: true });
  mkdirSync(join(w.home, '.config/xtool/data'));
  writeFileSync(join(w.home, '.config/xtool/data/XTLAuthToken'), '{}');
  const again = run(w);
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /iPhone SDK|signed in/);
});

// Google ships the emulator for x86_64 Linux only, so the NUC alone gets it, with the image and AVD it already runs.
test('x86_64 gets the emulator, its system image and the lareys AVD, once', () => {
  const w = world();
  const r = run(w, 'amd64');
  assert.equal(r.status, 0, r.stderr);
  const sdk = join(w.home, 'Android/Sdk');
  const mine = calls(w).filter((c) => /^(sdkmanager --sdk_root=\S+ platform|avdmanager)/.test(c));
  assert.deepEqual(mine, [
    `sdkmanager --sdk_root=${sdk} platform-tools platforms;android-37.0 build-tools;37.0.0 ndk;29.0.14206865 emulator system-images;android-35;google_apis;x86_64`,
    'avdmanager create avd -n lareys -k system-images;android-35;google_apis;x86_64 -d pixel_8',
  ]);
  assert.ok(existsSync(join(sdk, 'system-images/android-35/google_apis/x86_64')));
  assert.ok(existsSync(join(w.home, '.android/avd/lareys.ini')));
  rmSync(join(w.home, 'calls.log'));
  assert.equal(run(w, 'amd64').status, 0);
  assert.deepEqual(calls(w).filter((c) => /^(sdkmanager|avdmanager)/.test(c)), []);
});

test('the Macs get no emulator, system image or AVD', () => {
  const w = world();
  assert.equal(run(w, 'arm64').status, 0);
  assert.equal(calls(w).some((c) => /emulator|system-images|avdmanager/.test(c)), false);
  assert.equal(existsSync(join(w.home, '.android/avd')), false);
});

// x86sim runs Apple's iPhone simulators by translating arm64 to x86_64, so only the NUC gets it. An AppImage needs FUSE, which a container has none of, so the script never runs it.
test('x86_64 gets x86sim\'s AppImage, linked as ~/.local/bin/x86sim', () => {
  const w = world();
  const r = run(w, 'amd64');
  assert.equal(r.status, 0, r.stderr);
  const appimage = join(w.home, '.local/opt/x86sim-0.12.8/x86sim');
  assert.equal(statSync(appimage).mode & 0o777, 0o755);
  assert.equal(readlinkSync(join(w.home, '.local/bin/x86sim')), appimage);
  assert.equal(spawnSync(join(w.home, '.local/bin/x86sim'), ['check'], { encoding: 'utf8' }).stdout, 'x86sim check\n');
  assert.match(r.stdout, /^dots: mobile: x86sim 0\.12\.8$/m);
});

test('an x86sim AppImage with the wrong sha256 stops the script and installs nothing', () => {
  const w = world({ x86simBadSha: true });
  const r = run(w, 'amd64');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /dots: mobile: sha256 of .*x86sim-x86_64\.AppImage is not 0{64}/);
  assert.equal(existsSync(join(w.home, '.local/opt/x86sim-0.12.8')), false);
});

test('the Macs get no x86sim and are told no x86sim step', () => {
  const w = world();
  const r = run(w, 'arm64');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(w.home, '.local/opt/x86sim-0.12.8')), false);
  assert.equal(existsSync(join(w.home, '.local/bin/x86sim')), false);
  assert.doesNotMatch(r.stdout, /x86sim/);
});

// Apple's simulator parts come out of the same Xcode .xip as xtool's SDK, and the iOS runtime is an 8 GB download from Apple, so the script names both steps and takes neither.
test('an x86_64 machine without Apple\'s simulator parts or the iOS runtime is told the next step for each, and one with both is told nothing', () => {
  const w = world();
  const r = run(w, 'amd64');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^dots: mobile: x86sim has no Apple simulator parts yet\. Next: x86sim ctl xip applesim <Xcode 27\.1's \.xip>$/m);
  assert.match(r.stdout, /^dots: mobile: x86sim has no iOS runtime yet\. Next: x86sim runtime fetch 24B8117, then x86sim aot update$/m);
  const data = join(w.home, '.local/share/x86sim');
  mkdirSync(join(data, 'applesim'), { recursive: true });
  mkdirSync(join(data, 'runtimes/ios-27.2-24B8117-arm64'), { recursive: true });
  const again = run(w, 'amd64');
  assert.equal(again.status, 0, again.stderr);
  assert.doesNotMatch(again.stdout, /simulator parts|iOS runtime/);
});
