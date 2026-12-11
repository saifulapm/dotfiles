// dots claude-account, the claude wrapper every launcher runs and the fish cx, with claude and its login played by a stub in a scratch home.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, existsSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const dots = new URL('../../bin/dots', import.meta.url).pathname;
const cxFn = new URL('../../home/dot_config/fish/functions/cx.fish', import.meta.url).pathname;
const wrapperSrc = new URL('../../home/dot_local/libexec/dots/executable_claude', import.meta.url).pathname;
const links = ['skills', 'agents', 'settings.json', 'CLAUDE.md', 'history.jsonl', 'projects', 'themes', 'file-history', 'plans'];

const stub = `#!/usr/bin/env bash
if [ "$1 $2" = "auth login" ]; then
  [ -z "\${STUB_LOGIN_FAIL:-}" ] || exit 1
  echo "$CLAUDE_CONFIG_DIR|$*" >>"$REC/login.log"
  echo '{"claudeAiOauth":{"accessToken":"sk-ant-oat01-secret","refreshToken":"sk-ant-ort01-secret"}}' >"$CLAUDE_CONFIG_DIR/.credentials.json"
elif [ "$1 $2" = "auth status" ]; then
  if [ -z "\${CLAUDE_CONFIG_DIR:-}" ]; then echo '{"loggedIn":true,"email":"main@example.com","subscriptionType":"max"}'
  else echo "{\\"loggedIn\\":true,\\"email\\":\\"$(basename "$CLAUDE_CONFIG_DIR")@example.com\\",\\"subscriptionType\\":\\"pro\\"}"; fi
else
  echo "dir=\${CLAUDE_CONFIG_DIR:-unset} argv=$*"
fi
`;

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'dots-claude-account-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, 'home');
  const bindir = join(root, 'bin');
  for (const d of ['rec', 'state', 'config', 'cache', 'data', 'run']) mkdirSync(join(root, d));
  for (const d of [bindir, join(home, '.claude'), join(home, '.local/bin'), join(home, '.local/libexec/dots')]) mkdirSync(d, { recursive: true });
  // The installer's claude in ~/.local/bin is the one the wrapper runs; the one on PATH is the one dots claude-account logs in with.
  for (const p of [join(bindir, 'claude'), join(home, '.local/bin/claude')]) {
    writeFileSync(p, stub);
    chmodSync(p, 0o755);
  }
  symlinkSync(wrapperSrc, join(home, '.local/libexec/dots/claude'));
  for (const n of ['skills', 'agents', 'projects', 'themes', 'file-history', 'plans']) mkdirSync(join(home, '.claude', n));
  for (const n of ['settings.json', 'CLAUDE.md', 'history.jsonl']) writeFileSync(join(home, '.claude', n), '');
  const env = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: join(root, 'config'),
    XDG_STATE_HOME: join(root, 'state'),
    XDG_CACHE_HOME: join(root, 'cache'),
    XDG_DATA_HOME: join(root, 'data'),
    XDG_RUNTIME_DIR: join(root, 'run'),
    PATH: [bindir, process.env.PATH].join(delimiter),
    REC: join(root, 'rec'),
  };
  delete env.CLAUDE_CONFIG_DIR;
  delete env.STUB_LOGIN_FAIL;
  const reg = join(root, 'state/dots/claude-accounts.json');
  const run = (args, extra = {}) => spawnSync(dots, ['claude-account', ...args], { env: { ...env, ...extra }, encoding: 'utf8' });
  const wrapper = join(home, '.local/libexec/dots/claude');
  const claude = (args, extra = {}) => spawnSync(wrapper, args, { env: { ...env, ...extra }, encoding: 'utf8' });
  return { root, home, env, reg, run, wrapper, claude };
}

test('add links the shared entries, records both accounts and holds no token', (t) => {
  const s = scratch(t);
  const r = s.run(['add', 'work']);
  assert.equal(r.status, 0, r.stderr);
  for (const n of links) assert.equal(readlinkSync(join(s.root, 'state/dots/claude-accounts/work', n)), join(s.home, '.claude', n));
  const text = readFileSync(s.reg, 'utf8');
  assert.deepEqual(JSON.parse(text), {
    active: 'main',
    accounts: [
      { id: 'main', label: 'main', home: join(s.home, '.claude'), email: 'main@example.com', plan: 'max' },
      { id: 'work', label: 'work', home: join(s.root, 'state/dots/claude-accounts/work'), email: 'work@example.com', plan: 'pro' },
    ],
  });
  assert.ok(!text.includes('sk-ant'));
  assert.equal(readFileSync(join(s.root, 'rec/login.log'), 'utf8'), `${join(s.root, 'state/dots/claude-accounts/work')}|auth login\n`);
});

test('use switches the active account and an unknown id changes nothing', (t) => {
  const s = scratch(t);
  assert.equal(s.run(['add', 'work']).status, 0);
  assert.equal(s.run(['use', 'work']).status, 0);
  assert.equal(JSON.parse(readFileSync(s.reg, 'utf8')).active, 'work');
  const before = readFileSync(s.reg);
  const r = s.run(['use', 'nope']);
  assert.notEqual(r.status, 0);
  assert.deepEqual(readFileSync(s.reg), before);
});

test('use links what a home made before an entry was shared lacks, and leaves an entry the home made itself', (t) => {
  const s = scratch(t);
  assert.equal(s.run(['add', 'work']).status, 0);
  const work = join(s.root, 'state/dots/claude-accounts/work');
  rmSync(join(work, 'themes'));
  rmSync(join(work, 'agents'));
  mkdirSync(join(work, 'agents'));
  assert.equal(s.run(['use', 'work']).status, 0);
  assert.equal(readlinkSync(join(work, 'themes')), join(s.home, '.claude', 'themes'));
  assert.ok(!lstatSync(join(work, 'agents')).isSymbolicLink());
  assert.ok(!existsSync(join(work, 'agents', 'agents')));
  assert.equal(s.run(['use', 'main']).status, 0);
  assert.ok(!existsSync(join(s.home, '.claude', 'themes', 'themes')));
});

test('a failed login leaves no registry and no home', (t) => {
  const s = scratch(t);
  const r = s.run(['add', 'work'], { STUB_LOGIN_FAIL: '1' });
  assert.notEqual(r.status, 0);
  assert.equal(existsSync(s.reg), false);
  assert.equal(existsSync(join(s.root, 'state/dots/claude-accounts/work')), false);
});

test('a bad or repeated label is refused', (t) => {
  const s = scratch(t);
  assert.notEqual(s.run(['add', 'Work_1']).status, 0);
  assert.equal(s.run(['add', 'work']).status, 0);
  const before = readFileSync(s.reg);
  assert.notEqual(s.run(['add', 'work']).status, 0);
  assert.notEqual(s.run(['add', 'main']).status, 0);
  assert.deepEqual(readFileSync(s.reg), before);
});

test('cx sets CLAUDE_CONFIG_DIR only for a second active account', (t) => {
  const s = scratch(t);
  const cx = () => spawnSync('fish', ['-c', `source ${cxFn}; cx -p hi`], { env: s.env, encoding: 'utf8' }).stdout.trim();
  assert.equal(cx(), 'dir=unset argv=--allow-dangerously-skip-permissions -p hi');
  assert.equal(s.run(['add', 'work']).status, 0);
  assert.equal(cx(), 'dir=unset argv=--allow-dangerously-skip-permissions -p hi');
  // A home left in the caller's environment does not pick the account; the registry does.
  const inherited = spawnSync('fish', ['-c', `source ${cxFn}; cx -p hi`], { env: Object.assign({}, s.env, { CLAUDE_CONFIG_DIR: '/elsewhere' }), encoding: 'utf8' }).stdout.trim();
  assert.equal(inherited, 'dir=unset argv=--allow-dangerously-skip-permissions -p hi');
  assert.equal(s.run(['use', 'work']).status, 0);
  assert.equal(cx(), `dir=${join(s.root, 'state/dots/claude-accounts/work')} argv=--allow-dangerously-skip-permissions -p hi`);
});

// A registry edited by hand can name an account with no home, or one gone; claude would take that path as a fresh, logged-out config dir.
test('use and cx refuse an account whose home is not a directory', (t) => {
  const s = scratch(t);
  assert.equal(s.run(['add', 'work']).status, 0);
  const reg = JSON.parse(readFileSync(s.reg, 'utf8'));
  reg.accounts.push({ id: 'nohome', label: 'nohome' }, { id: 'gone', label: 'gone', home: join(s.root, 'gone') });
  writeFileSync(s.reg, JSON.stringify(reg));
  const before = readFileSync(s.reg);
  for (const id of ['nohome', 'gone']) {
    const r = s.run(['use', id]);
    assert.notEqual(r.status, 0, id);
    assert.match(r.stderr, /home/);
  }
  assert.deepEqual(readFileSync(s.reg), before);
  for (const id of ['nohome', 'gone']) {
    writeFileSync(s.reg, JSON.stringify(Object.assign({}, reg, { active: id })));
    const r = spawnSync('fish', ['-c', `source ${cxFn}; cx -p hi`], { env: s.env, encoding: 'utf8' });
    assert.notEqual(r.status, 0, id);
    assert.equal(r.stdout.trim(), '', `cx ran claude for ${id}`);
    assert.match(r.stderr, /home/);
  }
});

test('the wrapper runs the installer\'s claude in the active account\'s home, as cx does', (t) => {
  const s = scratch(t);
  const work = join(s.root, 'state/dots/claude-accounts/work');
  // No registry, or the main account active: the default home, whatever home the caller's environment held.
  assert.equal(s.claude(['-p', 'hi'], { CLAUDE_CONFIG_DIR: '/elsewhere' }).stdout.trim(), 'dir=unset argv=-p hi');
  assert.equal(s.run(['add', 'work']).status, 0);
  assert.equal(s.claude(['-p', 'hi'], { CLAUDE_CONFIG_DIR: '/elsewhere' }).stdout.trim(), 'dir=unset argv=-p hi');
  assert.equal(s.run(['use', 'work']).status, 0);
  assert.equal(s.claude(['-p', 'hi']).stdout.trim(), `dir=${work} argv=-p hi`);
  const reg = JSON.parse(readFileSync(s.reg, 'utf8'));
  writeFileSync(s.reg, JSON.stringify(Object.assign({}, reg, { active: 'gone', accounts: [...reg.accounts, { id: 'gone', label: 'gone', home: join(s.root, 'gone') }] })));
  const r = s.claude(['-p', 'hi']);
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /home/);
});

// The cloud environment ids are keyed by the email each home is logged into, since a machine's default home may hold the work account.
test('a --cloud start gets the active account\'s cloud environment through --settings, and nothing else does', (t) => {
  const s = scratch(t);
  const work = join(s.root, 'state/dots/claude-accounts/work');
  const envs = join(s.root, 'state/dots/claude-environments.json');
  const settings = (id) => `--settings {"remote":{"defaultEnvironmentId":"${id}"}}`;
  writeFileSync(join(s.home, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'main@example.com' } }));
  // No ids copied from pass yet: the start goes as it came.
  assert.equal(s.claude(['--cloud', 'hi']).stdout.trim(), 'dir=unset argv=--cloud hi');
  mkdirSync(join(s.root, 'state/dots'));
  writeFileSync(envs, JSON.stringify({ 'main@example.com': 'env_main', 'work@example.com': 'env_work' }));
  assert.equal(s.claude(['--cloud', 'hi']).stdout.trim(), `dir=unset argv=${settings('env_main')} --cloud hi`);
  assert.equal(s.claude(['-p', 'hi']).stdout.trim(), 'dir=unset argv=-p hi');
  assert.equal(s.run(['add', 'work']).status, 0);
  assert.equal(s.run(['use', 'work']).status, 0);
  // The second home's own login file names its email; until it does, no id.
  assert.equal(s.claude(['--cloud', 'hi']).stdout.trim(), `dir=${work} argv=--cloud hi`);
  writeFileSync(join(work, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'work@example.com' } }));
  assert.equal(s.claude(['--cloud', 'hi']).stdout.trim(), `dir=${work} argv=${settings('env_work')} --cloud hi`);
  writeFileSync(join(work, '.claude.json'), JSON.stringify({ oauthAccount: { emailAddress: 'other@example.com' } }));
  assert.equal(s.claude(['--cloud', 'hi']).stdout.trim(), `dir=${work} argv=--cloud hi`);
});

test('cx runs claude through the wrapper', () => {
  assert.match(readFileSync(cxFn, 'utf8'), /~\/\.local\/libexec\/dots\/claude --allow-dangerously-skip-permissions \$argv/);
});
