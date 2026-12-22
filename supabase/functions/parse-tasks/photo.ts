/**
 * PURE (no Deno, no imports): what the server needs to know about a photo before sending it to Claude.
 * Unit-tested in tests/photo.test.ts.
 */

/** Claude takes images up to 10 MB in base64 and 8000 px a side. */
export const MAX_PHOTO_CHARS = 9_500_000;
export const MAX_PHOTO_SIDE = 8000;
/** The size and the orientation are at the start of the file: no need to decode megabytes for them. */
const HEAD_CHARS = 400_000;

export interface PhotoInfo {
  width: number;
  height: number;
  /** EXIF orientation, 1 (upright) to 8. */
  orientation: number;
}

/** Reads the header of a base64 JPEG; null when it is not a JPEG (the app always sends one). */
export function readPhoto(base64: string): PhotoInfo | null {
  let b: Uint8Array;
  try {
    const head = base64.slice(0, HEAD_CHARS);
    const bin = atob(head.slice(0, head.length - (head.length % 4)));
    b = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  let orientation = 1;
  for (let i = 2; i + 9 < b.length; ) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++; // padding
      continue;
    }
    // Start of frame (any kind; C4, C8 and CC are other things): the size.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = u16(i + 5);
      const width = u16(i + 7);
      return width && height ? { width, height, orientation } : null;
    }
    const length = u16(i + 2);
    if (length < 2) return null;
    if (marker === 0xe1) orientation = exifOrientation(b, i + 4, Math.min(i + 2 + length, b.length)) ?? orientation;
    i += 2 + length;
  }
  return null;
}

function exifOrientation(b: Uint8Array, start: number, end: number): number | null {
  // «Exif\0\0», then a TIFF header: byte order, 42, offset of the first directory.
  if (end - start < 14 || String.fromCharCode(...b.subarray(start, start + 4)) !== 'Exif') return null;
  const t = start + 6;
  const little = b[t] === 0x49;
  const u16 = (i: number) => (i + 1 < end ? (little ? b[i] | (b[i + 1] << 8) : (b[i] << 8) | b[i + 1]) : 0);
  const u32 = (i: number) => (little ? u16(i) + u16(i + 2) * 65536 : u16(i) * 65536 + u16(i + 2));
  const dir = t + u32(t + 4);
  const count = u16(dir);
  for (let n = 0; n < count; n++) {
    const entry = dir + 2 + n * 12;
    if (entry + 12 > end) return null;
    if (u16(entry) === 0x0112) {
      const v = u16(entry + 8);
      return v >= 1 && v <= 8 ? v : null;
    }
  }
  return null;
}

/** Claude does not see EXIF, so a phone photo can reach it sideways: say how to turn it. '' when upright. */
export function orientationHint(orientation: number): string {
  const turn = { 3: '180 degrees', 6: '90 degrees clockwise', 8: '90 degrees counterclockwise' }[orientation];
  return turn ? `The picture is stored turned: rotate it ${turn} to see it upright.\n` : '';
}
