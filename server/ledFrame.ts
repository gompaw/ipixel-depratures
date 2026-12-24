import zlib from 'zlib';
import type { DepartureItem } from './transit.ts';
import { draw4x6Clipped, measure4x6 } from '../src/lib/font4x6.ts';
import { getTransitDisplayParts } from '../src/lib/transitDisplay.ts';

type Rgb = [number, number, number];

const DEFAULT_COLORS: LedColorScheme = {
  bgColor: '#000000',
  lineColor: '#FFAA00',
  destColor: '#FFFFFF',
  carrierColor: '#00D4FF',
  liveColor: '#00FF88',
  schedColor: '#FFCC44',
  delayColor: '#FF5555',
};

const DOT_ACTIVE_RGB: Rgb = [0, 229, 255];
const DOT_IDLE_RGB: Rgb = [51, 85, 102];

export interface LedColorScheme {
  bgColor: string;
  lineColor: string;
  destColor: string;
  carrierColor: string;
  liveColor: string;
  schedColor: string;
  delayColor: string;
}

const HEX_6_RE = /^#?([0-9a-fA-F]{6})$/;

export function normalizeHexColor(raw: unknown, fallback: string): string {
  const m = HEX_6_RE.exec(String(raw ?? '').trim());
  return m ? `#${m[1].toUpperCase()}` : fallback;
}

function hexToRgb(hex: string): Rgb {
  const clean = normalizeHexColor(hex, '#000000').slice(1);
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function buildPalette(colors?: Partial<LedColorScheme>): Rgb[] {
  return [
    hexToRgb(colors?.bgColor ?? DEFAULT_COLORS.bgColor),
    hexToRgb(colors?.lineColor ?? DEFAULT_COLORS.lineColor),
    hexToRgb(colors?.destColor ?? DEFAULT_COLORS.destColor),
    hexToRgb(colors?.liveColor ?? DEFAULT_COLORS.liveColor),
    hexToRgb(colors?.schedColor ?? DEFAULT_COLORS.schedColor),
    hexToRgb(colors?.delayColor ?? DEFAULT_COLORS.delayColor),
    DOT_ACTIVE_RGB,
    DOT_IDLE_RGB,
    hexToRgb(colors?.carrierColor ?? DEFAULT_COLORS.carrierColor),
  ];
}

const IDX_BG = 0;
const IDX_LINE = 1;
const IDX_DEST = 2;
const IDX_LIVE = 3;
const IDX_SCHED = 4;
const IDX_DELAY = 5;
const IDX_DOT_ACTIVE = 6;
const IDX_DOT_IDLE = 7;
const IDX_CARRIER = 8;

// Tablica CRC32 zgodna ze specyfikacją PNG i protokołem iPixel Color
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

export function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function scaledPalette(brightness: number, colors?: Partial<LedColorScheme>): Rgb[] {
  return buildPalette(colors).map(([r, g, b]) => [
    Math.round(r * brightness),
    Math.round(g * brightness),
    Math.round(b * brightness),
  ]);
}

function indexedToRgb(indexed: Uint8Array, palette: Rgb[]): Uint8ClampedArray {
  const rgb = new Uint8ClampedArray(indexed.length * 3);
  for (let i = 0; i < indexed.length; i++) {
    const color = palette[indexed[i]] ?? palette[0];
    const o = i * 3;
    rgb[o] = color[0];
    rgb[o + 1] = color[1];
    rgb[o + 2] = color[2];
  }
  return rgb;
}

function encodeRgbPng(rgb: Uint8ClampedArray, width: number, height: number): Buffer {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const dstStart = y * (stride + 1);
    raw[dstStart] = 0; // filter None
    const srcStart = y * stride;
    for (let x = 0; x < stride; x++) {
      raw[dstStart + 1 + x] = rgb[srcStart + x];
    }
  }

  const idatData = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idatData),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ==============================================================================
// Encoder GIF89a (LZW, paleta 8 kolorów) — bez zewnętrznych zależności
// ==============================================================================
function lzwEncodeGif(indices: Uint8Array, minCodeSize: number): Buffer {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const outBytes: number[] = [];

  let bitBuf = 0;
  let bitCount = 0;
  const emit = (code: number, width: number) => {
    bitBuf |= code << bitCount;
    bitCount += width;
    while (bitCount >= 8) {
      outBytes.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map<number, number>();

  const resetDict = () => {
    dict = new Map<number, number>();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  emit(clearCode, codeSize);

  if (indices.length > 0) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const hit = dict.get(key);
      if (hit !== undefined) {
        prefix = hit;
      } else {
        emit(prefix, codeSize);
        if (nextCode < 4096) {
          dict.set(key, nextCode);
          if (nextCode === (1 << codeSize) && codeSize < 12) {
            codeSize += 1;
          }
          nextCode += 1;
        } else {
          emit(clearCode, codeSize);
          resetDict();
        }
        prefix = k;
      }
    }
    emit(prefix, codeSize);
  }

  emit(eoiCode, codeSize);
  if (bitCount > 0) {
    outBytes.push(bitBuf & 0xff);
  }

  // Podział na podbloki GIF (max 255 bajtów każdy)
  const chunks: Buffer[] = [];
  for (let i = 0; i < outBytes.length; i += 255) {
    const slice = outBytes.slice(i, i + 255);
    chunks.push(Buffer.from([slice.length, ...slice]));
  }
  chunks.push(Buffer.from([0x00]));
  return Buffer.concat(chunks);
}

function encodeIndexedGif(
  frames: Uint8Array[],
  width: number,
  height: number,
  palette: Rgb[],
  frameMs: number,
): Buffer {
  const minCodeSize = 4; // 16 kolorów (2^4) — mieści m.in. osobny kolor przewoźnika PKP
  const delayCs = Math.max(2, Math.min(6000, Math.round(frameMs / 10)));

  const parts: Buffer[] = [];

  // Nagłówek GIF89a
  parts.push(Buffer.from('GIF89a', 'ascii'));

  // Logical Screen Descriptor
  const lsd = Buffer.alloc(7);
  lsd.writeUInt16LE(width, 0);
  lsd.writeUInt16LE(height, 2);
  // Global Color Table Flag (1) | Color Res (011 -> 4 bit) | Sort (0) | Size (011 -> 16 kolorów)
  lsd[4] = 0b10110011;
  lsd[5] = 0; // bg index
  lsd[6] = 0; // aspect ratio
  parts.push(lsd);

  // Global Color Table (16 * 3 = 48 bajtów)
  const gct = Buffer.alloc(16 * 3);
  for (let i = 0; i < 16; i++) {
    const c = palette[i] ?? [0, 0, 0];
    gct[i * 3] = c[0];
    gct[i * 3 + 1] = c[1];
    gct[i * 3 + 2] = c[2];
  }
  parts.push(gct);

  // Netscape 2.0 Application Extension (nieskończona pętla)
  if (frames.length > 1) {
    parts.push(
      Buffer.from([
        0x21, 0xff, 0x0b,
        0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
        0x03, 0x01,
        0x00, 0x00, // loop count = 0 (infinite)
        0x00,
      ]),
    );
  }

  for (const frame of frames) {
    // Graphic Control Extension (disposal = 1 -> brak migotania przy pełnej klatce)
    const gce = Buffer.alloc(8);
    gce[0] = 0x21;
    gce[1] = 0xf9;
    gce[2] = 0x04;
    gce[3] = 0x04; // disposal 1
    gce.writeUInt16LE(delayCs, 4);
    gce[6] = 0x00;
    gce[7] = 0x00;
    parts.push(gce);

    // Image Descriptor
    const desc = Buffer.alloc(10);
    desc[0] = 0x2c;
    desc.writeUInt16LE(0, 1);
    desc.writeUInt16LE(0, 3);
    desc.writeUInt16LE(width, 5);
    desc.writeUInt16LE(height, 7);
    desc[9] = 0x00;
    parts.push(desc);

    // LZW Image Data
    parts.push(Buffer.from([minCodeSize]));
    parts.push(lzwEncodeGif(frame, minCodeSize));
  }

  // Trailer
  parts.push(Buffer.from([0x3b]));
  return Buffer.concat(parts);
}

// ==============================================================================
// Układ 2-liniowej tablicy odjazdów (zgodny 1:1 z render_transit_board_frames)
// ==============================================================================
interface RowLayout {
  y: number;
  lineStr: string;
  etaStr: string;
  etaIdx: number;
  carrier: string;
  carrierW: number;
  dest: string;
  etaX: number;
  destX: number;
  maxDestW: number;
  overflow: number;
}

function etaPaletteIdx(dep: DepartureItem): number {
  if (dep.isLive && dep.delaySec >= 180) return IDX_DELAY;
  return dep.isLive ? IDX_LIVE : IDX_SCHED;
}

function formatLedEta(eta: string): string {
  const s = (eta || '').trim();
  if (/m$/i.test(s)) return `${s.slice(0, -1)}'`;
  return s.slice(0, 5);
}

function buildPageLayout(rows: DepartureItem[], width: number, height: number): {
  layouts: RowLayout[];
  maxOverflow: number;
} {
  const yPositions = height >= 16 ? [1, 8] : [0, Math.max(6, Math.floor(height / 2))];
  let maxOverflow = 0;
  const layouts: RowLayout[] = rows.map((row, idx) => {
    const y = yPositions[idx] ?? yPositions[yPositions.length - 1];
    const parts = getTransitDisplayParts(row);
    const lineStr = parts.leftLabel;
    const carrier = parts.carrier.toUpperCase();
    const etaStr = formatLedEta(row.eta);
    const lw = measure4x6(lineStr);
    const ew = measure4x6(etaStr);
    const etaX = Math.max(lw + 2, width - ew);
    const destX = lw + 2;
    const maxDestW = Math.max(0, etaX - destX - 1);
    const dest = parts.dest.toUpperCase();
    const carrierPrefix = carrier && dest ? `${carrier} ` : carrier;
    const carrierW = carrierPrefix ? measure4x6(carrierPrefix) : 0;
    const destW = dest ? measure4x6(dest) : 0;
    const totalRelW = carrierW + destW;
    const overflow = maxDestW > 0 ? Math.max(0, totalRelW - maxDestW) : 0;
    if (overflow > maxOverflow) maxOverflow = overflow;
    return {
      y,
      lineStr,
      etaStr,
      etaIdx: etaPaletteIdx(row),
      carrier,
      carrierW: carrierPrefix ? measure4x6(carrier) + 2 : 0,
      dest,
      etaX,
      destX,
      maxDestW,
      overflow,
    };
  });
  return { layouts, maxOverflow };
}

function draw4x6Indexed(
  target: Uint8Array,
  width: number,
  height: number,
  startX: number,
  startY: number,
  text: string,
  colorIdx: number,
  clipLeft = 0,
  clipRight = width,
): void {
  // Wykorzystujemy istniejące draw4x6Clipped na buforze pomocniczym RGB (tylko kanał R = indeks koloru)
  const tmp = new Uint8ClampedArray(width * height * 3);
  draw4x6Clipped(tmp, width, height, startX, startY, text, [colorIdx, 0, 0], clipLeft, clipRight);
  for (let i = 0; i < target.length; i++) {
    const val = tmp[i * 3];
    if (val !== 0) target[i] = val;
  }
}

function paintIndexedFrame(
  layouts: RowLayout[],
  width: number,
  height: number,
  page: number,
  pageCount: number,
  offset: number,
): Uint8Array {
  const buf = new Uint8Array(width * height);
  buf.fill(IDX_BG);

  if (layouts.length === 0) {
    draw4x6Indexed(buf, width, height, 0, height >= 16 ? 1 : 0, '--', IDX_LINE);
    draw4x6Indexed(buf, width, height, 12, height >= 16 ? 1 : 0, 'BRAK', IDX_DEST);
    return buf;
  }

  for (const row of layouts) {
    draw4x6Indexed(buf, width, height, 0, row.y, row.lineStr, IDX_LINE);
    draw4x6Indexed(buf, width, height, row.etaX, row.y, row.etaStr, row.etaIdx);
    if ((row.carrier || row.dest) && row.maxDestW > 0) {
      const rowOff = row.overflow > 0 ? Math.max(0, Math.min(offset, row.overflow)) : 0;
      const clipRight = row.destX + row.maxDestW;
      let cursorX = row.destX - rowOff;
      if (row.carrier) {
        draw4x6Indexed(buf, width, height, cursorX, row.y, row.carrier, IDX_CARRIER, row.destX, clipRight);
        cursorX += measure4x6(row.carrier) + 2;
      }
      if (row.dest) {
        draw4x6Indexed(buf, width, height, cursorX, row.y, row.dest, IDX_DEST, row.destX, clipRight);
      }
    }
  }

  if (pageCount > 1) {
    const n = Math.min(pageCount, Math.max(1, Math.floor((width + 1) / 2)));
    const totalW = n * 2 - 1;
    const startX = Math.max(0, Math.floor((width - totalW) / 2));
    const py = height - 1;
    for (let i = 0; i < n; i++) {
      const px = startX + i * 2;
      if (px < 0 || px >= width) continue;
      buf[py * width + px] = i === page % n ? IDX_DOT_ACTIVE : IDX_DOT_IDLE;
    }
  }

  return buf;
}

function computeScrollOffsets(maxOverflow: number, maxFrames: number): number[] {
  const travel = maxOverflow;
  let step = 1;
  while (Math.floor(travel / step) + 12 > maxFrames && step < 6) {
    step += 1;
  }
  const offsets: number[] = [];
  for (let x = 0; x <= travel; x += step) {
    offsets.push(x);
  }
  if (offsets.length === 0) offsets.push(0);
  if (offsets[offsets.length - 1] !== travel) offsets.push(travel);

  // Pauza na początku i końcu, jak w render_transit_board_frames
  const hold = Math.max(4, Math.floor(offsets.length / 5));
  const seq: number[] = [];
  for (let i = 0; i < hold; i++) seq.push(offsets[0]);
  for (const x of offsets) seq.push(x);
  for (let i = 0; i < hold; i++) seq.push(offsets[offsets.length - 1]);
  return seq.slice(0, Math.max(2, maxFrames));
}

export interface LedRenderOptions {
  departures: DepartureItem[];
  width?: number;
  height?: number;
  page?: number;
  brightness?: number;
  maxPages?: number;
  scroll?: boolean;
  frameMs?: number;
  maxFrames?: number;
  offset?: number;
  colors?: Partial<LedColorScheme>;
}

export interface RenderedLedFrame {
  png: Buffer;
  page: number;
  pageCount: number;
  departuresCount: number;
  width: number;
  height: number;
  maxOverflow: number;
}

export interface RenderedLedMedia {
  data: Buffer;
  format: 'png' | 'gif';
  mimeType: 'image/png' | 'image/gif';
  frameCount: number;
  frameMs: number;
  durationMs: number;
  page: number;
  pageCount: number;
  departuresCount: number;
  width: number;
  height: number;
  maxOverflow: number;
}

function prepareScene(options: LedRenderOptions) {
  const width = Math.max(16, Math.min(128, Math.floor(options.width ?? 64)));
  const height = Math.max(8, Math.min(32, Math.floor(options.height ?? 16)));
  const brightness = Math.max(0.05, Math.min(1, (options.brightness ?? 100) / 100));
  const maxPages = Math.max(1, Math.min(8, Math.floor(options.maxPages ?? 4)));
  const frameMs = Math.max(60, Math.min(500, Math.floor(options.frameMs ?? 160)));
  const maxFrames = Math.max(4, Math.min(60, Math.floor(options.maxFrames ?? 36)));

  const capped = options.departures.slice(0, maxPages * 2);
  const pageCount = Math.max(1, Math.ceil(capped.length / 2));
  const page = ((Math.floor(options.page ?? 0) % pageCount) + pageCount) % pageCount;
  const rows = capped.slice(page * 2, page * 2 + 2);
  const { layouts, maxOverflow } = buildPageLayout(rows, width, height);
  const palette = scaledPalette(brightness, options.colors);

  return { width, height, palette, page, pageCount, departuresCount: capped.length, layouts, maxOverflow, frameMs, maxFrames };
}

export function renderDepartureLedPng(options: LedRenderOptions): RenderedLedFrame {
  const scene = prepareScene(options);
  const offset = Math.max(0, Math.floor(options.offset ?? 0));
  const indexed = paintIndexedFrame(scene.layouts, scene.width, scene.height, scene.page, scene.pageCount, offset);
  const rgb = indexedToRgb(indexed, scene.palette);

  return {
    png: encodeRgbPng(rgb, scene.width, scene.height),
    page: scene.page,
    pageCount: scene.pageCount,
    departuresCount: scene.departuresCount,
    width: scene.width,
    height: scene.height,
    maxOverflow: scene.maxOverflow,
  };
}

export function renderDepartureLedMedia(
  options: LedRenderOptions,
  forceFormat?: 'png' | 'gif',
): RenderedLedMedia {
  const scene = prepareScene(options);
  const wantsScroll = options.scroll !== false && scene.maxOverflow > 2;
  const useGif = forceFormat === 'gif' || (forceFormat !== 'png' && wantsScroll);

  if (!useGif) {
    const offset = Math.max(0, Math.floor(options.offset ?? 0));
    const indexed = paintIndexedFrame(scene.layouts, scene.width, scene.height, scene.page, scene.pageCount, offset);
    const rgb = indexedToRgb(indexed, scene.palette);
    return {
      data: encodeRgbPng(rgb, scene.width, scene.height),
      format: 'png',
      mimeType: 'image/png',
      frameCount: 1,
      frameMs: 0,
      durationMs: 0,
      page: scene.page,
      pageCount: scene.pageCount,
      departuresCount: scene.departuresCount,
      width: scene.width,
      height: scene.height,
      maxOverflow: scene.maxOverflow,
    };
  }

  const offsets = wantsScroll ? computeScrollOffsets(scene.maxOverflow, scene.maxFrames) : [0];
  let frames = offsets.map((ox) =>
    paintIndexedFrame(scene.layouts, scene.width, scene.height, scene.page, scene.pageCount, ox),
  );
  let gif = encodeIndexedGif(frames, scene.width, scene.height, scene.palette, scene.frameMs);

  // Bezpiecznik: iPixel Color przyjmuje pojedynczą ramkę do 12 KB bez dzielenia na segmenty
  while (gif.length > 11800 && frames.length > 4) {
    frames = frames.filter((_, idx) => idx % 2 === 0 || idx === frames.length - 1);
    gif = encodeIndexedGif(frames, scene.width, scene.height, scene.palette, scene.frameMs);
  }

  return {
    data: gif,
    format: 'gif',
    mimeType: 'image/gif',
    frameCount: frames.length,
    frameMs: scene.frameMs,
    durationMs: frames.length * scene.frameMs,
    page: scene.page,
    pageCount: scene.pageCount,
    departuresCount: scene.departuresCount,
    width: scene.width,
    height: scene.height,
    maxOverflow: scene.maxOverflow,
  };
}

/**
 * Pakuje surowy obraz PNG w ramkę binarną protokołu iPixel Color BLE (opcode 0x0002).
 */
export function buildIPixelPngPacket(pngData: Buffer, bufferSlot = 0): Buffer {
  const header = Buffer.alloc(15);
  const totalLen = 15 + pngData.length;
  const checksum = crc32(pngData);

  header.writeUInt16LE(totalLen, 0);
  header.writeUInt16LE(0x0002, 2);
  header[4] = 0x00;
  header.writeUInt32LE(pngData.length, 5);
  header.writeUInt32LE(checksum, 9);
  header[13] = 0x00;
  header[14] = bufferSlot & 0xff;

  return Buffer.concat([header, pngData]);
}

/**
 * Pakuje animowany GIF w ramkę binarną protokołu iPixel Color BLE (opcode 0x0003).
 */
export function buildIPixelGifPacket(gifData: Buffer, bufferSlot = 0): Buffer {
  const header = Buffer.alloc(15);
  const totalLen = 15 + gifData.length;
  const checksum = crc32(gifData);

  header.writeUInt16LE(totalLen, 0);
  header.writeUInt16LE(0x0003, 2);
  header[4] = 0x00; // pojedynczy pakiet (< 12 KB)
  header.writeUInt32LE(gifData.length, 5);
  header.writeUInt32LE(checksum, 9);
  header[13] = 0x02; // znacznik animacji GIF w protokole iPixel Color
  header[14] = bufferSlot & 0xff;

  return Buffer.concat([header, gifData]);
}

export function buildIPixelMediaPacket(media: RenderedLedMedia, bufferSlot = 0): Buffer {
  return media.format === 'gif'
    ? buildIPixelGifPacket(media.data, bufferSlot)
    : buildIPixelPngPacket(media.data, bufferSlot);
}
