import {
  extractSameOriginNextLink,
  normalizeCanvasAssignments,
} from './canvas.policy.js';

describe('canvas.policy', () => {
  it('should follow next link when Link header matches the allowed origin', () => {
    // Arrange
    const header =
      '<https://modulo7.ucab.edu.ve/api/v1/courses?page=2>; rel="next"';

    // Act
    const result = extractSameOriginNextLink(
      header,
      'https://modulo7.ucab.edu.ve',
    );

    // Assert
    expect(result.rejected).toBe(false);
    expect(result.nextUrl).toBe(
      'https://modulo7.ucab.edu.ve/api/v1/courses?page=2',
    );
  });

  it('should reject next link when Link header points to a different origin', () => {
    // Arrange
    const header = '<https://evil.example.com/api/v1/courses?page=2>; rel="next"';

    // Act
    const result = extractSameOriginNextLink(
      header,
      'https://modulo7.ucab.edu.ve',
    );

    // Assert
    expect(result.rejected).toBe(true);
    expect(result.nextUrl).toBeNull();
  });

  it('should filter out unpublished and dateless assignments when normalizing', () => {
    // Arrange
    const course = { id: 10, name: 'Cálculo I' };
    const raw = [
      { id: 1, name: 'Parcial 1', due_at: '2026-01-15T14:00:00Z', published: true },
      { id: 2, name: 'Borrador', due_at: '2026-01-16T14:00:00Z', published: false },
      { id: 3, name: 'Sin fecha', due_at: null, published: true },
    ];

    // Act
    const normalized = normalizeCanvasAssignments(course, raw);

    // Assert
    expect(normalized).toHaveLength(1);
    expect(normalized[0].canvasAssignmentId).toBe('1');
    expect(normalized[0].canvasCourseId).toBe('10');
    expect(normalized[0].title).toBe('Parcial 1');
  });
});
