import {
  SyncnotesLinkError,
  SyncnotesLinkErrorCode,
  SyncnotesLinkProvider,
} from './syncnotes-link.constants.js';
import {
  isAllowedGoogleRedirectHost,
  isHtmlBody,
  notionBlocksToMarkdown,
  parseSyncnotesLinkUrl,
  stripEmbeddedImages,
  type NotionBlock,
} from './syncnotes-link.parser.js';

describe('syncnotes-link.parser', () => {
  describe('parseSyncnotesLinkUrl', () => {
    it('should parse a valid Google Docs URL when hostname and path match', () => {
      const result = parseSyncnotesLinkUrl(
        'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123456/edit?usp=sharing',
      );
      expect(result).toEqual({
        provider: SyncnotesLinkProvider.GOOGLE_DOCS,
        id: '1AbCdEfGhIjKlMnOpQrStUvWxYz123456',
      });
    });

    it('should parse valid Notion www and notion.site URLs when they contain a 32-hex id', () => {
      const www = parseSyncnotesLinkUrl(
        'https://www.notion.so/team/My-Notes-0123456789abcdef0123456789abcdef',
      );
      expect(www).toEqual({
        provider: SyncnotesLinkProvider.NOTION,
        id: '01234567-89ab-cdef-0123-456789abcdef',
      });

      const site = parseSyncnotesLinkUrl(
        'https://student.notion.site/Course-0123456789abcdef0123456789abcdef/',
      );
      expect(site).toEqual({
        provider: SyncnotesLinkProvider.NOTION,
        id: '01234567-89ab-cdef-0123-456789abcdef',
      });
    });

    it('should parse the app.notion.com links that the current Notion app copies', () => {
      const parsed = parseSyncnotesLinkUrl(
        'https://app.notion.com/p/My-Notes-0123456789abcdef0123456789abcdef?source=copy_link',
      );
      expect(parsed.id).toBe('01234567-89ab-cdef-0123-456789abcdef');
    });

    it('should reject look-alikes, other hosts, http, and credentials when validating URL', () => {
      const invalidUrls = [
        '',
        'http://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
        'https://docs.google.com.evil.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
        'https://evil-docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
        'https://user:pass@docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
        'https://evilnotion.site/Page-0123456789abcdef0123456789abcdef',
        'https://www.notion.so.evil.com/Page-0123456789abcdef0123456789abcdef',
        'https://example.com/notes',
      ];
      for (const badUrl of invalidUrls) {
        try {
          parseSyncnotesLinkUrl(badUrl);
          expect.unreachable(`Expected "${badUrl}" to be rejected`);
        } catch (error) {
          expect(error).toBeInstanceOf(SyncnotesLinkError);
          expect((error as SyncnotesLinkError).code).toBe(SyncnotesLinkErrorCode.LINK_INVALID_URL);
        }
      }
    });
  });

  describe('isAllowedGoogleRedirectHost', () => {
    it('should allow only docs.google.com and googleusercontent subdomains', () => {
      expect(isAllowedGoogleRedirectHost('docs.google.com')).toBe(true);
      expect(isAllowedGoogleRedirectHost('doc-0c-00-docs.googleusercontent.com')).toBe(true);
      expect(isAllowedGoogleRedirectHost('accounts.google.com')).toBe(false);
      expect(isAllowedGoogleRedirectHost('googleusercontent.com.evil.com')).toBe(false);
      expect(isAllowedGoogleRedirectHost('googleusercontent.com')).toBe(false);
    });
  });

  describe('isHtmlBody', () => {
    it('should detect HTML bodies when content-type or markup indicates HTML', () => {
      expect(isHtmlBody('text/html; charset=utf-8', 'hello')).toBe(true);
      expect(isHtmlBody('text/plain', '  <!DOCTYPE html><html></html>')).toBe(true);
      expect(isHtmlBody('text/markdown', '# Title\n\nBody')).toBe(false);
    });
  });

  describe('notionBlocksToMarkdown', () => {
    it('should convert headings, lists, code with language, equations, and nested children', () => {
      const blocks: NotionBlock[] = [
        { id: '1', type: 'heading_1', heading_1: { rich_text: [{ plain_text: 'Calculus' }] } },
        { id: '2', type: 'paragraph', paragraph: { rich_text: [{ plain_text: 'Intro text' }] } },
        {
          id: '3',
          type: 'bulleted_list_item',
          bulleted_list_item: { rich_text: [{ plain_text: 'Parent' }] },
          has_children: true,
          children: [
            {
              id: '3a',
              type: 'numbered_list_item',
              numbered_list_item: { rich_text: [{ plain_text: 'Child' }] },
            },
          ],
        },
        {
          id: '4',
          type: 'code',
          code: { language: 'python', rich_text: [{ plain_text: 'print(1)' }] },
        },
        {
          id: '5',
          type: 'equation',
          equation: { expression: 'E = mc^2' },
        },
      ];

      const md = notionBlocksToMarkdown(blocks);
      expect(md).toContain('# Calculus');
      expect(md).toContain('Intro text');
      expect(md).toContain('- Parent');
      expect(md).toContain('  1. Child');
      expect(md).toContain('```python\nprint(1)\n```');
      expect(md).toContain('$$\nE = mc^2\n$$');
    });
  });
});

describe('Google Docs tab links', () => {
  it('should keep only a well formed tab id', () => {
    const base = 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit';
    expect(parseSyncnotesLinkUrl(`${base}?tab=t.5zy23hruq9l1`).tabId).toBe('t.5zy23hruq9l1');
    expect(parseSyncnotesLinkUrl(`${base}?tab=t.a%26format%3Dpdf`).tabId).toBeUndefined();
  });

  it('should drop the images inlined in the export', () => {
    const markdown = '# Tema\n\n![][image1]\n\nTexto\n\n[image1]: <data:image/png;base64,AAAA>\n';
    expect(stripEmbeddedImages(markdown)).toBe('# Tema\n\n\n\nTexto');
  });
});
