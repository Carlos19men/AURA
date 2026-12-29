import { inflateRawSync } from 'node:zlib';
import { InternalXlsxParseError, type ZipArchive } from './xlsx-errors.js';
import {
  ENCRYPTED_PACKAGE_UTF16LE,
  ENCRYPTION_INFO_UTF16LE,
  OLE2_MAGIC,
  XlsxParserErrorCode,
  XlsxParserErrorMessage,
  XlsxParserLimits,
  XlsxParserMessageBuilder,
} from './xlsx-parser.constants.js';

const CRC32_TABLE = buildCrc32Table();

/** Parses and validates a non-encrypted, non-ZIP64 XLSX ZIP archive in memory. */
export function parseZipArchive(
  buffer: Buffer,
  maxUncompressedBytes: number,
): ZipArchive {
  if (buffer.length === 0) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.EMPTY_CONTENT,
    );
  }

  assertNotOle2Workbook(buffer);

  if (buffer.length < XlsxParserLimits.ZIP_MIN_EOCD_LENGTH) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.TRUNCATED_ARCHIVE,
    );
  }

  const eocdOffset = findZipEocdOffset(buffer);
  if (eocdOffset === -1) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.MISSING_EOCD,
    );
  }

  const diskNumber = buffer.readUInt16LE(eocdOffset + 4);
  const cdDiskNumber = buffer.readUInt16LE(eocdOffset + 6);
  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (
    diskNumber !== 0 ||
    cdDiskNumber !== 0 ||
    totalEntries === XlsxParserLimits.ZIP64_SENTINEL_16 ||
    cdSize === XlsxParserLimits.ZIP64_SENTINEL_32 ||
    cdOffset === XlsxParserLimits.ZIP64_SENTINEL_32
  ) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.ZIP64_UNSUPPORTED,
    );
  }

  if (totalEntries === 0) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.NO_ZIP_ENTRIES,
    );
  }

  if (totalEntries > XlsxParserLimits.MAX_ZIP_ENTRIES) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.entryCountExceeded(totalEntries),
    );
  }

  if (cdOffset + cdSize > eocdOffset) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.CORRUPT_CD_BOUNDS,
    );
  }

  return readCentralDirectoryEntries(buffer, {
    cdOffset,
    cdSize,
    totalEntries,
    maxUncompressedBytes,
  });
}

function assertNotOle2Workbook(buffer: Buffer): void {
  if (
    buffer.length >= OLE2_MAGIC.length &&
    buffer.subarray(0, OLE2_MAGIC.length).equals(OLE2_MAGIC)
  ) {
    if (
      buffer.includes(ENCRYPTION_INFO_UTF16LE) ||
      buffer.includes(ENCRYPTED_PACKAGE_UTF16LE)
    ) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_ENCRYPTED,
        XlsxParserErrorMessage.ENCRYPTED_UNSUPPORTED,
      );
    }
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_LEGACY_XLS_NOT_SUPPORTED,
      XlsxParserErrorMessage.LEGACY_XLS_UNSUPPORTED,
    );
  }
}

interface CentralDirectoryBounds {
  cdOffset: number;
  cdSize: number;
  totalEntries: number;
  maxUncompressedBytes: number;
}

function readCentralDirectoryEntries(
  buffer: Buffer,
  bounds: CentralDirectoryBounds,
): ZipArchive {
  const { cdOffset, cdSize, totalEntries, maxUncompressedBytes } = bounds;
  const entries = new Map<string, Buffer>();
  const entriesLower = new Map<string, string>();
  let cursor = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + XlsxParserLimits.ZIP_CD_HEADER_LENGTH > cdOffset + cdSize) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_CORRUPT,
        XlsxParserErrorMessage.TRUNCATED_CD_ENTRY,
      );
    }

    const signature = buffer.readUInt32LE(cursor);
    if (signature !== XlsxParserLimits.ZIP_CD_SIGNATURE) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_CORRUPT,
        XlsxParserErrorMessage.INVALID_CD_SIGNATURE,
      );
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const expectedCrc32 = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    if ((flags & XlsxParserLimits.ZIP_ENCRYPTED_FLAG) !== 0) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_ENCRYPTED,
        XlsxParserErrorMessage.ENCRYPTED_ZIP_ENTRY,
      );
    }

    const headerEnd =
      cursor +
      XlsxParserLimits.ZIP_CD_HEADER_LENGTH +
      fileNameLength +
      extraLength +
      commentLength;
    if (headerEnd > cdOffset + cdSize) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_CORRUPT,
        XlsxParserErrorMessage.CD_ENTRY_OUT_OF_BOUNDS,
      );
    }

    const rawName = buffer
      .subarray(
        cursor + XlsxParserLimits.ZIP_CD_HEADER_LENGTH,
        cursor + XlsxParserLimits.ZIP_CD_HEADER_LENGTH + fileNameLength,
      )
      .toString('utf8');
    cursor = headerEnd;

    const normalizedName = normalizeZipEntryName(rawName);
    if (normalizedName.endsWith('/')) {
      continue;
    }

    if (
      uncompressedSize > maxUncompressedBytes ||
      totalUncompressed + uncompressedSize > maxUncompressedBytes
    ) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_CORRUPT,
        XlsxParserMessageBuilder.uncompressedSizeExceeded(maxUncompressedBytes),
      );
    }

    const data = readZipEntryData(buffer, {
      normalizedName,
      localHeaderOffset,
      compressedSize,
      uncompressedSize,
      compressionMethod,
      expectedCrc32,
      remainingBudget: maxUncompressedBytes - totalUncompressed,
    });

    totalUncompressed += data.length;
    entries.set(normalizedName, data);
    entriesLower.set(normalizedName.toLowerCase(), normalizedName);
  }

  return { entries, entriesLower };
}

interface ZipEntryReadParams {
  normalizedName: string;
  localHeaderOffset: number;
  compressedSize: number;
  uncompressedSize: number;
  compressionMethod: number;
  expectedCrc32: number;
  remainingBudget: number;
}

function readZipEntryData(
  buffer: Buffer,
  params: ZipEntryReadParams,
): Buffer {
  const {
    normalizedName,
    localHeaderOffset,
    compressedSize,
    uncompressedSize,
    compressionMethod,
    expectedCrc32,
    remainingBudget,
  } = params;

  if (localHeaderOffset + XlsxParserLimits.ZIP_LOCAL_HEADER_LENGTH > buffer.length) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.truncatedLocalHeader(normalizedName),
    );
  }

  if (
    buffer.readUInt32LE(localHeaderOffset) !==
    XlsxParserLimits.ZIP_LOCAL_SIGNATURE
  ) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.invalidLocalHeaderSig(normalizedName),
    );
  }

  const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
  const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
  const dataStart =
    localHeaderOffset +
    XlsxParserLimits.ZIP_LOCAL_HEADER_LENGTH +
    localNameLen +
    localExtraLen;
  const dataEnd = dataStart + compressedSize;

  if (dataEnd > buffer.length) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.truncatedCompressedData(normalizedName),
    );
  }

  const compressedSlice = buffer.subarray(dataStart, dataEnd);
  let data: Buffer;

  if (compressionMethod === XlsxParserLimits.ZIP_COMPRESSION_STORED) {
    if (compressedSlice.length !== uncompressedSize) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_CORRUPT,
        XlsxParserMessageBuilder.storedSizeMismatch(normalizedName),
      );
    }
    data = Buffer.from(compressedSlice);
  } else if (compressionMethod === XlsxParserLimits.ZIP_COMPRESSION_DEFLATE) {
    try {
      data = inflateRawSync(compressedSlice, {
        maxOutputLength: remainingBudget,
      });
    } catch {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_CORRUPT,
        XlsxParserMessageBuilder.decompressFailed(normalizedName),
      );
    }
    if (data.length !== uncompressedSize) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_CORRUPT,
        XlsxParserMessageBuilder.decompressedSizeMismatch(normalizedName),
      );
    }
  } else {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.unsupportedCompression(
        compressionMethod,
        normalizedName,
      ),
    );
  }

  const actualCrc32 = computeCrc32(data);
  if (actualCrc32 !== expectedCrc32) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.crc32Mismatch(normalizedName),
    );
  }

  return data;
}

function findZipEocdOffset(buffer: Buffer): number {
  const minOffset = Math.max(
    0,
    buffer.length - XlsxParserLimits.ZIP_MAX_EOCD_SEARCH,
  );
  for (
    let offset = buffer.length - XlsxParserLimits.ZIP_MIN_EOCD_LENGTH;
    offset >= minOffset;
    offset -= 1
  ) {
    if (
      buffer.readUInt32LE(offset) === XlsxParserLimits.ZIP_EOCD_SIGNATURE
    ) {
      const commentLength = buffer.readUInt16LE(offset + 20);
      if (
        offset + XlsxParserLimits.ZIP_MIN_EOCD_LENGTH + commentLength ===
        buffer.length
      ) {
        return offset;
      }
    }
  }
  return -1;
}

function normalizeZipEntryName(rawName: string): string {
  if (!rawName || rawName.includes('\0')) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserErrorMessage.INVALID_ZIP_ENTRY_NAME,
    );
  }
  const normalized = rawName.replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = normalized.split('/');
  if (segments.some((segment) => segment === '..')) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.unsafeZipPath(rawName),
    );
  }
  return normalized;
}

function getArchiveEntry(archive: ZipArchive, path: string): Buffer | undefined {
  const cleaned = path.replace(/^\/+/, '');
  const direct = archive.entries.get(cleaned);
  if (direct) {
    return direct;
  }
  const canonical = archive.entriesLower.get(cleaned.toLowerCase());
  return canonical ? archive.entries.get(canonical) : undefined;
}

/** Reads a required XML part from the archive and rejects DTD/entity declarations. */
export function readRequiredXmlEntry(
  archive: ZipArchive,
  path: string,
): string {
  const bytes = getArchiveEntry(archive, path);
  if (!bytes) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.missingRequiredPart(path),
    );
  }
  return decodeSafeXml(bytes, path);
}

/** Reads an optional XML part from the archive and rejects DTD/entity declarations. */
export function readOptionalXmlEntry(
  archive: ZipArchive,
  path: string,
): string | null {
  const bytes = getArchiveEntry(archive, path);
  if (!bytes) {
    return null;
  }
  return decodeSafeXml(bytes, path);
}

function decodeSafeXml(bytes: Buffer, path: string): string {
  const text = bytes.toString('utf8').replace(/^\uFEFF/, '');
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(text)) {
    throw new InternalXlsxParseError(
      XlsxParserErrorCode.XLSX_CORRUPT,
      XlsxParserMessageBuilder.disallowedXmlDtd(path),
    );
  }
  return text;
}

function buildCrc32Table(): Uint32Array {
  const table = new Uint32Array(XlsxParserLimits.CRC32_TABLE_SIZE);
  for (let i = 0; i < XlsxParserLimits.CRC32_TABLE_SIZE; i += 1) {
    let crc = i;
    for (let j = 0; j < XlsxParserLimits.CRC32_BITS_PER_BYTE; j += 1) {
      crc =
        (crc & 1) !== 0
          ? XlsxParserLimits.CRC32_POLYNOMIAL ^ (crc >>> 1)
          : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
}

function computeCrc32(buffer: Buffer): number {
  let crc: number = XlsxParserLimits.CRC32_INIT;
  for (let i = 0; i < buffer.length; i += 1) {
    crc =
      CRC32_TABLE[(crc ^ buffer[i]!) & XlsxParserLimits.BYTE_MASK]! ^
      (crc >>> 8);
  }
  return (crc ^ XlsxParserLimits.CRC32_INIT) >>> 0;
}
