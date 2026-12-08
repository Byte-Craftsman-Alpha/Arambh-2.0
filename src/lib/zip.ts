export type ZipEntry = {
  name: string;
  data: Uint8Array;
};

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((date.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Strips path separators and filesystem-unsafe characters from a filename segment.
 */
export function sanitizeFilenamePart(value: string, fallback: string): string {
  const withoutControls = Array.from(String(value || ""), (ch) =>
    ch.charCodeAt(0) < 32 ? " " : ch,
  ).join("");
  const cleaned = withoutControls
    .replace(/[<>:"/\\|?*]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, "");
  return cleaned.slice(0, 80) || fallback;
}

export function formatPassFilename(
  participantName: string,
  teamName: string,
  ext: "png" | "pdf",
): string {
  const person = sanitizeFilenamePart(participantName, "Participant");
  const team = sanitizeFilenamePart(teamName, "Team");
  return `${person} - ${team}.${ext}`;
}

/**
 * Produces a collision-free filename in the format `<Participant> - <Team>.<ext>`.
 */
export function uniquePassFilename(
  participantName: string,
  teamName: string,
  ext: "png" | "pdf",
  serial: string,
  usedLower: Set<string>,
): string {
  const person = sanitizeFilenamePart(participantName, "Participant");
  const team = sanitizeFilenamePart(teamName, "Team");
  let candidate = `${person} - ${team}.${ext}`;
  if (!usedLower.has(candidate.toLowerCase())) {
    usedLower.add(candidate.toLowerCase());
    return candidate;
  }
  const tag = sanitizeFilenamePart(serial, "");
  if (tag) {
    candidate = `${person} - ${team} (${tag}).${ext}`;
    if (!usedLower.has(candidate.toLowerCase())) {
      usedLower.add(candidate.toLowerCase());
      return candidate;
    }
  }
  let n = 2;
  while (true) {
    candidate = `${person} - ${team} (${n}).${ext}`;
    if (!usedLower.has(candidate.toLowerCase())) {
      usedLower.add(candidate.toLowerCase());
      return candidate;
    }
    n++;
  }
}

/**
 * Packages binary entries into a standard UTF-8 ZIP archive (STORE method).
 */
export function buildZipBytes(entries: ZipEntry[]): Uint8Array[] {
  const encoder = new TextEncoder();
  const { dosTime, dosDate } = dosDateTime();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  let centralSize = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const sum = crc32(data);
    const size = data.length >>> 0;

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    localParts.push(local, data);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset >>> 0, true);
    central.set(nameBytes, 46);

    centralParts.push(central);
    offset += local.length + size;
    centralSize += central.length;
  }

  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize >>> 0, true);
  ev.setUint32(16, offset >>> 0, true);
  ev.setUint16(20, 0, true);

  return [...localParts, ...centralParts, end];
}

export function buildZipBlob(entries: ZipEntry[]): Blob {
  return new Blob(buildZipBytes(entries) as BlobPart[], {
    type: "application/zip",
  });
}
