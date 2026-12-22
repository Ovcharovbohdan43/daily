import assert from 'node:assert/strict';
import { test } from 'node:test';

import { orientationHint, readPhoto } from '../supabase/functions/parse-tasks/photo';

const SOF = (w: number, h: number) => [0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
const JFIF = [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0];
/** An Exif segment with one tag, the orientation, in either byte order. */
function exif(orientation: number, little: boolean): number[] {
  const n16 = (v: number) => (little ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const n32 = (v: number) => (little ? [...n16(v), 0, 0] : [0, 0, ...n16(v)]);
  const tiff = [...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...n16(42), ...n32(8), ...n16(1), ...n16(0x0112), ...n16(3), ...n32(1), ...n16(orientation), 0, 0, ...n32(0)];
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  return [0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255, ...body];
}
const b64 = (...parts: number[][]) => Buffer.from([0xff, 0xd8, ...parts.flat(), 0xff, 0xd9]).toString('base64');

test('size and orientation of a JPEG, both byte orders', () => {
  assert.deepEqual(readPhoto(b64(JFIF, SOF(4032, 3024))), { width: 4032, height: 3024, orientation: 1 });
  for (const little of [true, false]) {
    assert.deepEqual(readPhoto(b64(JFIF, exif(6, little), SOF(8064, 6048))), { width: 8064, height: 6048, orientation: 6 });
  }
  assert.equal(readPhoto(b64(exif(99, true), SOF(10, 10)))?.orientation, 1);
});

test('the header is enough: a long file is cut anywhere', () => {
  const long = b64(exif(8, false), SOF(3024, 4032), new Array(600_000).fill(7));
  assert.deepEqual(readPhoto(long), { width: 3024, height: 4032, orientation: 8 });
});

test('not a JPEG, or a broken one, is null and never throws', () => {
  for (const v of ['', 'x', '!!!!', 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1Pe', b64(), b64([0xff, 0xe1, 0, 0]), b64([0xff, 0xe1, 0xff, 0xff, 1]), b64([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])]) {
    assert.equal(readPhoto(v), null, v);
  }
});

test('only a turned photo gets a hint', () => {
  assert.equal(orientationHint(1), '');
  assert.match(orientationHint(6), /90 degrees clockwise/);
  assert.match(orientationHint(8), /counterclockwise/);
  assert.match(orientationHint(3), /180/);
});
