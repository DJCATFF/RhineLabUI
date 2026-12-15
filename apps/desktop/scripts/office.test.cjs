const { test } = require('node:test');
const assert = require('node:assert/strict');
const { officeText } = require('../dist/library/office');
const { crc32 } = require('node:zlib');
// Minimal uncompressed Office ZIP parts for the content reader.
function pack(parts) {
  let offset = 0;
  const data = [],
    central = [];
  for (const [file, xml] of Object.entries(parts)) {
    const name = Buffer.from(file),
      body = Buffer.from(xml);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50);
    h.writeUInt16LE(20, 4);
    h.writeUInt32LE(crc32(body), 14);
    h.writeUInt32LE(body.length, 18);
    h.writeUInt32LE(body.length, 22);
    h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50);
    h.copy(c, 6, 4);
    c.writeUInt32LE(offset, 42);
    data.push(h, name, body);
    central.push(c, name);
    offset += 30 + name.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(Buffer.concat(central).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...data, ...central, end]);
}
test('Excel shared strings, inline strings and cached formula values', async () => {
  const text = await officeText(
    pack({
      'xl/worksheets/sheet1.xml':
        '<worksheet><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>450V</t></is></c></row><row><c r="A2"><f>1+2</f><v>3</v></c></row></worksheet>',
      'xl/sharedStrings.xml': '<sst><si><t>测试</t></si></sst>',
    }),
    '.xlsx',
  );
  assert.match(text, /A1=测试\tB1=450V\t\nA2=3/);
});
test('Word paragraphs and natural slide order', async () => {
  const { docx } = await import('../../api/scripts/extraction-fixtures.mjs');
  assert.match(await officeText(docx, '.docx'), /APEX/);
  const text = await officeText(
    pack({ 'ppt/slides/slide10.xml': '<a:t>后</a:t>', 'ppt/slides/slide2.xml': '<a:t>先</a:t>' }),
    '.pptx',
  );
  assert.ok(text.indexOf('先') < text.indexOf('后'));
  await assert.rejects(officeText(Buffer.from('broken'), '.xlsx'));
});
