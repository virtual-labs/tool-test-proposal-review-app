// The browser's Excel writer (client/xlsx.js): a valid zip with one XML part per sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { workbook } from '../client/xlsx.js';

test('writes a workbook whose sheets hold the values, escaped, with numbers as numbers', async () => {
  const bytes = Buffer.from(await workbook([
    { name: 'Experiments', rows: [['ID', 'Title', 'Count'], ['EXP-0001', 'Ohm & "law" <1>', 3]] },
    { name: 'By Year: 2026/27 and a very long sheet name', rows: [['FY'], ['2026-27']] }
  ]).arrayBuffer());
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);                       // a zip
  assert.equal(bytes.readUInt32LE(bytes.length - 22), 0x06054b50);       // with its directory
  const text = bytes.toString('utf8');
  assert.match(text, /<sheet name="Experiments" sheetId="1"/);
  assert.match(text, /<sheet name="By Year {2}2026 27 and a very lon" sheetId="2"/);   // Excel's 31-character limit, no / or :
  assert.match(text, /Ohm &amp; &quot;law&quot; &lt;1&gt;/);
  assert.match(text, /<c r="C2"><v>3<\/v><\/c>/);
  assert.match(text, /<c r="A1" t="inlineStr" s="1">/);                  // bold header
});
