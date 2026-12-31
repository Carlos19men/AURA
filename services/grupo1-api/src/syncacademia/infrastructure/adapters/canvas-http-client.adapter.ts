import { Injectable } from '@nestjs/common';
import {
  CanvasClientError,
  CanvasClientErrorKind,
  type CanvasClientPort,
} from '../../application/ports/canvas-client.port.js';
import {
  CanvasApiPath,
  CanvasDefaults,
  CanvasEnv,
  CanvasErrorDetail,
  DEFAULT_CANVAS_BASE_URL,
} from '../../canvas.constants.js';
import { extractSameOriginNextLink } from '../../domain/canvas.policy.js';
import type {
  CanvasAssignmentRaw,
  CanvasCourseRaw,
  CanvasUserProfile,
} from '../../domain/canvas.types.js';

/**
 * Outbound read-only Canvas HTTP client.
 * - Uses only GET requests.
 * - Derives base URL strictly from CANVAS_BASE_URL (default UCAB Modulo 7).
 * - Follows Link-header pagination only on that exact same origin.
 * - Enforces request timeouts and never includes tokens in errors or logs.
 */
@Injectable()
export class CanvasHttpClientAdapter implements CanvasClientPort {
  async getSelf(token: string): Promise<CanvasUserProfile> {
    const baseUrl = this.resolveBaseUrl();
    const url = new URL(CanvasApiPath.SELF, baseUrl).toString();
    const response = await this.fetchGet(url, token);
    return (await response.json()) as CanvasUserProfile;
  }

  async getActiveCourses(token: string): Promise<CanvasCourseRaw[]> {
    const baseUrl = this.resolveBaseUrl();
    const startUrl = new URL(CanvasApiPath.COURSES, baseUrl).toString();
    return this.fetchPaginated<CanvasCourseRaw>(startUrl, baseUrl.origin, token);
  }

  async getCourseAssignments(
    token: string,
    courseId: string,
  ): Promise<CanvasAssignmentRaw[]> {
    const baseUrl = this.resolveBaseUrl();
    const encodedId = encodeURIComponent(courseId);
    const path = `${CanvasApiPath.COURSES_PREFIX}${encodedId}${CanvasApiPath.ASSIGNMENTS_SUFFIX}`;
    const startUrl = new URL(path, baseUrl).toString();
    return this.fetchPaginated<CanvasAssignmentRaw>(
      startUrl,
      baseUrl.origin,
      token,
    );
  }

  private async fetchPaginated<T>(
    initialUrl: string,
    allowedOrigin: string,
    token: string,
  ): Promise<T[]> {
    const items: T[] = [];
    let currentUrl: string | null = initialUrl;
    let pagesFetched = 0;

    while (currentUrl && pagesFetched < CanvasDefaults.MAX_PAGES) {
      const response = await this.fetchGet(currentUrl, token);
      const pageItems = (await response.json()) as T[];
      if (Array.isArray(pageItems)) {
        items.push(...pageItems);
      }

      const link = extractSameOriginNextLink(
        response.headers.get('link'),
        allowedOrigin,
      );
      if (link.rejected) {
        throw new CanvasClientError(
          CanvasClientErrorKind.UNSAFE_PAGINATION,
          CanvasErrorDetail.UNSAFE_PAGINATION_URL,
        );
      }
      currentUrl = link.nextUrl;
      pagesFetched += 1;
    }

    return items;
  }

  private async fetchGet(url: string, token: string): Promise<Response> {
    const timeoutMs = this.resolveTimeoutMs();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, {
        method: CanvasDefaults.HTTP_METHOD_GET,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      if (response.status === 401 || response.status === 403) {
        throw new CanvasClientError(
          CanvasClientErrorKind.UNAUTHORIZED,
          CanvasErrorDetail.INVALID_TOKEN,
        );
      }

      if (!response.ok) {
        throw new CanvasClientError(
          CanvasClientErrorKind.UNAVAILABLE,
          CanvasErrorDetail.UPSTREAM_UNAVAILABLE,
        );
      }

      return response;
    } catch (error) {
      if (error instanceof CanvasClientError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new CanvasClientError(
          CanvasClientErrorKind.TIMEOUT,
          CanvasErrorDetail.UPSTREAM_TIMEOUT,
        );
      }
      throw new CanvasClientError(
        CanvasClientErrorKind.UNAVAILABLE,
        CanvasErrorDetail.UPSTREAM_UNAVAILABLE,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private resolveBaseUrl(): URL {
    const raw = process.env[CanvasEnv.BASE_URL]?.trim();
    const candidate =
      raw && raw.length > 0 ? raw : DEFAULT_CANVAS_BASE_URL;
    return new URL(candidate);
  }

  private resolveTimeoutMs(): number {
    const raw = process.env[CanvasEnv.TIMEOUT_MS]?.trim();
    if (!raw) {
      return CanvasDefaults.DEFAULT_TIMEOUT_MS;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return CanvasDefaults.DEFAULT_TIMEOUT_MS;
    }
    return parsed;
  }
}
