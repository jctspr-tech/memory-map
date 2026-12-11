// Read-only extraction of DateTimeOriginal from TIFF EXIF. No file modification time fallback.
function tiffDate(view, start, end) {
  const safe = (offset, length) => offset >= start && offset + length <= end;
  if (!safe(start, 8)) return null;
  const order = view.getUint16(start);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const little = order === 0x4949;
  const u16 = (p) => view.getUint16(p, little);
  const u32 = (p) => view.getUint32(p, little);
  if (u16(start + 2) !== 42) return null;
  function directory(offset, exif = false) {
    if (!safe(offset, 2)) return null;
    const count = u16(offset);
    if (count > 1024 || !safe(offset + 2, count * 12)) return null;
    for (let i = 0; i < count; i++) {
      const p = offset + 2 + i * 12;
      const tag = u16(p);
      if (tag === 0x8769 && !exif) {
        const result = directory(start + u32(p + 8), true);
        if (result) return result;
      }
      if (tag === 0x9003 && u16(p + 2) === 2) {
        const length = u32(p + 4);
        const value = length <= 4 ? p + 8 : start + u32(p + 8);
        if (length < 19 || length > 64 || !safe(value, length)) continue;
        const text = String.fromCharCode(...new Uint8Array(view.buffer, value, 19));
        const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text);
        if (!match) continue;
        const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
        const calendar = new Date(Date.UTC(year, month - 1, day));
        if (year < 1000 || year > 9999 || calendar.getUTCFullYear() !== year || calendar.getUTCMonth() !== month - 1 || calendar.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) continue;
        return { date: `${match[1]}-${match[2]}-${match[3]}`, time: `${match[4]}:${match[5]}` };
      }
    }
    return null;
  }
  return directory(start + u32(start + 4));
}
export async function readCaptureDate(file) {
  try {
    const buffer = await file.arrayBuffer();
    const view = new DataView(buffer);
    const length = view.byteLength;
    if (length < 12) return null;
    const text = (offset, size) => String.fromCharCode(...new Uint8Array(buffer, offset, size));
    if (view.getUint16(0) === 0xffd8) {
      let p = 2;
      while (p + 4 <= length) {
        if (view.getUint8(p) !== 0xff) break;
        const marker = view.getUint8(p + 1);
        if (marker === 0xda || marker === 0xd9) break;
        if (marker === 0xff) { p++; continue; }
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { p += 2; continue; }
        const size = view.getUint16(p + 2);
        if (size < 2 || p + 2 + size > length) break;
        if (marker === 0xe1 && size >= 8 && text(p + 4, 6) === 'Exif\0\0') {
          const result = tiffDate(view, p + 10, p + 2 + size);
          if (result) return result;
        }
        p += size + 2;
      }
    } else if (view.getUint32(0) === 0x89504e47) {
      for (let p = 8; p + 12 <= length;) {
        const size = view.getUint32(p);
        if (p + size + 12 > length) break;
        if (text(p + 4, 4) === 'eXIf') return tiffDate(view, p + 8, p + 8 + size);
        p += size + 12;
      }
    } else if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
      for (let p = 12; p + 8 <= length;) {
        const size = view.getUint32(p + 4, true);
        if (p + 8 + size > length) break;
        if (text(p, 4) === 'EXIF') {
          const start = p + 8 + (size >= 6 && text(p + 8, 6) === 'Exif\0\0' ? 6 : 0);
          return tiffDate(view, start, p + 8 + size);
        }
        p += 8 + size + (size % 2);
      }
    }
  } catch { /* Missing, malformed, or unsupported EXIF: manual entry remains available. */ }
  return null;
}
