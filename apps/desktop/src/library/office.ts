import { fromBuffer, type Entry } from 'yauzl';
import { SaxesParser } from 'saxes';

// Only read document content. Never extract paths, follow links or execute formulas.
export function officeText(buffer: Buffer, ext: string): Promise<string> {
  return new Promise((resolve, reject) => {
    fromBuffer(buffer, { lazyEntries: true }, (err, zip) => {
      if (err || !zip) return reject(new Error('Office 文件损坏或加密'));
      const xml = new Map<string, string>();
      let size = 0;
      const fail = () => {
        zip.close();
        reject(new Error('Office 文件损坏、加密或解压内容过大'));
      };
      zip.on('error', fail);
      zip.on('entry', (entry: Entry) => {
        const file = entry.fileName;
        if (
          !/^(word\/document|ppt\/slides\/slide\d+|xl\/sharedStrings|xl\/worksheets\/sheet\d+)\.xml$/.test(
            file,
          )
        )
          return zip.readEntry();
        size += entry.uncompressedSize;
        if (size > 48 * 1024 * 1024 || xml.size >= 500) return fail();
        zip.openReadStream(entry, (error, stream) => {
          if (error || !stream) return fail();
          const chunks: Buffer[] = [];
          stream.on('data', (data: Buffer) => chunks.push(data));
          stream.on('error', fail);
          stream.on('end', () => {
            xml.set(file, Buffer.concat(chunks).toString('utf8'));
            zip.readEntry();
          });
        });
      });
      zip.on('end', () => {
        try {
          resolve(parseParts(xml, ext));
        } catch {
          reject(new Error('Office 正文解析失败'));
        }
      });
      zip.readEntry();
    });
  });
}

function parseParts(parts: Map<string, string>, ext: string) {
  const strings: string[] = [];
  const out: string[] = [];
  let length = 0;
  const emit = (text: string) => {
    length += text.length;
    if (length > 8000000) throw Error();
    out.push(text);
  };
  const names = [...parts.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const prefix = ext === '.xlsx' ? 'xl/' : ext === '.pptx' ? 'ppt/' : 'word/';
  for (const file of names.filter((f) => f.startsWith(prefix))) {
    const shared = file === 'xl/sharedStrings.xml';
    if (!shared && prefix !== 'word/')
      emit('\n[' + file.split('/').pop()!.replace('.xml', '') + ']\n');
    const parser = new SaxesParser();
    let reading = false,
      value = '',
      type = '',
      address = '';
    const local = (name: string) => name.split(':').pop();
    parser.on('doctype', () => {
      throw Error();
    });
    parser.on('opentag', (tag) => {
      const name = local(tag.name);
      if (name === 'c') {
        type = String(tag.attributes.t ?? '');
        address = String(tag.attributes.r ?? '');
        value = '';
      }
      if (name === 'si') value = '';
      if (name === 't' || name === 'v') reading = true;
      if (name === 'tab') emit('\t');
      if (name === 'br') emit('\n');
    });
    parser.on('text', (s) => {
      if (reading) {
        if (prefix === 'xl/') value += s;
        else emit(s);
      }
    });
    parser.on('closetag', (tag) => {
      const name = local(tag.name);
      if (name === 't' || name === 'v') reading = false;
      if (name === 'si') strings.push(value);
      if (name === 'c') {
        const text = type === 's' ? (strings[Number(value)] ?? '') : value;
        if (text) emit(address + '=' + text + '\t');
      }
      if (name === 'p' || name === 'row') emit('\n');
      if (name === 'tc') emit('\t');
    });
    parser.write(parts.get(file)!).close();
  }
  const text = out.join('').trim();
  if (!text.replace(/\[(slide|sheet)\d+\]/g, '').trim()) throw Error();
  return text;
}
