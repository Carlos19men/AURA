import { describe, expect, it, vi } from 'vitest';
import { SyncnotesLinksController } from './syncnotes-links.controller.js';

const user = { userId: 'user-a' } as never;

function makeController(importFromLink: ReturnType<typeof vi.fn>) {
  const connections = {
    getToken: vi.fn().mockResolvedValue('stored-token'),
    save: vi.fn(),
  };
  const controller = new SyncnotesLinksController(
    { importFromLink } as never,
    connections as never,
  );
  return { controller, connections };
}

describe('SyncnotesLinksController Notion token', () => {
  it('should use the stored token when none is typed', async () => {
    const importFromLink = vi.fn().mockResolvedValue({});
    const { controller, connections } = makeController(importFromLink);

    await controller.registerLink({ url: 'u' }, user);

    expect(importFromLink).toHaveBeenCalledWith({ user, url: 'u', notionToken: 'stored-token' });
    expect(connections.save).not.toHaveBeenCalled();
  });

  it('should keep a typed token only after it worked', async () => {
    const { controller, connections } = makeController(
      vi.fn().mockRejectedValue(new Error('rejected')),
    );

    await expect(controller.registerLink({ url: 'u', notionToken: 'new' }, user)).rejects.toThrow();

    expect(connections.save).not.toHaveBeenCalled();
  });
});
