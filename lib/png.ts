// Reads and writes PNG files without a canvas. Some browsers change the colors a little when a page reads a canvas, against tracking, and a sprite's few flat colors must stay exact.
import type { Pixels } from "./sticker";

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const through = (bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream) => new Blob([bytes]).stream().pipeThrough(stream);

/** All that comes from a stream. More than `most` bytes are an error, as soon as they come. */
export async function whole(stream: ReadableStream<Uint8Array>, most = Infinity) {
  const [reader, parts] = [stream.getReader(), [] as Uint8Array[]];
  for (let size = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) return joined(parts);
    parts.push(value);
    if ((size += value.length) <= most) continue;
    reader.cancel().catch(() => {});
    throw new Error("more than there should be");
  }
}

/** The pixels of a PNG in RGB or RGBA with 8 bits for each value, or with a palette, which the cleanup gives a sprite of few colors. The site makes no other kind, so anything else is an error, and so is one with a side longer than `longest`. */
export async function decode(file: Uint8Array, longest = Infinity): Promise<Pixels> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (SIGNATURE.some((byte, i) => file[i] !== byte)) throw new Error("not a PNG");
  const [width, height] = [view.getUint32(16), view.getUint32(20)];
  const [bits, kind] = [file[24], file[25]];
  const values = { 2: 3, 3: 1, 6: 4 }[kind];
  if (!values || bits > 8 || (bits < 8 && kind !== 3) || file[28]) throw new Error("a kind of PNG that the site doesn't make");

  if (Math.max(width, height) > longest) throw new Error("too large");
  const long = Math.ceil((width * values * bits) / 8);

  const chunks = { PLTE: [], tRNS: [], IDAT: [] } as Record<string, Uint8Array[]>;
  for (let at = 8; at + 12 <= file.length; at += 12 + view.getUint32(at)) chunks[String.fromCharCode(...file.subarray(at + 4, at + 8))]?.push(file.subarray(at + 8, at + 8 + view.getUint32(at)));
  const [palette, clear] = [joined(chunks.PLTE), joined(chunks.tRNS)];
  const raw = await whole(through(joined(chunks.IDAT), new DecompressionStream("deflate")), height * (long + 1));

  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  let above = new Uint8Array(long);
  for (let y = 0; y < height; y++) {
    const start = y * (long + 1);
    const row = raw.subarray(start + 1, start + 1 + long);
    for (let i = 0; i < long; i++) {
      const [left, up, corner] = [row[i - values] ?? 0, above[i], above[i - values] ?? 0];
      row[i] += [0, left, up, (left + up) >> 1, nearest(left, up, corner)][raw[start]];
    }
    for (let x = 0; x < width; x++) {
      const to = (y * width + x) * 4;
      if (kind !== 3) {
        data.set(row.subarray(x * values, (x + 1) * values), to);
        continue;
      }
      const color = (row[(x * bits) >> 3] >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1);
      data.set(palette.subarray(color * 3, color * 3 + 3), to);
      data[to + 3] = clear[color] ?? 255;
    }
    above = row;
  }
  return { width, height, data };
}

/** The PNG format's own guess at a value from its three neighbors. */
function nearest(left: number, up: number, corner: number) {
  const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
  return a <= b && a <= c ? left : b <= c ? up : corner;
}

export async function encode({ width, height, data }: Pixels): Promise<Uint8Array<ArrayBuffer>> {
  const long = width * 4;
  const raw = new Uint8Array(height * (long + 1));
  for (let y = 0, to = 0; y < height; y++) {
    raw[to++] = 2; // each row as its difference from the one above, which is nothing for most rows of large pixels
    for (let from = y * long, end = from + long; from < end; from++) raw[to++] = data[from] - (y ? data[from - long] : 0);
  }
  const head = new Uint8Array(13);
  new DataView(head.buffer).setUint32(0, width);
  new DataView(head.buffer).setUint32(4, height);
  head.set([8, 6], 8);
  return joined([Uint8Array.from(SIGNATURE), chunk("IHDR", head), chunk("IDAT", await whole(through(raw, new CompressionStream("deflate")))), chunk("IEND", new Uint8Array())]);
}

function chunk(name: string, content: Uint8Array) {
  const bytes = joined([new Uint8Array(4), new TextEncoder().encode(name), content, new Uint8Array(4)]);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, content.length);
  view.setUint32(bytes.length - 4, checksum(bytes.subarray(4, -4)));
  return bytes;
}

const SUMS = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function checksum(bytes: Uint8Array) {
  let sum = 0xffffffff;
  for (const byte of bytes) sum = SUMS[(sum ^ byte) & 255] ^ (sum >>> 8);
  return ~sum >>> 0;
}

function joined(parts: Uint8Array[]) {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
