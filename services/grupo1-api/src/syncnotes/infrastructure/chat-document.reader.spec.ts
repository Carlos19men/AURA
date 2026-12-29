import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractPdfContent } from '../domain/pdf-parser.js';
import { extractXlsxContent } from '../domain/xlsx-parser.js';
import { ChatDocumentReader } from './chat-document.reader.js';
import type { PrismaService } from './prisma.service.js';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const SUBJECT_ID = '22222222-2222-4222-8222-222222222222';
const MATERIAL_ID = '33333333-3333-4333-8333-333333333333';
const DOCUMENT_ID = '44444444-4444-4444-8444-444444444444';
const CONTENT = Buffer.from('%PDF-1.7\nnotes with enough text\n%%EOF');
const CHECKSUM = createHash('sha256').update(CONTENT).digest('hex');
const ORIGINAL_URL = process.env.CHAT_API_INTERNAL_URL;
const ORIGINAL_SECRET = process.env.AURA_DELEGATED_TOKEN_SECRET;

function createReader(ownerId = OWNER_ID, documentId = DOCUMENT_ID, format = 'pdf', size = CONTENT.length) {
  const prisma = {
    studyMaterial: {
      findUnique: vi.fn().mockResolvedValue({
        ownerId,
        sources: [{
          reference: documentId,
          metadata: {
            format,
            mediaType: format === 'pdf'
              ? 'application/pdf'
              : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            fileSize: size,
          },
        }],
      }),
    },
    owner: { findUnique: vi.fn().mockResolvedValue({ externalId: SUBJECT_ID }) },
  };
  return { reader: new ChatDocumentReader(prisma as unknown as PrismaService), prisma };
}

afterEach(() => {
  vi.restoreAllMocks();
  if (ORIGINAL_URL === undefined) delete process.env.CHAT_API_INTERNAL_URL;
  else process.env.CHAT_API_INTERNAL_URL = ORIGINAL_URL;
  if (ORIGINAL_SECRET === undefined) delete process.env.AURA_DELEGATED_TOKEN_SECRET;
  else process.env.AURA_DELEGATED_TOKEN_SECRET = ORIGINAL_SECRET;
});

describe('ChatDocumentReader', () => {
  it('should read and validate XLSX bytes when an authorized study workbook is returned', async () => {
    process.env.CHAT_API_INTERNAL_URL = 'http://localhost:3001';
    process.env.AURA_DELEGATED_TOKEN_SECRET = 'test-internal-document-secret-at-least-32-chars';
    const content = readFileSync(new URL(
      '../../../../../docs/fixtures/juan-perez/Juan_Perez_apuntes_calculo.xlsx',
      import.meta.url,
    ));
    const checksum = createHash('sha256').update(content).digest('hex');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(content, {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-length': String(content.length),
        'x-aura-document-checksum': checksum,
        'x-aura-document-purpose': 'academic_notes',
      },
    }));
    const { reader } = createReader(OWNER_ID, DOCUMENT_ID, 'xlsx', content.length);

    const result = await reader.readXlsx({
      documentId: DOCUMENT_ID,
      ownerId: OWNER_ID,
      materialId: MATERIAL_ID,
    });

    expect(extractXlsxContent(result.content).status).toBe('extracted');
  });

  it('should extract real PDF and XLSX fixtures with locators when parsers receive bytes', () => {
    const fixture = (name: string) => readFileSync(
      new URL(`../../../../../docs/fixtures/juan-perez/${name}`, import.meta.url),
    );
    const pdf = extractPdfContent(fixture('Juan_Perez_apuntes_calculo.pdf'));
    const xlsx = extractXlsxContent(fixture('Juan_Perez_apuntes_calculo.xlsx'));

    expect(pdf.status).toBe('extracted');
    expect(pdf.blocks.length).toBeGreaterThan(0);
    expect(pdf.blocks[0]?.sourceLocator.page).toBeGreaterThan(0);
    expect(xlsx.status).toBe('extracted');
    expect(xlsx.blocks.length).toBeGreaterThan(0);
    expect(xlsx.blocks[0]?.sourceLocator.sheetName).toBeTruthy();
  });

  it('should read and verify signed PDF bytes when source belongs to the material owner', async () => {
    process.env.CHAT_API_INTERNAL_URL = 'http://localhost:3001';
    process.env.AURA_DELEGATED_TOKEN_SECRET = 'test-internal-document-secret-at-least-32-chars';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(CONTENT, {
      headers: {
        'content-type': 'application/pdf',
        'content-length': String(CONTENT.length),
        'x-aura-document-checksum': CHECKSUM,
        'x-aura-document-purpose': 'academic_notes',
      },
    }));
    const { reader } = createReader();

    const result = await reader.readPdf({
      documentId: DOCUMENT_ID,
      ownerId: OWNER_ID,
      materialId: MATERIAL_ID,
    });

    expect(result.content).toEqual(CONTENT);
    expect(fetchMock).toHaveBeenCalledWith(
      new URL(`http://localhost:3001/internal/documents/${DOCUMENT_ID}/content`),
      expect.objectContaining({ redirect: 'error' }),
    );
  });

  it('should reject foreign material and arbitrary references before any network request', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const { reader } = createReader('55555555-5555-4555-8555-555555555555');
    const request = { documentId: DOCUMENT_ID, ownerId: OWNER_ID, materialId: MATERIAL_ID };

    await expect(reader.readPdf(request)).rejects.toThrow();
    await expect(reader.readPdf({ ...request, documentId: 'https://example.com/file.pdf' }))
      .rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should reject a mismatched checksum or incomplete document transfer', async () => {
    process.env.CHAT_API_INTERNAL_URL = 'http://localhost:3001';
    process.env.AURA_DELEGATED_TOKEN_SECRET = 'test-internal-document-secret-at-least-32-chars';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(CONTENT, {
      headers: {
        'content-type': 'application/pdf',
        'content-length': String(CONTENT.length),
        'x-aura-document-checksum': '0'.repeat(64),
        'x-aura-document-purpose': 'academic_notes',
      },
    }));
    const { reader } = createReader();

    await expect(reader.readPdf({
      documentId: DOCUMENT_ID,
      ownerId: OWNER_ID,
      materialId: MATERIAL_ID,
    })).rejects.toThrow();
  });
});
