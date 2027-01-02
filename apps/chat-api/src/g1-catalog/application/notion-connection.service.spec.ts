import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { NotionConnectionService } from './notion-connection.service.js';

function makeService(key: string | undefined) {
  const rows = new Map<string, string>();
  const prisma = {
    notionConnection: {
      upsert: async ({ create }: { create: { ownerId: string; tokenCiphertext: string } }) => {
        rows.set(create.ownerId, create.tokenCiphertext);
      },
      findUnique: async ({ where }: { where: { ownerId: string } }) => {
        const tokenCiphertext = rows.get(where.ownerId);
        return tokenCiphertext ? { tokenCiphertext } : null;
      },
    },
  };
  const service = new NotionConnectionService(prisma as never, { get: () => key } as never);
  return { service, rows };
}

const key = randomBytes(32).toString('base64');

describe('NotionConnectionService', () => {
  it('should store only ciphertext and give the token back to its owner', async () => {
    const { service, rows } = makeService(key);

    await service.save('user-a', 'secret-token');

    expect(rows.get('user-a')).not.toContain('secret-token');
    await expect(service.getToken('user-a')).resolves.toBe('secret-token');
  });

  it('should not decrypt a row copied to another user', async () => {
    const { service, rows } = makeService(key);
    await service.save('user-a', 'secret-token');
    rows.set('user-b', rows.get('user-a') as string);

    await expect(service.getToken('user-b')).resolves.toBeNull();
  });

  it('should store nothing without an encryption key', async () => {
    const { service, rows } = makeService(undefined);

    await service.save('user-a', 'secret-token');

    expect(rows.size).toBe(0);
    expect(service.canSave()).toBe(false);
  });
});
