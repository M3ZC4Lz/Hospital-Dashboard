import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveStatic } from './static.mjs';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'nursing-dist-'));
  writeFileSync(join(root, 'index.html'), '<div id="root"></div>');
  mkdirSync(join(root, 'assets'));
  writeFileSync(join(root, 'assets', 'app-123.js'), 'console.log(1)');
  writeFileSync(join(root, 'secret.txt'), 'secret');
  return root;
}

test('เสิร์ฟ index.html ที่ path /', () => {
  const root = fixture();
  try {
    const r = resolveStatic(root, '/');
    assert.equal(r.status, 200);
    assert.match(r.file, /index\.html$/);
    assert.equal(r.cache, 'no-cache');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ไฟล์ใน assets ถูก cache แบบ immutable', () => {
  const root = fixture();
  try {
    const r = resolveStatic(root, '/assets/app-123.js');
    assert.equal(r.status, 200);
    assert.equal(r.type, 'text/javascript; charset=utf-8');
    assert.match(r.cache, /immutable/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('เส้นทาง SPA ที่ไม่มีนามสกุลตกไป index.html', () => {
  const root = fixture();
  try {
    assert.match(resolveStatic(root, '/quality').file, /index\.html$/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('กัน path traversal ไม่ให้อ่านไฟล์นอก dist', () => {
  const root = fixture();
  try {
    for (const payload of ['/..%2f..%2fsecret.txt', '/..%5c..%5csecret.txt', '/%2e%2e/%2e%2e/package.json']) {
      const r = resolveStatic(root, payload);
      if (r?.file) assert.ok(r.file.startsWith(root), `${payload} escaped to ${r.file}`);
      else assert.notEqual(r?.status, 200);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('ไม่มีไฟล์ build คืน null ให้ผู้เรียกตอบ 503', () => {
  assert.equal(resolveStatic(join(tmpdir(), 'nursing-dist-does-not-exist'), '/'), null);
});
