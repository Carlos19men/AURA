import { HttpStatus } from '@nestjs/common';
import { vi } from 'vitest';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import { SyncnotesLinkError, SyncnotesLinkErrorCode } from '../domain/syncnotes-link.constants.js';
import { SyncnotesLinksService } from './syncnotes-links.service.js';

const TEST_USER = {
  userId: 'user-1',
  email: 'student@example.edu',
  role: 'student',
  displayName: 'Student',
};

describe('SyncnotesLinksService', () => {
  const uploadDocument = vi.fn();
  const service = new SyncnotesLinksService({
    uploadDocument,
  } as unknown as DocumentsUseCase);

  beforeEach(() => {
    vi.restoreAllMocks();
    uploadDocument.mockReset();
  });

  it('should return 400 when Notion URL is given without a token', async () => {
    await expect(
      service.importFromLink({
        user: TEST_USER,
        url: 'https://www.notion.so/Page-0123456789abcdef0123456789abcdef',
      }),
    ).rejects.toMatchObject({
      code: SyncnotesLinkErrorCode.LINK_NOTION_TOKEN_REQUIRED,
      httpStatus: HttpStatus.BAD_REQUEST,
    });
  });

  it('should return 422 when Google Doc redirects to sign-in', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: 'https://accounts.google.com/ServiceLogin' },
        }),
      ),
    );

    await expect(
      service.importFromLink({
        user: TEST_USER,
        url: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
      }),
    ).rejects.toMatchObject({
      code: SyncnotesLinkErrorCode.LINK_NOT_SHARED,
      httpStatus: HttpStatus.UNPROCESSABLE_ENTITY,
    });
  });

  it('should return 422 when Google Doc responds with an HTML body', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<!DOCTYPE html><html><body>Sign in</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      ),
    );

    const err = await service
      .importFromLink({
        user: TEST_USER,
        url: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SyncnotesLinkError);
    expect((err as SyncnotesLinkError).code).toBe(SyncnotesLinkErrorCode.LINK_NOT_SHARED);
  });

  it('should store markdown document when Google Doc export succeeds', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(`# Study Notes\n\n${'Content here. '.repeat(100)}`, {
          status: 200,
          headers: { 'content-type': 'text/markdown; charset=utf-8' },
        }),
      ),
    );
    uploadDocument.mockResolvedValue({
      documentId: 'doc-123',
      fileName: 'google_docs-1AbCdEfG.md',
    });

    const result = await service.importFromLink({
      user: TEST_USER,
      url: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
    });

    expect(result).toEqual({
      documentId: 'doc-123',
      fileName: 'google_docs-1AbCdEfG.md',
    });
    expect(uploadDocument).toHaveBeenCalledTimes(1);
  });
});
