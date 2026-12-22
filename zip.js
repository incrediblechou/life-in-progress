// ZIP storage without compression. Restores the same portable format this app writes.
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value >>> 0;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function header(length, shortFields, longFields) {
  const view = new DataView(new ArrayBuffer(length));
  for (const [offset, value] of shortFields) view.setUint16(offset, value, true);
  for (const [offset, value] of longFields) view.setUint32(offset, value, true);
  return view.buffer;
}

export function makeZip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  for (const [name, content] of Object.entries(files)) {
    const filename = encoder.encode(name);
    const bytes = content instanceof Uint8Array ? content : encoder.encode(content);
    const crc = crc32(bytes);
    parts.push(header(30, [[4,20], [6,0x800], [12,33], [26,filename.length]],
      [[0,0x04034b50], [14,crc], [18,bytes.length], [22,bytes.length]]), filename, bytes);
    directory.push(header(46, [[4,20], [6,20], [8,0x800], [14,33], [28,filename.length]],
      [[0,0x02014b50], [16,crc], [20,bytes.length], [24,bytes.length], [42,offset]]), filename);
    offset += 30 + filename.length + bytes.length;
    directorySize += 46 + filename.length;
  }
  const count = Object.keys(files).length;
  const end = header(22, [[8,count], [10,count]], [[0,0x06054b50], [12,directorySize], [16,offset]]);
  return new Blob([...parts, ...directory, end], { type: "application/zip" });
}

export function readZipFile(buffer, wanted) {
  const view = new DataView(buffer);
  let offset = 0;
  while (offset + 30 <= view.byteLength && view.getUint32(offset, true) === 0x04034b50) {
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const size = view.getUint32(offset + 18, true);
    const nameSize = view.getUint16(offset + 26, true);
    const extraSize = view.getUint16(offset + 28, true);
    const start = offset + 30 + nameSize + extraSize;
    if (flags & 9 || method !== 0 || size !== view.getUint32(offset + 22, true) || start + size > view.byteLength) break;
    const name = decoder.decode(new Uint8Array(buffer, offset + 30, nameSize));
    if (name === wanted) {
      const bytes = new Uint8Array(buffer, start, size);
      if (crc32(bytes) !== view.getUint32(offset + 14, true)) throw new Error("备份文件校验失败。");
      return decoder.decode(bytes);
    }
    offset = start + size;
  }
  throw new Error("请使用网站生成的原始 ZIP，或解压后选择 backup.json。");
}
