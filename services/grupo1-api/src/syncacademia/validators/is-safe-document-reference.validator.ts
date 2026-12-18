import { registerDecorator, ValidationOptions } from 'class-validator';

const UNSAFE_SCHEME_PATTERN = /^(https?|ftp|file|data|javascript|blob):/i;
const SAFE_DOCUMENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/**
 * Verifica si una referencia intenta inyectar una URL arbitraria, ruta o traversal.
 */
export function isArbitraryUrlOrUnsafeReference(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return true;
  }
  if (
    UNSAFE_SCHEME_PATTERN.test(trimmed) ||
    trimmed.startsWith('//') ||
    trimmed.includes('://') ||
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    /\s/.test(trimmed)
  ) {
    return true;
  }
  return !SAFE_DOCUMENT_ID_PATTERN.test(trimmed);
}

/**
 * Validador de class-validator que exige un documentId opaco seguro y rechaza URLs arbitrarias.
 */
export function IsSafeDocumentReference(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: 'isSafeDocumentReference',
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return (
            typeof value === 'string' &&
            !isArbitraryUrlOrUnsafeReference(value)
          );
        },
        defaultMessage(): string {
          return 'documentId must be an authorized opaque reference and must not be an arbitrary URL or path';
        },
      },
    });
  };
}
