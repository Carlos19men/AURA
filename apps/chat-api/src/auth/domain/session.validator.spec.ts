import { describe, expect, it } from 'vitest';
import { hashSessionToken, validateSession } from './session.validator.js';

describe('validateSession', () => {
  it('should accept a session when not revoked and expiring in the future', () => {
    // Arrange
    const now = new Date('2026-12-23T12:00:00.000Z');
    const session = {
      expiresAt: new Date('2026-12-23T12:00:00.001Z'),
      revokedAt: null,
    };

    // Act
    const result = validateSession(session, now);

    // Assert
    expect(result).toEqual({ ok: true });
  });

  it('should reject a session when expiresAt equals the current time', () => {
    // Arrange
    const now = new Date('2026-12-23T12:00:00.000Z');
    const session = {
      expiresAt: new Date('2026-12-23T12:00:00.000Z'),
      revokedAt: null,
    };

    // Act
    const result = validateSession(session, now);

    // Assert
    expect(result).toEqual({ ok: false, reason: 'expired' });
  });

  it('should reject a session when expiresAt is before the current time', () => {
    // Arrange
    const now = new Date('2026-12-23T12:00:00.000Z');
    const session = {
      expiresAt: new Date('2026-12-23T11:59:59.999Z'),
      revokedAt: null,
    };

    // Act
    const result = validateSession(session, now);

    // Assert
    expect(result).toEqual({ ok: false, reason: 'expired' });
  });

  it('should reject a session when it has been revoked', () => {
    // Arrange
    const now = new Date('2026-12-23T12:00:00.000Z');
    const session = {
      expiresAt: new Date('2026-12-23T20:00:00.000Z'),
      revokedAt: new Date('2026-12-23T11:00:00.000Z'),
    };

    // Act
    const result = validateSession(session, now);

    // Assert
    expect(result).toEqual({ ok: false, reason: 'revoked' });
  });

  it('should compute a deterministic SHA-256 hex hash distinct from the raw token', () => {
    // Arrange
    const rawToken = 'opaque-session-token';

    // Act
    const firstHash = hashSessionToken(rawToken);
    const secondHash = hashSessionToken(rawToken);

    // Assert
    expect(firstHash).toBe(secondHash);
    expect(firstHash).not.toBe(rawToken);
    expect(firstHash).toMatch(/^[a-f0-9]{64}$/);
  });
});
