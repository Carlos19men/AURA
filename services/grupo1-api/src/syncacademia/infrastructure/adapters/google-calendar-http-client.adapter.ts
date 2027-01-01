import { Injectable, Logger } from '@nestjs/common';
import {
  GoogleCalendarClientError,
  GoogleCalendarClientErrorKind,
  type GoogleCalendarClientPort,
} from '../../application/ports/google-calendar-client.port.js';
import type {
  GoogleCalendarEventInput,
  GoogleTokenResponse,
} from '../../domain/google-calendar.types.js';
import {
  GoogleCalendarDefaults,
  GoogleCalendarEnv,
  GoogleCalendarErrorDetail,
  GoogleCalendarHosts,
} from '../../google-calendar.constants.js';

/** Extracts Google's machine-readable reason from an error body, without echoing it. */
function googleReason(bodyText: string): string {
  const match = /"(?:reason|error)"\s*:\s*"([A-Za-z0-9_]{1,80})"/.exec(bodyText);
  return match?.[1] ?? 'unknown';
}

/** Google reports short-term throttling as 429, or as 403 with a rate limit reason. */
function isRateLimited(status: number, bodyText: string): boolean {
  return status === 429 || /ratelimitexceeded/i.test(googleReason(bodyText));
}

/**
 * Outbound Google OAuth2 and Calendar v3 HTTP client using native fetch.
 * Talks exclusively to Google host constants with strict request timeouts.
 * Never logs or leaks tokens, authorization codes, or client secrets.
 */
@Injectable()
export class GoogleCalendarHttpClientAdapter
  implements GoogleCalendarClientPort
{
  private readonly logger = new Logger(GoogleCalendarHttpClientAdapter.name);

  async exchangeCode(
    code: string,
    redirectUri: string,
  ): Promise<GoogleTokenResponse> {
    const clientId = process.env[GoogleCalendarEnv.CLIENT_ID]?.trim() ?? '';
    const clientSecret =
      process.env[GoogleCalendarEnv.CLIENT_SECRET]?.trim() ?? '';
    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: GoogleCalendarDefaults.GRANT_TYPE_AUTH_CODE,
    });

    const response = await this.fetchWithTimeout(
      GoogleCalendarHosts.TOKEN_URL,
      {
        method: GoogleCalendarDefaults.HTTP_METHOD_POST,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
      true,
    );
    const json = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
    };
    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token ?? null,
    };
  }

  async refreshAccessToken(refreshToken: string): Promise<string> {
    const clientId = process.env[GoogleCalendarEnv.CLIENT_ID]?.trim() ?? '';
    const clientSecret =
      process.env[GoogleCalendarEnv.CLIENT_SECRET]?.trim() ?? '';
    const body = new URLSearchParams({
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: GoogleCalendarDefaults.GRANT_TYPE_REFRESH_TOKEN,
    });

    const response = await this.fetchWithTimeout(
      GoogleCalendarHosts.TOKEN_URL,
      {
        method: GoogleCalendarDefaults.HTTP_METHOD_POST,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
      true,
    );
    const json = (await response.json()) as { access_token: string };
    return json.access_token;
  }

  async revokeToken(token: string): Promise<void> {
    const body = new URLSearchParams({ token });
    await this.fetchWithTimeout(GoogleCalendarHosts.REVOKE_URL, {
      method: GoogleCalendarDefaults.HTTP_METHOD_POST,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
  }

  async createCalendar(
    accessToken: string,
    summary: string,
    timeZone: string,
  ): Promise<string> {
    const url = `${GoogleCalendarHosts.CALENDAR_API_BASE}/calendars`;
    const response = await this.fetchWithTimeout(url, {
      method: GoogleCalendarDefaults.HTTP_METHOD_POST,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary,
        description: GoogleCalendarDefaults.CALENDAR_DESCRIPTION,
        timeZone,
      }),
    });
    const json = (await response.json()) as { id: string };
    return json.id;
  }

  async upsertEvent(
    accessToken: string,
    calendarId: string,
    event: GoogleCalendarEventInput,
  ): Promise<void> {
    const encodedCal = encodeURIComponent(calendarId);
    const encodedEvent = encodeURIComponent(event.id);
    const baseUrl =
      `${GoogleCalendarHosts.CALENDAR_API_BASE}/calendars/${encodedCal}/events`;
    const payload = JSON.stringify(event);
    const headers = {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    };

    try {
      await this.fetchWithTimeout(`${baseUrl}/${encodedEvent}`, {
        method: GoogleCalendarDefaults.HTTP_METHOD_PUT,
        headers,
        body: payload,
      });
    } catch (error) {
      if (
        error instanceof GoogleCalendarClientError &&
        error.kind === GoogleCalendarClientErrorKind.CALENDAR_NOT_FOUND
      ) {
        await this.fetchWithTimeout(baseUrl, {
          method: GoogleCalendarDefaults.HTTP_METHOD_POST,
          headers,
          body: payload,
        });
        return;
      }
      throw error;
    }
  }

  async deleteEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
  ): Promise<void> {
    const encodedCal = encodeURIComponent(calendarId);
    const encodedEvent = encodeURIComponent(eventId);
    const url =
      `${GoogleCalendarHosts.CALENDAR_API_BASE}/calendars/${encodedCal}` +
      `/events/${encodedEvent}`;
    try {
      await this.fetchWithTimeout(url, {
        method: GoogleCalendarDefaults.HTTP_METHOD_DELETE,
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    } catch (error) {
      if (
        error instanceof GoogleCalendarClientError &&
        error.kind === GoogleCalendarClientErrorKind.CALENDAR_NOT_FOUND
      ) {
        return;
      }
      throw error;
    }
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    inspectOAuthError = false,
    attempt = 0,
  ): Promise<Response> {
    const timeoutMs = this.resolveTimeoutMs();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if (response.ok) {
        return response;
      }

      if (response.status === 404) {
        throw new GoogleCalendarClientError(
          GoogleCalendarClientErrorKind.CALENDAR_NOT_FOUND,
          GoogleCalendarErrorDetail.UPSTREAM_UNAVAILABLE,
        );
      }

      const bodyText = await response.text();
      // Google's reason names the misconfiguration and carries no credentials.
      this.logger.warn(
        `Google request rejected: status=${response.status} reason=${googleReason(bodyText)}`,
      );

      const delayMs = GoogleCalendarDefaults.RATE_LIMIT_BACKOFF_MS[attempt];
      if (delayMs !== undefined && isRateLimited(response.status, bodyText)) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        return this.fetchWithTimeout(url, init, inspectOAuthError, attempt + 1);
      }

      if (inspectOAuthError && (response.status === 400 || response.status === 401)) {
        if (bodyText.includes(GoogleCalendarDefaults.INVALID_GRANT_ERROR)) {
          throw new GoogleCalendarClientError(
            GoogleCalendarClientErrorKind.INVALID_GRANT,
            GoogleCalendarErrorDetail.INVALID_GRANT,
          );
        }
      }

      throw new GoogleCalendarClientError(
        GoogleCalendarClientErrorKind.UNAVAILABLE,
        GoogleCalendarErrorDetail.UPSTREAM_UNAVAILABLE,
      );
    } catch (error) {
      if (error instanceof GoogleCalendarClientError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new GoogleCalendarClientError(
          GoogleCalendarClientErrorKind.TIMEOUT,
          GoogleCalendarErrorDetail.UPSTREAM_TIMEOUT,
        );
      }
      throw new GoogleCalendarClientError(
        GoogleCalendarClientErrorKind.UNAVAILABLE,
        GoogleCalendarErrorDetail.UPSTREAM_UNAVAILABLE,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private resolveTimeoutMs(): number {
    const raw = process.env[GoogleCalendarEnv.TIMEOUT_MS]?.trim();
    if (!raw) {
      return GoogleCalendarDefaults.DEFAULT_TIMEOUT_MS;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return GoogleCalendarDefaults.DEFAULT_TIMEOUT_MS;
    }
    return parsed;
  }
}
