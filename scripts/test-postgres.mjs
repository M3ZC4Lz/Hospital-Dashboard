import EmbeddedPostgres from 'embedded-postgres';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';

// Use an independent temporary cluster. Never use the application's database URL.
const port = await new Promise((resolvePort, reject) => {
  const listener = createServer();
  listener.once('error', reject);
  listener.listen(0, '127.0.0.1', () => {
    const address = listener.address();
    listener.close((err) => err ? reject(err) : resolvePort(address.port));
  });
});
const directory = await mkdtemp(join(tmpdir(), 'hospital-pg-test-'));
const password = randomUUID();
const pg = new EmbeddedPostgres({
  databaseDir: directory, port, user: 'postgres', password, persistent: true,
  initdbFlags: ['--locale=C', '--encoding=UTF8'],
});
let started = false;
try {
  await pg.initialise();
  await pg.start();
  started = true;
  await pg.createDatabase('hospital_test');
  const code = await new Promise((resolveCode, reject) => {
    const child = spawn(process.execPath, ['--test', 'apps/backend/src/pg.test.mjs'], {
      stdio: 'inherit',
      env: { ...process.env, TEST_DATABASE_URL: `postgresql://postgres:${password}@127.0.0.1:${port}/hospital_test` },
    });
    child.once('error', reject);
    child.once('exit', (status) => resolveCode(status ?? 1));
  });
  process.exitCode = code;
} finally {
  if (started) await pg.stop();
  if (dirname(resolve(directory)) === resolve(tmpdir()) && basename(directory).startsWith('hospital-pg-test-')) {
    await rm(directory, { recursive: true, force: true });
  }
}
