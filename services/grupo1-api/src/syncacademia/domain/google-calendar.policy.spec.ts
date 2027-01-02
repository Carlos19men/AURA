import {
  GOOGLE_CALENDAR_SCOPE,
  GoogleCalendarDefaults,
  GoogleCalendarHosts,
} from '../google-calendar.constants.js';
import {
  buildAuthorizationUrl,
  buildClassGoogleEvent,
  buildDeadlineGoogleEvent,
  toBase32HexId,
} from './google-calendar.policy.js';

describe('google-calendar.policy', () => {
  it('should generate deterministic lowercase base32hex event ids when given same seed', () => {
    // Arrange
    const seed = 'class-1:1:08:00';

    // Act
    const first = toBase32HexId(
      GoogleCalendarDefaults.EVENT_ID_PREFIX_CLASS,
      seed,
    );
    const second = toBase32HexId(
      GoogleCalendarDefaults.EVENT_ID_PREFIX_CLASS,
      seed,
    );

    // Assert
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-v]+$/);
  });

  it('should build authorization url with minimal scope and offline consent when called', () => {
    // Arrange
    const state = 'random-state-value';

    // Act
    const raw = buildAuthorizationUrl({
      clientId: 'client-123',
      redirectUri: 'http://localhost:3001/calendar/google/callback',
      state,
    });
    const url = new URL(raw);

    // Assert
    expect(raw.startsWith(GoogleCalendarHosts.AUTH_URL)).toBe(true);
    expect(url.searchParams.get('scope')).toBe(GOOGLE_CALENDAR_SCOPE);
    expect(url.searchParams.get('access_type')).toBe(
      GoogleCalendarDefaults.OAUTH_ACCESS_TYPE,
    );
    expect(url.searchParams.get('prompt')).toBe(
      GoogleCalendarDefaults.OAUTH_PROMPT,
    );
    expect(url.searchParams.get('state')).toBe(state);
  });

  it('should build weekly recurring class event with exdate when non-teaching date falls on class', () => {
    // Arrange
    const now = new Date();
    const startsOn = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const endsOn = new Date(startsOn.getTime() + 14 * 86_400_000);
    const dayOfWeek = startsOn.getUTCDay() === 0 ? 7 : startsOn.getUTCDay();
    const holiday = new Date(startsOn.getTime() + 7 * 86_400_000);

    // Act
    const event = buildClassGoogleEvent(
      {
        id: 'cls-1',
        title: 'Calculo I',
        dayOfWeek,
        startLocalTime: '08:00',
        endLocalTime: '10:00',
        timeZone: GoogleCalendarDefaults.TIME_ZONE,
        startsOn,
        endsOn,
        room: 'A-101',
        teacher: 'Prof. Ada',
        periodEndsAt: endsOn,
      },
      [{ startAt: holiday, endAt: holiday }],
    );

    // Assert
    expect(event.summary).toBe('Calculo I');
    expect(event.start.timeZone).toBe(GoogleCalendarDefaults.TIME_ZONE);
    expect(event.recurrence?.[0]).toMatch(/^RRULE:FREQ=WEEKLY;UNTIL=/);
    expect(event.recurrence?.[1]).toMatch(/^EXDATE;TZID=America\/Caracas:/);
  });

  it('should build deadline event with course and link when htmlUrl is present', () => {
    // Arrange
    const dueAt = new Date(Date.now() + 3 * 86_400_000);

    // Act
    const event = buildDeadlineGoogleEvent({
      canvasCourseId: '101',
      canvasAssignmentId: '202',
      canvasCourseName: 'Cloud Computing',
      title: 'Lab 2',
      dueAt,
      htmlUrl: 'https://modulo7.ucab.edu.ve/courses/101/assignments/202',
    });

    // Assert
    expect(event.id).toMatch(/^aurad[0-9a-v]+$/);
    expect(event.summary).toBe('Lab 2 (Cloud Computing)');
    expect(event.description).toContain(
      'https://modulo7.ucab.edu.ve/courses/101/assignments/202',
    );
  });
});
