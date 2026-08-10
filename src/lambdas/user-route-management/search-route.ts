/**
 * User Route Management — Search Route Handler
 *
 * Endpoint: GET /routes/search?origin={address}&destination={address}
 *
 * Flow:
 *  1. Geocode origin and destination addresses via OneMap Search API
 *  2. If multiple results for either, return top 5 for user selection
 *  3. If zero results for either, return error prompting refinement
 *  4. Once coordinates resolved, call OneMap BFA Routing endpoint
 *  5. Return the route geometry and metadata to the caller
 *
 * Requirements addressed: 4.1, 4.2, 4.7, 4.8, 4.9
 */

import {
  resolveAddress,
  getBFARoute,
  GeocodedLocation,
  BFARouteResult,
} from "../../shared/onemap-client";

// ─── Types ───────────────────────────────────────────────────────────────────────

interface APIGatewayEvent {
  queryStringParameters?: Record<string, string | undefined> | null;
  headers?: Record<string, string | undefined>;
}

interface APIGatewayResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

interface SearchRouteSuccessResponse {
  status: "route_found";
  route: {
    origin: GeocodedLocation;
    destination: GeocodedLocation;
    routeGeometry: string;
    routeInstructions: unknown[];
    routeName: string[];
    totalTime: number;
    totalDistance: number;
    coordinates: Array<[number, number]>;
  };
}

interface SearchRouteSelectionResponse {
  status: "selection_required";
  field: "origin" | "destination" | "both";
  origin?: {
    resolved: boolean;
    locations?: GeocodedLocation[];
    message?: string;
  };
  destination?: {
    resolved: boolean;
    locations?: GeocodedLocation[];
    message?: string;
  };
}

interface SearchRouteErrorResponse {
  status: "error";
  message: string;
  field?: "origin" | "destination";
}

type SearchRouteResponse =
  | SearchRouteSuccessResponse
  | SearchRouteSelectionResponse
  | SearchRouteErrorResponse;

// ─── Helpers ─────────────────────────────────────────────────────────────────────

const CORS_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
};

function response(statusCode: number, body: SearchRouteResponse): APIGatewayResponse {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  };
}

// ─── Handler ─────────────────────────────────────────────────────────────────────

/**
 * Lambda handler for GET /routes/search
 *
 * Query parameters:
 *  - origin: The origin address string
 *  - destination: The destination address string
 *  - originLat, originLng: (optional) Pre-resolved origin coordinates
 *  - destLat, destLng: (optional) Pre-resolved destination coordinates
 *
 * When coordinates are provided directly (e.g., after user selects from
 * multiple geocoding results), geocoding is skipped for that endpoint.
 */
export async function handler(event: APIGatewayEvent): Promise<APIGatewayResponse> {
  const params = event.queryStringParameters;

  if (!params) {
    return response(400, {
      status: "error",
      message: "Missing query parameters. Provide 'origin' and 'destination' addresses.",
    });
  }

  const originAddress = params.origin;
  const destinationAddress = params.destination;
  const originLat = params.originLat ? parseFloat(params.originLat) : undefined;
  const originLng = params.originLng ? parseFloat(params.originLng) : undefined;
  const destLat = params.destLat ? parseFloat(params.destLat) : undefined;
  const destLng = params.destLng ? parseFloat(params.destLng) : undefined;

  // Validate that at least address or coordinates are provided for both endpoints
  const hasOriginCoords = originLat !== undefined && originLng !== undefined && !isNaN(originLat) && !isNaN(originLng);
  const hasDestCoords = destLat !== undefined && destLng !== undefined && !isNaN(destLat) && !isNaN(destLng);

  if (!originAddress && !hasOriginCoords) {
    return response(400, {
      status: "error",
      message: "Origin is required. Provide 'origin' address or 'originLat'/'originLng' coordinates.",
      field: "origin",
    });
  }

  if (!destinationAddress && !hasDestCoords) {
    return response(400, {
      status: "error",
      message: "Destination is required. Provide 'destination' address or 'destLat'/'destLng' coordinates.",
      field: "destination",
    });
  }

  // ─── Step 1: Resolve origin ──────────────────────────────────────────────────
  let resolvedOrigin: GeocodedLocation | null = null;
  let originNeedsSelection = false;
  let originLocations: GeocodedLocation[] | undefined;
  let originMessage: string | undefined;

  if (hasOriginCoords) {
    resolvedOrigin = {
      address: originAddress || `${originLat},${originLng}`,
      latitude: originLat!,
      longitude: originLng!,
      postalCode: "",
      building: "",
    };
  } else {
    try {
      const originResult = await resolveAddress(originAddress!);
      if (originResult.status === "none") {
        return response(400, {
          status: "error",
          message: originResult.message || "Origin address could not be found. Please refine your input.",
          field: "origin",
        });
      } else if (originResult.status === "multiple") {
        originNeedsSelection = true;
        originLocations = originResult.locations;
        originMessage = originResult.message;
      } else {
        // Single result — use it directly
        resolvedOrigin = originResult.locations[0];
      }
    } catch (err) {
      console.error("Geocoding error for origin:", err);
      return response(502, {
        status: "error",
        message: "Unable to geocode origin address. The geocoding service is temporarily unavailable.",
        field: "origin",
      });
    }
  }

  // ─── Step 2: Resolve destination ─────────────────────────────────────────────
  let resolvedDestination: GeocodedLocation | null = null;
  let destNeedsSelection = false;
  let destLocations: GeocodedLocation[] | undefined;
  let destMessage: string | undefined;

  if (hasDestCoords) {
    resolvedDestination = {
      address: destinationAddress || `${destLat},${destLng}`,
      latitude: destLat!,
      longitude: destLng!,
      postalCode: "",
      building: "",
    };
  } else {
    try {
      const destResult = await resolveAddress(destinationAddress!);
      if (destResult.status === "none") {
        return response(400, {
          status: "error",
          message: destResult.message || "Destination address could not be found. Please refine your input.",
          field: "destination",
        });
      } else if (destResult.status === "multiple") {
        destNeedsSelection = true;
        destLocations = destResult.locations;
        destMessage = destResult.message;
      } else {
        resolvedDestination = destResult.locations[0];
      }
    } catch (err) {
      console.error("Geocoding error for destination:", err);
      return response(502, {
        status: "error",
        message: "Unable to geocode destination address. The geocoding service is temporarily unavailable.",
        field: "destination",
      });
    }
  }

  // ─── Step 3: If either needs selection, return choices ───────────────────────
  if (originNeedsSelection || destNeedsSelection) {
    const selectionResponse: SearchRouteSelectionResponse = {
      status: "selection_required",
      field: originNeedsSelection && destNeedsSelection
        ? "both"
        : originNeedsSelection
          ? "origin"
          : "destination",
    };

    if (originNeedsSelection) {
      selectionResponse.origin = {
        resolved: false,
        locations: originLocations,
        message: originMessage,
      };
    } else {
      selectionResponse.origin = { resolved: true };
    }

    if (destNeedsSelection) {
      selectionResponse.destination = {
        resolved: false,
        locations: destLocations,
        message: destMessage,
      };
    } else {
      selectionResponse.destination = { resolved: true };
    }

    return response(300, selectionResponse);
  }

  // ─── Step 4: Call BFA Routing ────────────────────────────────────────────────
  if (!resolvedOrigin || !resolvedDestination) {
    return response(500, {
      status: "error",
      message: "Internal error resolving coordinates.",
    });
  }

  let routeResult: BFARouteResult;
  try {
    routeResult = await getBFARoute(
      resolvedOrigin.latitude,
      resolvedOrigin.longitude,
      resolvedDestination.latitude,
      resolvedDestination.longitude
    );
  } catch (err) {
    console.error("BFA routing error:", err);
    return response(503, {
      status: "error",
      message: "Routing is temporarily unavailable. Please try again later.",
    });
  }

  // ─── Step 5: Return successful route ─────────────────────────────────────────
  return response(200, {
    status: "route_found",
    route: {
      origin: resolvedOrigin,
      destination: resolvedDestination,
      routeGeometry: routeResult.routeGeometry,
      routeInstructions: routeResult.routeInstructions,
      routeName: routeResult.routeName,
      totalTime: routeResult.totalTime,
      totalDistance: routeResult.totalDistance,
      coordinates: routeResult.coordinates,
    },
  });
}
