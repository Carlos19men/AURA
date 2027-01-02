import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../common/constants/app.constants.js';
import { PrismaService } from '../../prisma/prisma.service.js';

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

/**
 * Keeps each student's Notion integration token, encrypted with AES-256-GCM using
 * NOTION_TOKEN_ENCRYPTION_KEY. Without that key nothing is stored.
 */
@Injectable()
export class NotionConnectionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  canSave(): boolean {
    return this.resolveKey() !== null;
  }

  async save(ownerId: string, token: string): Promise<void> {
    const key = this.resolveKey();
    if (!key) {
      return;
    }
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_BYTES });
    // Binding the owner stops a row copied to another user from decrypting.
    cipher.setAAD(Buffer.from(ownerId));
    const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    const tokenCiphertext = Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');

    await this.prisma.notionConnection.upsert({
      where: { ownerId },
      create: { ownerId, tokenCiphertext },
      update: { tokenCiphertext },
    });
  }

  /** The stored token, or null when there is none or it can no longer be decrypted. */
  async getToken(ownerId: string): Promise<string | null> {
    const key = this.resolveKey();
    if (!key) {
      return null;
    }
    const row = await this.prisma.notionConnection.findUnique({ where: { ownerId } });
    if (!row) {
      return null;
    }
    try {
      const payload = Buffer.from(row.tokenCiphertext, 'base64');
      const decipher = createDecipheriv(ALGORITHM, key, payload.subarray(0, IV_BYTES), {
        authTagLength: AUTH_TAG_BYTES,
      });
      decipher.setAAD(Buffer.from(ownerId));
      decipher.setAuthTag(payload.subarray(IV_BYTES, IV_BYTES + AUTH_TAG_BYTES));
      const encrypted = payload.subarray(IV_BYTES + AUTH_TAG_BYTES);
      return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    } catch {
      return null;
    }
  }

  async forget(ownerId: string): Promise<void> {
    await this.prisma.notionConnection.deleteMany({ where: { ownerId } });
  }

  private resolveKey(): Buffer | null {
    const raw = this.configService.get<string>(EnvKey.NOTION_TOKEN_ENCRYPTION_KEY)?.trim();
    const key = raw ? Buffer.from(raw, 'base64') : null;
    return key?.length === KEY_BYTES ? key : null;
  }
}
