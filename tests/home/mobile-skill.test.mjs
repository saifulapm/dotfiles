// The chezmoi source applied to a scratch home installs the mobile skill, which Claude may load on its own when a task runs an iPhone or Android app, and which carries what the x86sim trial on the NUC learned.
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = new URL('../../', import.meta.url).pathname.replace(/\/$/, '');
let root, home, skill;

before(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'mobile-skill-')));
  home = join(root, 'home');
  mkdirSync(home);
  writeFileSync(join(root, 'chezmoi.toml'), `sourceDir = "${repo}"\nmode = "symlink"\n[data]\n    machine = "test"\n`);
  const env = {
    PATH: process.env.PATH,
    HOME: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_DATA_HOME: join(home, '.local/share'),
    XDG_DATA_DIRS: '/usr/share',
    XDG_STATE_HOME: join(home, '.local/state'),
  };
  const applied = spawnSync('chezmoi', ['--config', join(root, 'chezmoi.toml'), '--source', repo, '--destination', home, 'apply', '--exclude', 'scripts,encrypted'], { env, encoding: 'utf8' });
  assert.equal(applied.status, 0, applied.stderr);
  skill = join(home, '.claude/skills/mobile/SKILL.md');
});

after(() => rmSync(root, { recursive: true, force: true }));

test('the skill is installed, named mobile, and Claude may load it on its own for iOS and Android', () => {
  assert.ok(existsSync(skill), skill);
  const front = readFileSync(skill, 'utf8').match(/^---\n([\s\S]*?)\n---\n/)[1];
  assert.match(front, /^name: mobile$/m);
  assert.doesNotMatch(front, /disable-model-invocation/);
  const description = front.match(/^description: (.+)$/m)[1];
  for (const word of ['iPhone', 'Android', 'simulator', 'emulator', 'screenshot']) assert.ok(description.includes(word), word);
});

// The Macs run arm64 Linux, where neither x86sim nor Google's emulator runs, and their login shell is fish, which refuses bash lines.
test('a machine without the simulator or the emulator reaches the NUC\'s over ssh, through bash', () => {
  const text = readFileSync(skill, 'utf8');
  for (const s of ['command -v x86sim', "ssh nuc bash -s <<'EOF'", 'rsync -a']) assert.ok(text.includes(s), s);
});

test('the skill names the commands the trial ran on each platform', () => {
  const text = readFileSync(skill, 'utf8');
  for (const s of ['x86sim aot --device', 'wait-for', 'x86sim --phone', 'snapshot', 'ax-audit', 'x86sim install', 'xtool dev build', 'dots-emulator', 'uiautomator dump /dev/tty', 'input tap', 'screencap -p', 'pymobiledevice3 developer dvt']) {
    assert.ok(text.includes(s), s);
  }
});

// The hub's Update renames a newer release over the AppImage versions.toml pins, and x86sim's dev setup re-registers its own iPhone SDK where xtool keeps the one the mobile script expects.
test('the skill keeps the pinned x86sim and xtool\'s SDK as they are', () => {
  const text = readFileSync(skill, 'utf8');
  assert.ok(text.includes('x86sim ctl xip applesim'));
  assert.ok(text.includes('Leave the hub\'s Update button to Saiful'));
  assert.ok(text.includes('x86sim dev setup'));
});

// The simulator translates arm64 to x86_64 and the emulator runs an x86_64 image, so neither's timings say how a phone performs.
test('the skill takes performance numbers from a cabled phone only', () => {
  const text = readFileSync(skill, 'utf8');
  assert.ok(text.includes('Performance numbers come from a cabled phone'));
});
