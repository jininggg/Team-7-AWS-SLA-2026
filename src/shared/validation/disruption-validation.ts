/**
 * Disruption payload validation logic.
 *
 * Requirements addressed:
 *  - 1.1: Validate location (lat/lng within Singapore bounds), disruption type
 *         from enumerated set, and ISO 8601 timestamp
 *  - 1.2: Return field-level error details for any validation failures
 */

import {
  SG_LAT_MIN,
  SG_LAT_MAX,
  SG_LNG_MIN,
  SG_LNG_MAX,
  DISRUPTION_TYPES,
  DisruptionType,
} from "../constants";

// Re-use the same validation interfaces established in caregiver-validation
export interface ValidationError {
  field: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

/**
 * The expected shape of an incoming disruption report payload.
 */
export interface DisruptionPayload {
  location?: {
    latitude?: number;
    longitude?: number;
  };
  disruptionType?: string;
  timestamp?: string;
  description?: string;
  source?: string;
}

/**
 * ISO 8601 regex — matches formats like:
 *   2025-01-15T08:30:00Z
 *   2025-01-15T08:30:00+08:00
 *   2025-01-15T08:30:00.123Z
 *   2025-01-15
 *
 * We also confirm the value parses to a valid Date to catch things like Feb 30.
 */
const ISO_8601_REGEX =
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?)?$/;

/**
 * Validates an ISO 8601 timestamp string.
 * Returns true only if the string matches the ISO 8601 format AND represents a real date.
 * Guards against JavaScript's Date silently rolling invalid dates forward
 * (e.g., Feb 30 → March 2) by constructing a UTC date from extracted components
 * and verifying the components survive the round-trip unchanged.
 */
function isValidIso8601(value: string): boolean {
  if (!ISO_8601_REGEX.test(value)) {
    return false;
  }

  // Extract year, month, day from the string (always the first 10 chars: YYYY-MM-DD)
  const year = parseInt(value.substring(0, 4), 10);
  const month = parseInt(value.substring(5, 7), 10);
  const day = parseInt(value.substring(8, 10), 10);

  // Validate the date components independently of timezone offset.
  // Construct a UTC date from extracted components and check for rollover.
  // This avoids the problem where a timezone offset causes the UTC day to differ
  // from the local day in the input string.
  const testDate = new Date(Date.UTC(year, month - 1, day));
  if (isNaN(testDate.getTime())) {
    return false;
  }

  // If Date rolled the values (e.g., Feb 30 → Mar 2), the components won't match
  if (
    testDate.getUTCFullYear() !== year ||
    testDate.getUTCMonth() + 1 !== month ||
    testDate.getUTCDate() !== day
  ) {
    return false;
  }

  // Also verify the full string parses without NaN (catches malformed time portions)
  const fullDate = new Date(value);
  return !isNaN(fullDate.getTime());
}

/**
 * Validates a disruption report payload.
 *
 * Checks:
 *  - location.latitude is present and within [1.15, 1.47]
 *  - location.longitude is present and within [103.60, 104.05]
 *  - disruptionType is present and one of the enumerated set
 *  - timestamp is present and in valid ISO 8601 format
 *
 * Returns a ValidationResult with field-level errors for any failures.
 */
export function validateDisruptionPayload(payload: DisruptionPayload): ValidationResult {
  const errors: ValidationError[] = [];

  // ─── Location validation ─────────────────────────────────────────────────────
  if (!payload.location) {
    errors.push({
      field: "location",
      message: "Location is required",
    });
  } else {
    // Latitude
    if (payload.location.latitude === undefined || payload.location.latitude === null) {
      errors.push({
        field: "location.latitude",
        message: "Latitude is required",
      });
    } else if (
      typeof payload.location.latitude !== "number" ||
      isNaN(payload.location.latitude)
    ) {
      errors.push({
        field: "location.latitude",
        message: "Latitude must be a valid number",
      });
    } else if (
      payload.location.latitude < SG_LAT_MIN ||
      payload.location.latitude > SG_LAT_MAX
    ) {
      errors.push({
        field: "location.latitude",
        message: `Latitude must be between ${SG_LAT_MIN} and ${SG_LAT_MAX} (Singapore bounds)`,
      });
    }

    // Longitude
    if (payload.location.longitude === undefined || payload.location.longitude === null) {
      errors.push({
        field: "location.longitude",
        message: "Longitude is required",
      });
    } else if (
      typeof payload.location.longitude !== "number" ||
      isNaN(payload.location.longitude)
    ) {
      errors.push({
        field: "location.longitude",
        message: "Longitude must be a valid number",
      });
    } else if (
      payload.location.longitude < SG_LNG_MIN ||
      payload.location.longitude > SG_LNG_MAX
    ) {
      errors.push({
        field: "location.longitude",
        message: `Longitude must be between ${SG_LNG_MIN} and ${SG_LNG_MAX} (Singapore bounds)`,
      });
    }
  }

  // ─── Disruption type validation ──────────────────────────────────────────────
  if (!payload.disruptionType) {
    errors.push({
      field: "disruptionType",
      message: "Disruption type is required",
    });
  } else if (!(DISRUPTION_TYPES as readonly string[]).includes(payload.disruptionType)) {
    errors.push({
      field: "disruptionType",
      message: `Disruption type must be one of: ${DISRUPTION_TYPES.join(", ")}`,
    });
  }

  // ─── Timestamp validation ────────────────────────────────────────────────────
  if (!payload.timestamp) {
    errors.push({
      field: "timestamp",
      message: "Timestamp is required",
    });
  } else if (!isValidIso8601(payload.timestamp)) {
    errors.push({
      field: "timestamp",
      message: "Timestamp must be in valid ISO 8601 format (e.g. 2025-01-15T08:30:00Z)",
    });
  }

  return { valid: errors.length === 0, errors };
}
