import { describe, expect, test } from 'vitest';
import { toCsvWithMeta } from './csv';

describe('toCsvWithMeta', () => {
  test('without meta lines starts at the header, no leading blank line', () => {
    const out = toCsvWithMeta([], ['คอลัมน์ 1', 'คอลัมน์ 2'], [['a', 1]]);
    expect(out).toBe('\uFEFFคอลัมน์ 1,คอลัมน์ 2\r\na,1');
  });

  test('with meta lines prefixes # lines, a blank line, then the header', () => {
    const out = toCsvWithMeta(['รายงาน: ทดสอบ', 'หน่วยงาน: W5'], ['คอลัมน์'], [['a']]);
    expect(out).toBe('\uFEFF# รายงาน: ทดสอบ\r\n# หน่วยงาน: W5\r\n\r\nคอลัมน์\r\na');
  });

  test('neutralizes formula-leading values with a leading apostrophe', () => {
    const out = toCsvWithMeta([], ['ค่าสูตร'], [['=1+1'], ['+SUM(A1)'], ['-2+3'], ['@cmd'], ['=SUM(A1:A2)']]);
    expect(out).toBe(
      `\uFEFFค่าสูตร\r\n'=1+1\r\n'+SUM(A1)\r\n'-2+3\r\n'@cmd\r\n'=SUM(A1:A2)`,
    );
  });

  test('leaves normal data unchanged, including negative and positive numbers', () => {
    const out = toCsvWithMeta([], ['a', 'b', 'c', 'd'], [['-12.5', '+7', -5, 'ติดลบปกติ']]);
    expect(out).toBe('\uFEFFa,b,c,d\r\n-12.5,+7,-5,ติดลบปกติ');
  });

  test('neutralizes values starting with tab or carriage return', () => {
    const out = toCsvWithMeta([], ['a', 'b'], [['\t=1+1'], ['\r@cmd']]);
    expect(out).toBe(`\uFEFFa,b\r\n'\t=1+1\r\n"'\r@cmd"`);
  });

  test('leaves tab or CR that is not leading untouched', () => {
    const out = toCsvWithMeta([], ['a'], [['ค่า\tปกติ']]);
    expect(out).toBe('\uFEFFa\r\nค่า\tปกติ');
  });

  test('keeps locale-formatted and trailing-dot numbers unguarded', () => {
    const out = toCsvWithMeta([], ['a'], [['-1,234.5'], ['+1,000'], ['-5.']]);
    expect(out).toBe('\uFEFFa\r\n"-1,234.5"\r\n"+1,000"\r\n-5.');
  });

  test('still guards malformed grouping that looks numeric', () => {
    const out = toCsvWithMeta([], ['a', 'b'], [['-1,23'], ['-1,2,3']]);
    expect(out).toBe('\uFEFFa,b\r\n"\'-1,23"\r\n"\'-1,2,3"');
  });

  test('escapes commas, quotes and newlines in headers and cells', () => {
    const out = toCsvWithMeta(
      ['meta'],
      ['หัว,มีคอมมา', 'หัว"มีquote'],
      [['a,b', 'he said "x"', 'line\nbreak', 'crlf\r\nbreak', null]],
    );
    expect(out.startsWith('\uFEFF# meta\r\n\r\n')).toBe(true);
    expect(out).toContain('"หัว,มีคอมมา","หัว""มีquote"');
    expect(out).toContain('"a,b","he said ""x""","line\nbreak","crlf\r\nbreak",');
  });

  test('applies the formula guard before comma/quote escaping', () => {
    const out = toCsvWithMeta([], ['a', 'b'], [['=1,2', '=he said "x"']]);
    expect(out).toBe('\uFEFFa,b\r\n"\'=1,2","\'=he said ""x"""');
  });
});
