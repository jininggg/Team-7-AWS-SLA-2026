/**
 * Caregiver contact validation utilities.
 *
 * Requirements addressed:
 *  - 7.4: Validate E.164 phone or standard email format
 *  - 7.5: Return field-level errors on invalid contact
 *  - 7.6: Max 3 caregivers per user
 */

export interface CaregiverContact {
  name: string;
  phone?: string;
  email?: string;
}

export interface ValidationError {
  field: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

/**
 * E.164 international phone format: +[country code][subscriber number]
 * Total length between 8 and 15 digits (including country code), prefixed with +.
 */
const E164_REGEX = /^\+[1-9]\d{6,14}$/;

/**
 * Standard email format: local-part@domain
 * Simplified but compliant check — covers the vast majority of valid addresses.
 */
const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

const MAX_CAREGIVERS = 3;

/**
 * Validates a single caregiver contact.
 * A valid contact must have at least one of: a valid E.164 phone or a valid email.
 */
export function validateCaregiverContact(contact: CaregiverContact): ValidationResult {
  const errors: ValidationError[] = [];

  if (!contact.name || contact.name.trim().length === 0) {
    errors.push({ field: "name", message: "Caregiver name is required" });
  }

  const hasPhone = contact.phone !== undefined && contact.phone !== null && contact.phone !== "";
  const hasEmail = contact.email !== undefined && contact.email !== null && contact.email !== "";

  if (!hasPhone && !hasEmail) {
    errors.push({
      field: "contact",
      message: "At least one contact method (phone or email) is required",
    });
  }

  if (hasPhone && !E164_REGEX.test(contact.phone!)) {
    errors.push({
      field: "phone",
      message: "Phone number must be in E.164 international format (e.g. +6591234567)",
    });
  }

  if (hasEmail && !EMAIL_REGEX.test(contact.email!)) {
    errors.push({
      field: "email",
      message: "Email must be a valid address in the format local-part@domain",
    });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validates a list of caregivers, including the max-3 limit.
 * Returns aggregate validation result with per-caregiver error context.
 */
export function validateCaregiverList(
  caregivers: CaregiverContact[]
): ValidationResult {
  const errors: ValidationError[] = [];

  if (caregivers.length > MAX_CAREGIVERS) {
    errors.push({
      field: "caregivers",
      message: `Maximum ${MAX_CAREGIVERS} caregivers allowed. You have ${caregivers.length}.`,
    });
    return { valid: false, errors };
  }

  for (let i = 0; i < caregivers.length; i++) {
    const result = validateCaregiverContact(caregivers[i]);
    if (!result.valid) {
      for (const err of result.errors) {
        errors.push({
          field: `caregivers[${i}].${err.field}`,
          message: err.message,
        });
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Checks if adding a new caregiver would exceed the limit.
 */
export function canAddCaregiver(currentCount: number): ValidationResult {
  if (currentCount >= MAX_CAREGIVERS) {
    return {
      valid: false,
      errors: [
        {
          field: "caregivers",
          message: `Maximum caregiver limit (${MAX_CAREGIVERS}) has been reached`,
        },
      ],
    };
  }
  return { valid: true, errors: [] };
}
