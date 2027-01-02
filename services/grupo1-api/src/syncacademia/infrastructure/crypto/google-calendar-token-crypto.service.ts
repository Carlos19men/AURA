import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  GoogleCalendarDefaults,
  GoogleCalendarEnv,
  GoogleCalendarErrorDetail,
} from '../../google-calendar.constants.js';

/**
 * Encrypts and decrypts Google OAuth refresh tokens at rest using AES-256-GCM
 * with GOOGLE_TOKEN_ENCRYPTION_KEY (32-byte base64), mirroring Canvas crypto.
 */
@Injectable()
export class GoogleCalendarTokenCryptoService {
  /** Returns true when a valid 32-byte base64 encryption key is configured. */
  isConfigured(): boolean {
    return this.resolveKey() !== null;
  }

  /** Encrypts a plaintext token into `iv:authTag:ciphertext` (base64). */
  encrypt(plaintext: string): string {
    const key = this.resolveKey();
    if (!key) {
      throw new Error(GoogleCalendarErrorDetail.UNAVAILABLE);
    }

    const iv = randomBytes(GoogleCalendarDefaults.IV_BYTES);
    const cipher = createCipheriv(
      GoogleCalendarDefaults.AES_ALGORITHM,
      key,
      iv,
    );
    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();

    return [
      iv.toString('base64'),
      authTag.toString('base64'),
      encrypted.toString('base64'),
    ].join(GoogleCalendarDefaults.PAYLOAD_SEPARATOR);
  }

  /** Decrypts a token payload previously produced by `encrypt()`. */
  decrypt(payload: string): string {
    const key = this.resolveKey();
    if (!key) {
      throw new Error(GoogleCalendarErrorDetail.UNAVAILABLE);
    }

    const parts = payload.split(GoogleCalendarDefaults.PAYLOAD_SEPARATOR);
    if (parts.length !== 3) {
      throw new Error(GoogleCalendarErrorDetail.DECRYPTION_FAILED);
    }

    const [ivB64, authTagB64, cipherB64] = parts;
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');
    const ciphertext = Buffer.from(cipherB64, 'base64');

    if (
      iv.length !== GoogleCalendarDefaults.IV_BYTES ||
      authTag.length !== GoogleCalendarDefaults.AUTH_TAG_BYTES
    ) {
      throw new Error(GoogleCalendarErrorDetail.DECRYPTION_FAILED);
    }

    try {
      const decipher = createDecipheriv(
        GoogleCalendarDefaults.AES_ALGORITHM,
        key,
        iv,
      );
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]);
      return decrypted.toString('utf8');
    } catch {
      throw new Error(GoogleCalendarErrorDetail.DECRYPTION_FAILED);
    }
  }

  private resolveKey(): Buffer | null {
    const raw = process.env[GoogleCalendarEnv.ENCRYPTION_KEY];
    if (!raw || raw.trim().length === 0) {
      return null;
    }

    const key = Buffer.from(raw.trim(), 'base64');
    if (key.length !== GoogleCalendarDefaults.REQUIRED_KEY_BYTES) {
      return null;
    }

    return key;
  }
}
