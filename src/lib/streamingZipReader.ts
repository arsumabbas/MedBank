/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Streaming ZIP / ZIP64 reader backed directly by `File.slice()`.
 *
 * Designed for multi-gigabyte Anki `.apkg` packages (5–6 GB+):
 *  - Never loads the whole archive into RAM.
 *  - Reads only the End of Central Directory (EOCD / ZIP64 EOCD) and the Central Directory.
 *  - Extracts individual entries on demand via STORE (`Blob.slice`) or native
 *    `DecompressionStream('deflate-raw')` streaming decompression.
 */

export interface ZipEntry {
  name: string;
  compressionMethod: number; // 0 = STORE, 8 = DEFLATE
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  isDirectory: boolean;
}

const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_EOCD = 0x06064b50;
const SIG_ZIP64_EOCD_LOCATOR = 0x07064b50;
const SIG_CENTRAL_FILE_HEADER = 0x02014b50;
const SIG_LOCAL_FILE_HEADER = 0x04034b50;

const MAX_UINT16 = 0xffff;
const MAX_UINT32 = 0xffffffff;
const MAX_EOCD_SEARCH = 65535 + 22; // max comment length + fixed EOCD size

const textDecoderUtf8 = new TextDecoder('utf-8');

function toSafeNumber(value: bigint): number {
  const num = Number(value);
  if (!Number.isSafeInteger(num) || num < 0) {
    throw new Error('Archive offset or size exceeds safe browser integer range.');
  }
  return num;
}

async function readSlice(file: File, start: number, length: number): Promise<ArrayBuffer> {
  if (start < 0 || length < 0 || start + length > file.size) {
    throw new Error('Unexpected end of .apkg archive while reading ZIP metadata.');
  }
  return file.slice(start, start + length).arrayBuffer();
}

export class StreamingZipReader {
  private readonly file: File;
  private entriesByName = new Map<string, ZipEntry>();
  private opened = false;

  constructor(file: File) {
    this.file = file;
  }

  get fileSize(): number {
    return this.file.size;
  }

  get entryCount(): number {
    return this.entriesByName.size;
  }

  async open(): Promise<void> {
    if (this.opened) return;
    if (this.file.size < 22) {
      throw new Error('Invalid .apkg file: file is too small to be a ZIP archive.');
    }

    // Quick ZIP magic check on first 4 bytes
    const head = new Uint8Array(await readSlice(this.file, 0, Math.min(4, this.file.size)));
    if (
      head[0] !== 0x50 ||
      head[1] !== 0x4b ||
      (head[2] !== 0x03 && head[2] !== 0x05 && head[2] !== 0x07)
    ) {
      throw new Error('Invalid .apkg file. Expected a valid Anki ZIP package (.apkg).');
    }

    const tailLen = Math.min(MAX_EOCD_SEARCH, this.file.size);
    const tailStart = this.file.size - tailLen;
    const tailBuf = await readSlice(this.file, tailStart, tailLen);
    const tailView = new DataView(tailBuf);

    // Scan backwards for EOCD signature
    let eocdPos = -1;
    for (let i = tailBuf.byteLength - 22; i >= 0; i--) {
      if (tailView.getUint32(i, true) === SIG_EOCD) {
        const commentLen = tailView.getUint16(i + 20, true);
        if (i + 22 + commentLen <= tailBuf.byteLength) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos === -1) {
      throw new Error('Could not find ZIP End of Central Directory inside this .apkg file.');
    }

    let totalEntries = tailView.getUint16(eocdPos + 10, true);
    let cdSize = tailView.getUint32(eocdPos + 12, true);
    let cdOffset = tailView.getUint32(eocdPos + 16, true);

    // Handle ZIP64 (mandatory for 5–6 GB+ archives!)
    const needsZip64 =
      totalEntries === MAX_UINT16 ||
      cdSize === MAX_UINT32 ||
      cdOffset === MAX_UINT32;

    if (needsZip64) {
      const locatorAbsOffset = tailStart + eocdPos - 20;
      if (locatorAbsOffset < 0) {
        throw new Error('Invalid ZIP64 archive: missing ZIP64 locator.');
      }
      const locBuf = await readSlice(this.file, locatorAbsOffset, 20);
      const locView = new DataView(locBuf);
      if (locView.getUint32(0, true) !== SIG_ZIP64_EOCD_LOCATOR) {
        throw new Error('Invalid ZIP64 archive: bad ZIP64 EOCD locator signature.');
      }
      const zip64EocdOffset = toSafeNumber(locView.getBigUint64(8, true));
      const z64Buf = await readSlice(this.file, zip64EocdOffset, 56);
      const z64View = new DataView(z64Buf);
      if (z64View.getUint32(0, true) !== SIG_ZIP64_EOCD) {
        throw new Error('Invalid ZIP64 archive: bad ZIP64 EOCD signature.');
      }
      totalEntries = toSafeNumber(z64View.getBigUint64(32, true));
      cdSize = toSafeNumber(z64View.getBigUint64(40, true));
      cdOffset = toSafeNumber(z64View.getBigUint64(48, true));
    }

    if (cdOffset + cdSize > this.file.size) {
      throw new Error('Corrupted .apkg archive: Central Directory extends past end of file.');
    }

    // Read Central Directory in slices (typically a few MB even for 100k media files)
    const CD_CHUNK = 8 * 1024 * 1024;
    let offset = 0;
    let cdBuf = new Uint8Array(0);
    let bufBaseOffset = 0;

    const ensureBytes = async (needed: number): Promise<boolean> => {
      if (offset + needed <= cdBuf.byteLength) return true;
      const absolutePos = bufBaseOffset + offset;
      const remaining = cdOffset + cdSize - absolutePos;
      if (remaining < needed) return false;
      const toRead = Math.min(Math.max(CD_CHUNK, needed), remaining);
      const slice = await readSlice(this.file, absolutePos, toRead);
      cdBuf = new Uint8Array(slice);
      bufBaseOffset = absolutePos;
      offset = 0;
      return cdBuf.byteLength >= needed;
    };

    const readU16 = (pos: number) => cdBuf[pos] | (cdBuf[pos + 1] << 8);
    const readU32 = (pos: number) =>
      (cdBuf[pos] |
        (cdBuf[pos + 1] << 8) |
        (cdBuf[pos + 2] << 16) |
        (cdBuf[pos + 3] << 24)) >>>
      0;

    const getView = () => new DataView(cdBuf.buffer, cdBuf.byteOffset, cdBuf.byteLength);

    let parsedCount = 0;
    let absCursor = cdOffset;
    const cdEnd = cdOffset + cdSize;

    while (absCursor < cdEnd && parsedCount < totalEntries) {
      offset = absCursor - bufBaseOffset;
      if (offset < 0 || offset + 46 > cdBuf.byteLength) {
        const remaining = cdEnd - absCursor;
        if (remaining < 46) break;
        const toRead = Math.min(CD_CHUNK, remaining);
        const slice = await readSlice(this.file, absCursor, toRead);
        cdBuf = new Uint8Array(slice);
        bufBaseOffset = absCursor;
        offset = 0;
      }

      if (readU32(offset) !== SIG_CENTRAL_FILE_HEADER) {
        throw new Error('Corrupted .apkg archive: unexpected Central Directory entry header.');
      }

      const compressionMethod = readU16(offset + 10);
      let compressedSize = readU32(offset + 20);
      let uncompressedSize = readU32(offset + 24);
      const nameLen = readU16(offset + 28);
      const extraLen = readU16(offset + 30);
      const commentLen = readU16(offset + 32);
      let localHeaderOffset = readU32(offset + 42);
      const totalRecordLen = 46 + nameLen + extraLen + commentLen;

      if (offset + totalRecordLen > cdBuf.byteLength) {
        const ok = await ensureBytes(totalRecordLen);
        if (!ok) {
          throw new Error('Corrupted .apkg archive: truncated Central Directory entry.');
        }
        bufBaseOffset = absCursor;
      }

      const nameBytes = cdBuf.subarray(offset + 46, offset + 46 + nameLen);
      const name = textDecoderUtf8.decode(nameBytes);

      // Parse ZIP64 extended information extra field if needed
      if (
        extraLen > 0 &&
        (compressedSize === MAX_UINT32 ||
          uncompressedSize === MAX_UINT32 ||
          localHeaderOffset === MAX_UINT32)
      ) {
        const view = getView();
        let exPos = offset + 46 + nameLen;
        const exEnd = exPos + extraLen;
        while (exPos + 4 <= exEnd) {
          const headerId = view.getUint16(exPos, true);
          const dataSize = view.getUint16(exPos + 2, true);
          exPos += 4;
          if (headerId === 0x0001) {
            let fieldPos = exPos;
            if (uncompressedSize === MAX_UINT32 && fieldPos + 8 <= exPos + dataSize) {
              uncompressedSize = toSafeNumber(view.getBigUint64(fieldPos, true));
              fieldPos += 8;
            }
            if (compressedSize === MAX_UINT32 && fieldPos + 8 <= exPos + dataSize) {
              compressedSize = toSafeNumber(view.getBigUint64(fieldPos, true));
              fieldPos += 8;
            }
            if (localHeaderOffset === MAX_UINT32 && fieldPos + 8 <= exPos + dataSize) {
              localHeaderOffset = toSafeNumber(view.getBigUint64(fieldPos, true));
            }
            break;
          }
          exPos += dataSize;
        }
      }

      this.entriesByName.set(name, {
        name,
        compressionMethod,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
        isDirectory: name.endsWith('/'),
      });

      absCursor += totalRecordLen;
      parsedCount++;
    }

    this.opened = true;
  }

  getEntry(name: string): ZipEntry | undefined {
    return this.entriesByName.get(name);
  }

  hasEntry(name: string): boolean {
    return this.entriesByName.has(name);
  }

  listEntries(): ZipEntry[] {
    return Array.from(this.entriesByName.values());
  }

  /**
   * Returns a Blob containing the uncompressed contents of a single ZIP entry
   * without buffering the surrounding multi-GB archive in memory.
   */
  async readEntryBlob(entry: ZipEntry, mimeType = 'application/octet-stream'): Promise<Blob> {
    if (!this.opened) await this.open();

    // Read local file header (30 bytes) to find exact data offset
    const lfhBuf = await readSlice(this.file, entry.localHeaderOffset, 30);
    const lfhView = new DataView(lfhBuf);
    if (lfhView.getUint32(0, true) !== SIG_LOCAL_FILE_HEADER) {
      throw new Error(`Corrupted local header for ZIP entry "${entry.name}".`);
    }
    const localNameLen = lfhView.getUint16(26, true);
    const localExtraLen = lfhView.getUint16(28, true);
    const dataOffset = entry.localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = this.file.slice(dataOffset, dataOffset + entry.compressedSize);

    if (entry.compressionMethod === 0) {
      // Stored uncompressed — zero-copy Blob slice!
      return mimeType && rawSlice.type !== mimeType
        ? rawSlice.slice(0, rawSlice.size, mimeType)
        : rawSlice;
    }

    if (entry.compressionMethod === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error(
          'Your browser does not support streaming DEFLATE decompression (DecompressionStream). Please use a modern version of Chrome, Edge, Firefox, or Safari.'
        );
      }
      const decompressedStream = rawSlice
        .stream()
        .pipeThrough(new DecompressionStream('deflate-raw'));
      const resp = new Response(decompressedStream, {
        headers: { 'Content-Type': mimeType },
      });
      return resp.blob();
    }

    throw new Error(
      `Unsupported ZIP compression method (${entry.compressionMethod}) for entry "${entry.name}".`
    );
  }

  async readEntryText(entry: ZipEntry): Promise<string> {
    const blob = await this.readEntryBlob(entry, 'text/plain');
    return blob.text();
  }

  async readEntryUint8Array(entry: ZipEntry): Promise<Uint8Array> {
    const blob = await this.readEntryBlob(entry, 'application/octet-stream');
    const ab = await blob.arrayBuffer();
    return new Uint8Array(ab);
  }
}
