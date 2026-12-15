// dots tabgroups clear on a scratch Chromium dir whose sync stores are real LevelDB databases, written through libleveldb.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const dots = new URL('../../bin/dots', import.meta.url).pathname;

// A small libleveldb client: `put <db> key=value...` writes keys, `keys <db>` prints every key, `hold <db>` keeps the db open (and locked) until stdin closes.
const ldb = `
import ctypes, sys
lib = ctypes.CDLL('libleveldb.so.1')
lib.leveldb_open.restype = ctypes.c_void_p
lib.leveldb_options_create.restype = ctypes.c_void_p
lib.leveldb_create_iterator.restype = ctypes.c_void_p
lib.leveldb_readoptions_create.restype = ctypes.c_void_p
lib.leveldb_writeoptions_create.restype = ctypes.c_void_p
lib.leveldb_iter_key.restype = ctypes.POINTER(ctypes.c_char)
cmd, path = sys.argv[1], sys.argv[2]
opts = ctypes.c_void_p(lib.leveldb_options_create())
lib.leveldb_options_set_create_if_missing(opts, ctypes.c_ubyte(1))
err = ctypes.c_char_p()
db = ctypes.c_void_p(lib.leveldb_open(opts, path.encode(), ctypes.byref(err)))
if err.value: sys.exit(err.value.decode())
if cmd == 'put':
    w = ctypes.c_void_p(lib.leveldb_writeoptions_create())
    for kv in sys.argv[3:]:
        k, v = kv.encode().split(b'=', 1)
        lib.leveldb_put(db, w, k, ctypes.c_size_t(len(k)), v, ctypes.c_size_t(len(v)), ctypes.byref(err))
elif cmd == 'keys':
    it = ctypes.c_void_p(lib.leveldb_create_iterator(db, ctypes.c_void_p(lib.leveldb_readoptions_create())))
    lib.leveldb_iter_seek_to_first(it)
    while lib.leveldb_iter_valid(it):
        n = ctypes.c_size_t()
        print(ctypes.string_at(lib.leveldb_iter_key(it, ctypes.byref(n)), n.value).decode())
        lib.leveldb_iter_next(it)
    lib.leveldb_iter_destroy(it)
elif cmd == 'hold':
    print('held', flush=True)
    sys.stdin.read()
lib.leveldb_close(db)
`;
const run = (args, opts = {}) => spawnSync('python3', ['-I', '-c', ldb, ...args], { encoding: 'utf8', ...opts });

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'dots-tabgroups-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const chromium = join(root, 'chromium');
  const env = { ...process.env, HOME: join(root, 'home'), XDG_STATE_HOME: join(root, 'state'), DOTS_CHROMIUM_DIR: chromium };
  const store = (profile, ...kv) => {
    const db = join(chromium, profile, 'Sync Data/LevelDB');
    mkdirSync(db, { recursive: true });
    const r = run(['put', db, ...kv]);
    assert.equal(r.status, 0, r.stderr);
    return db;
  };
  const keys = (db) => run(['keys', db]).stdout.trim().split('\n').filter(Boolean);
  return { env, store, keys, state: join(root, 'state') };
}

test('clear removes every saved tab group record of every profile, keeps the other sync records, and backs the store up first', async (t) => {
  const { env, store, keys, state } = scratch(t);
  const main = store('Default',
    'saved_tab_group-dt-aaaa=group studio-flow',
    'saved_tab_group-dt-bbbb=tab https://example.com',
    'saved_tab_group-md-aaaa=meta',
    'saved_tab_group-GlobalMetadata=global',
    'webauthn_credential-dt-cccc=passkey',
    'sessions-dt-dddd=session');
  const other = store('Profile 1', 'saved_tab_group-dt-eeee=group chromium', 'bookmarks-dt-ffff=bookmark');

  const r = spawnSync('bash', [dots, 'tabgroups', 'clear'], { encoding: 'utf8', env });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(keys(main), ['sessions-dt-dddd', 'webauthn_credential-dt-cccc']);
  assert.deepEqual(keys(other), ['bookmarks-dt-ffff']);
  assert.match(r.stdout, /Default: removed 4 saved tab group records/);
  assert.match(r.stdout, /Profile 1: removed 1 saved tab group record/);
  // The backup is the store as it was, so a bad clear can be undone by copying it back.
  assert.equal(keys(join(state, 'dots/tabgroups-backup/Default')).length, 6);
});

test('clear changes nothing while Chromium holds the store open, and says to close Chromium', async (t) => {
  const { env, store, keys } = scratch(t);
  const db = store('Default', 'saved_tab_group-dt-aaaa=group', 'sessions-dt-dddd=session');
  const holder = spawn('python3', ['-I', '-c', ldb, 'hold', db]);
  await new Promise((resolve) => holder.stdout.once('data', resolve));

  const r = spawnSync('bash', [dots, 'tabgroups', 'clear'], { encoding: 'utf8', env });
  holder.stdin.end();
  await new Promise((resolve) => holder.once('exit', resolve));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /close Chromium/);
  assert.deepEqual(keys(db), ['saved_tab_group-dt-aaaa', 'sessions-dt-dddd']);
});

test('tabgroups without clear prints its usage', (t) => {
  const { env } = scratch(t);
  const r = spawnSync('bash', [dots, 'tabgroups'], { encoding: 'utf8', env });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: dots tabgroups clear/);
  assert.equal(existsSync(join(env.XDG_STATE_HOME, 'dots')), false);
});
