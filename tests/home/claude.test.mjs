// The apply's Claude Code step against a stub curl, on a scratch home whose PATH holds no real claude.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const repo = new URL('../../', import.meta.url).pathname;
const script = readFileSync(join(repo, 'home/.chezmoiscripts/run_onchange_after_19-claude.sh.tmpl'), 'utf8');

// The stub curl logs each call and hands back an installer that links a fake claude into ~/.local/bin.
const CURL = `#!/bin/sh
echo "$*" >> "$HOME/curl.log"
printf '%s\\n' 'mkdir -p "$HOME/.local/bin" && printf "#!/bin/sh\\necho 9.9.9\\n" > "$HOME/.local/bin/claude" && chmod +x "$HOME/.local/bin/claude"'
`;

function apply({ hasClaude }) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'dots-claude-')));
  mkdirSync(join(home, 'stubs'));
  writeFileSync(join(home, 'stubs/curl'), CURL, { mode: 0o755 });
  if (hasClaude) {
    mkdirSync(join(home, '.local/bin'), { recursive: true });
    writeFileSync(join(home, '.local/bin/claude'), '#!/bin/sh\necho 1.0.0\n', { mode: 0o755 });
  }
  const env = { PATH: `${home}/stubs:/usr/bin:/bin`, HOME: home };
  const rendered = spawnSync('chezmoi', ['--config', join(home, 'none.toml'), '--source', repo, 'execute-template'], { input: script, encoding: 'utf8', env });
  assert.equal(rendered.status, 0, rendered.stderr);
  const r = spawnSync('bash', ['-c', rendered.stdout], { encoding: 'utf8', env });
  const calls = existsSync(join(home, 'curl.log')) ? readFileSync(join(home, 'curl.log'), 'utf8').trim().split('\n') : [];
  return { r, calls, home };
}

test('a machine without claude runs the native installer once', () => {
  const { r, calls, home } = apply({ hasClaude: false });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(calls, ['-fsSL https://claude.ai/install.sh']);
  assert.ok(existsSync(join(home, '.local/bin/claude')));
});

// Claude Code updates through dots update, so an installed one is left as it is.
test('a machine with claude in ~/.local/bin runs the installer 0 times', () => {
  const { r, calls } = apply({ hasClaude: true });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(calls, []);
});

// The wrapper picks the active Claude account and its cloud environment, so every launcher of a session runs it, never ~/.local/bin/claude itself.
test('amx, workflow\'s cloud starts and cx all run the account wrapper', (t) => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'dots-claude-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const wrapper = `${home}/.local/libexec/dots/claude`;
  const tmpl = readFileSync(join(repo, 'home/dot_config/amx/config.toml.tmpl'), 'utf8');
  const amx = spawnSync('chezmoi', ['--config', join(home, 'none.toml'), '--source', repo, 'execute-template'], { input: tmpl, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home } });
  assert.equal(amx.status, 0, amx.stderr);
  // amx reads the vendor off the program's name, so the wrapper must be called claude.
  assert.match(amx.stdout, new RegExp(`^agent = "${wrapper}"$`, 'm'));
  const fish = spawnSync('fish', ['--no-config', '-c', `source ${join(repo, 'home/dot_config/fish/config.fish')}; echo $WORKFLOW_CLAUDE`], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, XDG_STATE_HOME: join(home, 'state') } });
  assert.equal(fish.stdout.trim(), wrapper);
  assert.match(readFileSync(join(repo, 'home/dot_config/fish/functions/cx.fish'), 'utf8'), /^\s+~\/\.local\/libexec\/dots\/claude /m);
});

// ~/.claude/CLAUDE.md, the global rules every Claude Code session reads, links into the checkout as v1's did, so an edit there is an edit to the repo; pi's AGENTS.md links to it in turn. The rules live outside home/ since CLAUDE.md is on the global ignore list.
test('~/.claude/CLAUDE.md links to the rules in the checkout', () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'dots-claude-md-')));
  const link = readFileSync(join(repo, 'home/dot_claude/symlink_CLAUDE.md.tmpl'), 'utf8');
  const r = spawnSync('chezmoi', ['--config', join(home, 'none.toml'), '--source', join(repo, 'home'), 'execute-template'], { input: link, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), join(repo.replace(/\/$/, ''), 'claude/rules.md'));
  assert.match(readFileSync(join(repo, 'claude/rules.md'), 'utf8'), /^# Saiful — global rules/);
});

// Codex and Antigravity get the same rules pi does, through the one link above.
test('pi, Codex and Antigravity read the rules through ~/.claude/CLAUDE.md', () => {
  for (const [src, dir] of [['home/dot_pi/agent/symlink_AGENTS.md', '.pi/agent'], ['home/dot_codex/symlink_AGENTS.md', '.codex'], ['home/dot_gemini/config/symlink_AGENTS.md', '.gemini/config']]) {
    assert.ok(existsSync(join(repo, src)), src);
    assert.equal(join('/h', dir, readFileSync(join(repo, src), 'utf8').trim()), '/h/.claude/CLAUDE.md', src);
  }
});
