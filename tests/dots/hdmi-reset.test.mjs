// dots-hdmi-reset cycles only snd_hda_intel ALSA devices whose active profile is HDMI, and Idle.qml runs it after wake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const repo = new URL('../../', import.meta.url).pathname;
const bin = join(repo, 'bin/dots-hdmi-reset');

function scratch(t, { dump = [], hda = true, dumpExit = 0 } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'hdmi-reset-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const stubs = join(root, 'stubs');
  const rec = join(root, 'rec');
  const sys = join(root, 'snd_hda_intel');
  mkdirSync(stubs, { recursive: true });
  mkdirSync(rec, { recursive: true });
  if (hda) mkdirSync(sys);
  writeFileSync(join(rec, 'dump.json'), JSON.stringify(dump));
  writeFileSync(
    join(stubs, 'pw-dump'),
    `#!/bin/bash\nprintf 'pw-dump\\n' >>"$STUB_REC/calls"\n[ "${dumpExit}" = 0 ] || exit ${dumpExit}\ncat "$STUB_REC/dump.json"\n`,
  );
  writeFileSync(
    join(stubs, 'wpctl'),
    `#!/bin/bash\nprintf 'wpctl %s\\n' "$*" >>"$STUB_REC/calls"\n`,
  );
  chmodSync(join(stubs, 'pw-dump'), 0o755);
  chmodSync(join(stubs, 'wpctl'), 0o755);
  const env = {
    ...process.env,
    PATH: stubs + delimiter + process.env.PATH,
    STUB_REC: rec,
    DOTS_HDA_SYS: sys,
    DOTS_HDMI_RESET_WAIT: '0',
  };
  const calls = () => (existsSync(join(rec, 'calls')) ? readFileSync(join(rec, 'calls'), 'utf8').trim().split('\n') : []);
  return { env, calls };
}

function card(id, { api = 'alsa', driver = 'snd_hda_intel', active = { index: 3, name: 'output:hdmi-stereo+input:analog-stereo' }, profiles } = {}) {
  return {
    id,
    type: 'PipeWire:Interface:Device',
    info: {
      props: { 'device.api': api, 'alsa.driver_name': driver },
      params: {
        Profile: active ? [active] : [],
        EnumProfile: profiles ?? [
          { index: 0, name: 'off' },
          { index: 1, name: 'output:analog-stereo+input:analog-stereo' },
          { index: 3, name: 'output:hdmi-stereo+input:analog-stereo' },
        ],
      },
    },
  };
}

test('cycles an snd_hda_intel card with an active HDMI profile off and back to that profile', (t) => {
  const ctx = scratch(t, { dump: [card(43)] });
  const r = spawnSync(bin, [], { env: ctx.env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(ctx.calls(), ['pw-dump', 'wpctl set-profile 43 0', 'wpctl set-profile 43 3']);
});

test('uses the off profile index from EnumProfile rather than assuming 0', (t) => {
  const ctx = scratch(t, {
    dump: [
      card(43, {
        active: { index: 4, name: 'output:hdmi-stereo' },
        profiles: [
          { index: 2, name: 'off' },
          { index: 4, name: 'output:hdmi-stereo' },
        ],
      }),
    ],
  });
  const r = spawnSync(bin, [], { env: ctx.env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(ctx.calls(), ['pw-dump', 'wpctl set-profile 43 2', 'wpctl set-profile 43 4']);
});

test('leaves analog, off, bluez and non-HDA cards alone', (t) => {
  const ctx = scratch(t, {
    dump: [
      card(43, { active: { index: 1, name: 'output:analog-stereo+input:analog-stereo' } }),
      card(44, { active: { index: 0, name: 'off' } }),
      card(45, { api: 'bluez5', driver: undefined, active: { index: 1, name: 'a2dp-sink' } }),
      card(46, { driver: 'snd_soc_macaudio', active: { index: 1, name: 'output:hdmi-stereo' } }),
    ],
  });
  const r = spawnSync(bin, [], { env: ctx.env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(ctx.calls(), ['pw-dump']);
});

test('exits early without running pw-dump where snd_hda_intel is absent', (t) => {
  const ctx = scratch(t, { dump: [card(43)], hda: false });
  const r = spawnSync(bin, [], { env: ctx.env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(ctx.calls(), []);
});

test('exits cleanly if pw-dump fails or finds no devices', (t) => {
  for (const opts of [{ dump: [] }, { dumpExit: 1 }]) {
    const ctx = scratch(t, opts);
    const r = spawnSync(bin, [], { env: ctx.env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(ctx.calls(), ['pw-dump']);
  }
});

test('Idle.qml marks HDMI stale on monitor power-off and schedules dots-hdmi-reset on wake', () => {
  const qml = readFileSync(join(repo, 'shell/Idle.qml'), 'utf8');
  assert.match(qml, /property bool hdmiStale: false/);
  assert.match(qml, /hdmiStale = true;/);
  assert.match(qml, /function onMonitorsOffChanged\(\)/);
  assert.match(qml, /Quickshell\.shellDir \+ "\/bin\/dots-hdmi-reset"/);
});
