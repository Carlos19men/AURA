import { registerDecorator, type ValidationOptions } from 'class-validator';
import { isArbitraryUrlOrUnsafeReference } from '../../domain/document-reference.js';
import {
  SAFE_DOCUMENT_REFERENCE_VALIDATOR_NAME,
  ValidationMessage,
} from '../../syncacademia.constants.js';

/**
 * Class-validator decorator requiring an authorized opaque documentId and
 * rejecting arbitrary URLs, schemes, or filesystem paths.
 */
export function IsSafeDocumentReference(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (object: object, propertyName: string | symbol) => {
    registerDecorator({
      name: SAFE_DOCUMENT_REFERENCE_VALIDATOR_NAME,
      target: object.constructor,
      propertyName: String(propertyName),
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return (
            typeof value === 'string' && !isArbitraryUrlOrUnsafeReference(value)
          );
        },
        defaultMessage(): string {
          return ValidationMessage.UNSAFE_DOCUMENT_REFERENCE;
        },
      },
    });
  };
}
