import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import {
  CanvasDefaults,
  CanvasEnv,
  CanvasErrorDetail,
} from '../../canvas.constants.js';

/**
 * Encrypts and decrypts Canvas personal access tokens at rest using
 * AES-256-GCM with the 32-byte base64 key in CANVAS_TOKEN_ENCRYPTION_KEY.
 * Never throws during construction so the application boots without the key.
 */
@Injectable()
export class CanvasTokenCryptoService {
  /** Returns true when a valid 32-byte base64 encryption key is configured. */
  isConfigured(): boolean {
    return this.resolveKey() !== null;
  }

  /** Encrypts a plaintext token into `iv:authTag:ciphertext` (base64). */
  encrypt(plaintext: string): string {
    const key = this.resolveKey();
    if (!key) {
      throw new Error(CanvasErrorDetail.UNAVAILABLE);
    }

    const iv = randomBytes(CanvasDefaults.IV_BYTES);
    const cipher = createCipheriv(CanvasDefaults.AES_ALGORITHM, key, iv);
    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();

    return [
      iv.toString('base64'),
      authTag.toString('base64'),
      encrypted.toString('base64'),
    ].join(CanvasDefaults.PAYLOAD_SEPARATOR);
  }

  /** Decrypts a token payload previously produced by `encrypt()`. */
  decrypt(payload: string): string {
    const key = this.resolveKey();
    if (!key) {
      throw new Error(CanvasErrorDetail.UNAVAILABLE);
    }

    const parts = payload.split(CanvasDefaults.PAYLOAD_SEPARATOR);
    if (parts.length !== 3) {
      throw new Error(CanvasErrorDetail.DECRYPTION_FAILED);
    }

    const [ivB64, authTagB64, cipherB64] = parts;
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(authTagB64, 'base64');
    const ciphertext = Buffer.from(cipherB64, 'base64');

    if (
      iv.length !== CanvasDefaults.IV_BYTES ||
      authTag.length !== CanvasDefaults.AUTH_TAG_BYTES
    ) {
      throw new Error(CanvasErrorDetail.DECRYPTION_FAILED);
    }

    try {
      const decipher = createDecipheriv(CanvasDefaults.AES_ALGORITHM, key, iv);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]);
      return decrypted.toString('utf8');
    } catch {
      throw new Error(CanvasErrorDetail.DECRYPTION_FAILED);
    }
  }

  private resolveKey(): Buffer | null {
    const raw = process.env[CanvasEnv.ENCRYPTION_KEY];
    if (!raw || raw.trim().length === 0) {
      return null;
    }

    const key = Buffer.from(raw.trim(), 'base64');
    if (key.length !== CanvasDefaults.REQUIRED_KEY_BYTES) {
      return null;
    }

    return key;
  }
}
