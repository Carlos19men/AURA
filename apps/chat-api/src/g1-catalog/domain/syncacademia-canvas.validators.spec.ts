import { describe, expect, it } from 'vitest';
import { CANVAS_TOKEN_MAX_LENGTH } from '../g1-catalog.constants.js';
import {
  validateCanvasConnectInput,
  validateCanvasEmptyInput,
  validateCanvasStatusOutput,
  validateCanvasSyncOutput,
} from './syncacademia-canvas.validators.js';

describe('syncacademia-canvas.validators', () => {
  it('should accept trimmed token when connecting Canvas', () => {
    const result = validateCanvasConnectInput({
      body: { token: '  secret-canvas-token  ' },
    });

    expect(result).toEqual({
      ok: true,
      value: {
        pathParams: {},
        query: {},
        body: { token: 'secret-canvas-token' },
      },
    });
  });

  it('should reject empty token without echoing token value when connecting', () => {
    const result = validateCanvasConnectInput({
      body: { token: '   ' },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain('body.token must not be empty.');
    }
  });

  it('should reject token exceeding max length when connecting', () => {
    const tooLong = 'a'.repeat(CANVAS_TOKEN_MAX_LENGTH + 1);
    const result = validateCanvasConnectInput({
      body: { token: tooLong },
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain(
        `body.token must not exceed ${CANVAS_TOKEN_MAX_LENGTH} characters.`,
      );
      expect(result.errors.join(' ')).not.toContain(tooLong);
    }
  });

  it('should reject forbidden keys when invoking empty input operations', () => {
    const result = validateCanvasEmptyInput({
      query: { userId: 'forged-user' },
    });

    expect(result.ok).toBe(false);
  });

  it('should reject status output when token field is present', () => {
    const result = validateCanvasStatusOutput({
      data: {
        status: 'connected',
        canvasUserId: '123',
        canvasUserName: 'Student',
        lastSyncedAt: null,
        lastSyncError: null,
        token: 'leaked',
      },
      meta: {},
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toContain('output.data.token must never be returned.');
    }
  });

  it('should accept valid sync output when counts are non-negative integers', () => {
    const nowIso = new Date().toISOString();
    const result = validateCanvasSyncOutput({
      data: {
        status: 'connected',
        syncedCourses: 3,
        upsertedAssignments: 5,
        removedAssignments: 1,
        syncedAt: nowIso,
      },
      meta: { requestId: 'req-1' },
    });

    expect(result.ok).toBe(true);
  });
});
