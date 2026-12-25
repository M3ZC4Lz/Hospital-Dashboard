import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, seed } from './db.mjs';
import { backupDatabase, backupStamp, decryptBuffer, parseKey, pruneBackups } from '../../../scripts/backup.mjs';

test('backup writes a readable copy with the same row count', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nursing-backup-'));
  try {
    const dbPath = join(dir, 'source.sqlite');
    const db = await openDb(dbPath);
    await seed(db);
    const expected = db.prepare('SELECT COUNT(*) AS n FROM cells').get().n;
    db.close();

    const outDir = join(dir, 'backups');
    const result = backupDatabase({ dbPath, outDir, now: new Date('2026-12-02T03:04:00Z') });

    assert.equal(result.rows, expected);
    assert.ok(result.file.endsWith('nursing-20261202-1004.sqlite'));
    assert.deepEqual(readdirSync(outDir), ['nursing-20261202-1004.sqlite']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('prune keeps recent backups and deletes old ones', () => {
  const dir = mkdtempSync(join(tmpdir(), 'nursing-prune-'));
  try {
    const stale = join(dir, 'nursing-20200101-0000.sqlite');
    writeFileSync(stale, 'x');
    const old = new Date('2020-01-01T00:00:00Z');
    utimesSync(stale, old, old);
    const fresh = join(dir, 'nursing-20261201-0900.sqlite');
    writeFileSync(fresh, 'x');

    const removed = pruneBackups(dir, 14, new Date('2026-12-02T00:00:00Z'));

    assert.deepEqual(removed, ['nursing-20200101-0000.sqlite']);
    assert.deepEqual(readdirSync(dir), ['nursing-20261201-0900.sqlite']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('backupStamp uses Bangkok time', () => {
  assert.equal(backupStamp(new Date('2026-12-01T18:30:00Z')), '20261202-0130');
});

test('encrypted backup decrypts to a valid SQLite file and can be mirrored', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nursing-enc-'));
  try {
    const dbPath = join(dir, 'source.sqlite');
    const db = await openDb(dbPath);
    await seed(db);
    db.close();

    const key = parseKey('test-passphrase');
    const outDir = join(dir, 'backups');
    const mirrorDir = join(dir, 'mirror');
    const result = backupDatabase({ dbPath, outDir, mirrorDir, key, now: new Date('2026-12-02T03:04:00Z') });

    assert.equal(result.encrypted, true);
    assert.ok(result.file.endsWith('.sqlite.enc'));
    const plain = decryptBuffer(readFileSync(result.file), key);
    assert.equal(plain.subarray(0, 15).toString('latin1'), 'SQLite format 3');
    assert.deepEqual(readdirSync(mirrorDir), ['nursing-20261202-1004.sqlite.enc']);
    assert.throws(() => decryptBuffer(readFileSync(result.file), parseKey('wrong-pass')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
