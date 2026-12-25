import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translatePlaceholders } from './sql.mjs';

test('แปลง ? เป็น $n และข้ามข้อความในเครื่องหมายคำพูด', () => {
  assert.equal(
    translatePlaceholders("SELECT * FROM t WHERE a = ? AND b = 'what?' AND c = ?"),
    "SELECT * FROM t WHERE a = $1 AND b = 'what?' AND c = $2",
  );
});

test('รองรับเครื่องหมายคำพูดซ้อนใน SQL', () => {
  assert.equal(
    translatePlaceholders("UPDATE t SET note = 'it''s ?' WHERE id = ?"),
    "UPDATE t SET note = 'it''s ?' WHERE id = $1",
  );
});
