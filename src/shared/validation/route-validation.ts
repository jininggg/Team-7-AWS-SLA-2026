/**
 * Route validation utilities.
 *
 * Requirements addressed:
 *  - 4.3: Validate route data completeness (geometry, origin, destination, name, timestamp)
 *  - 4.4: Enforce max 10 saved routes per user
 *  - 4.5: Reject saves beyond the route limit with informative error
 */

export interface RouteLocation {
  address: string;
  latitude: number;
  longitude: number;
}

export interface SaveRouteInput {
  routeId: string;
  routeName: string;
  origin: RouteLocation;
  destination: RouteLocation;
  geometry: Array<[number, number]>;
  createdAt: string; // ISO 8601
}

export interface ValidationError {
  field: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

const MAX_SAVED_ROUTES = 10;

/**
 * Validates that a coordinate pair is a valid [lat, lng] tuple.
 */
function isValidCoordinate(coord: unknown): coord is [number, number] {
  return (
    Array.isArray(coord) &&
    coord.length === 2 &&
    typeof coord[0] === "number" &&
    typeof coord[1] === "number" &&
    !isNaN(coord[0]) &&
    !isNaN(coord[1])
  );
}

/**
 * Validates a RouteLocation object has required fields.
 */
function validateLocation(
  location: unknown,
  fieldPrefix: string
): ValidationError[] {
  const errors: ValidationError[] = [];

  if (!location || typeof location !== "object") {
    errors.push({
      field: fieldPrefix,
      message: `${fieldPrefix} is required and must be an object with address, latitude, and longitude`,
    });
    return errors;
  }

  const loc = location as Record<string, unknown>;

  if (!loc.address || typeof loc.address !== "string" || loc.address.trim().length === 0) {
    errors.push({
      field: `${fieldPrefix}.address`,
      message: `${fieldPrefix} address is required`,
    });
  }

  if (typeof loc.latitude !== "number" || isNaN(loc.latitude)) {
    errors.push({
      field: `${fieldPrefix}.latitude`,
      message: `${fieldPrefix} latitude must be a valid number`,
    });
  }

  if (typeof loc.longitude !== "number" || isNaN(loc.longitude)) {
    errors.push({
      field: `${fieldPrefix}.longitude`,
      message: `${fieldPrefix} longitude must be a valid number`,
    });
  }

  return errors;
}

/**
 * Validates that a route input has all required fields:
 *  - routeId (non-empty string)
 *  - routeName (non-empty string)
 *  - origin (address, latitude, longitude)
 *  - destination (address, latitude, longitude)
 *  - geometry (non-empty array of [lat, lng] coordinate pairs)
 *  - createdAt (non-empty string, ISO 8601 timestamp)
 */
export function validateRouteInput(input: unknown): ValidationResult {
  const errors: ValidationError[] = [];

  if (!input || typeof input !== "object") {
    return {
      valid: false,
      errors: [{ field: "body", message: "Request body must be a JSON object" }],
    };
  }

  const data = input as Record<string, unknown>;

  // routeId
  if (!data.routeId || typeof data.routeId !== "string" || data.routeId.trim().length === 0) {
    errors.push({
      field: "routeId",
      message: "Route ID is required and must be a non-empty string",
    });
  }

  // routeName
  if (!data.routeName || typeof data.routeName !== "string" || data.routeName.trim().length === 0) {
    errors.push({
      field: "routeName",
      message: "Route name is required and must be a non-empty string",
    });
  }

  // origin
  errors.push(...validateLocation(data.origin, "origin"));

  // destination
  errors.push(...validateLocation(data.destination, "destination"));

  // geometry
  if (!Array.isArray(data.geometry)) {
    errors.push({
      field: "geometry",
      message: "Route geometry is required and must be an array of coordinate pairs",
    });
  } else if (data.geometry.length === 0) {
    errors.push({
      field: "geometry",
      message: "Route geometry must contain at least one coordinate pair",
    });
  } else {
    const invalidIndex = data.geometry.findIndex((coord) => !isValidCoordinate(coord));
    if (invalidIndex !== -1) {
      errors.push({
        field: `geometry[${invalidIndex}]`,
        message: "Each geometry entry must be a [latitude, longitude] numeric pair",
      });
    }
  }

  // createdAt
  if (!data.createdAt || typeof data.createdAt !== "string" || data.createdAt.trim().length === 0) {
    errors.push({
      field: "createdAt",
      message: "Creation timestamp (createdAt) is required",
    });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Checks whether adding a new route would exceed the max-10 limit.
 */
export function canSaveRoute(currentRouteCount: number): ValidationResult {
  if (currentRouteCount >= MAX_SAVED_ROUTES) {
    return {
      valid: false,
      errors: [
        {
          field: "savedRoutes",
          message: `Maximum route limit (${MAX_SAVED_ROUTES}) reached. Delete an existing route before saving a new one.`,
        },
      ],
    };
  }
  return { valid: true, errors: [] };
}
