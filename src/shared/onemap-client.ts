/**
 * OneMap API Client
 *
 * Handles authentication, geocoding (search), and BFA routing
 * against the OneMap Singapore REST API.
 *
 * Reference: https://www.onemap.gov.sg/apidocs/
 */

const ONEMAP_BASE_URL = "https://www.onemap.gov.sg";

// ─── Types ───────────────────────────────────────────────────────────────────────

export interface OneMapTokenResponse {
  access_token: string;
  expiry_timestamp: string;
}

export interface OneMapSearchResult {
  SEARCHVAL: string;
  BLK_NO: string;
  ROAD_NAME: string;
  BUILDING: string;
  ADDRESS: string;
  POSTAL: string;
  X: string;
  Y: string;
  LATITUDE: string;
  LONGITUDE: string;
}

export interface OneMapSearchResponse {
  found: number;
  totalNumPages: number;
  pageNum: number;
  results: OneMapSearchResult[];
}

export interface OneMapRouteResponse {
  status_message: string;
  status: number;
  route_geometry: string;
  route_instructions: unknown[];
  route_name: string[];
  route_summary: {
    start_point: string;
    end_point: string;
    total_time: number;
    total_distance: number;
  };
}

export interface GeocodedLocation {
  address: string;
  latitude: number;
  longitude: number;
  postalCode: string;
  building: string;
}

export interface BFARouteResult {
  routeGeometry: string;
  routeInstructions: unknown[];
  routeName: string[];
  totalTime: number;
  totalDistance: number;
  coordinates: Array<[number, number]>;
}

// ─── Token Management ────────────────────────────────────────────────────────────

let cachedToken: string | null = null;
let tokenExpiry: number = 0;

/**
 * Retrieves a valid OneMap access token.
 * Caches the token and refreshes it when expired.
 * Credentials are sourced from environment variables:
 *   ONEMAP_EMAIL, ONEMAP_PASSWORD
 */
export async function getOneMapToken(): Promise<string> {
  const now = Date.now();

  // Return cached token if still valid (with 5-minute buffer)
  if (cachedToken && tokenExpiry > now + 5 * 60 * 1000) {
    return cachedToken;
  }

  const email = process.env.ONEMAP_EMAIL;
  const password = process.env.ONEMAP_PASSWORD;

  if (!email || !password) {
    throw new Error(
      "OneMap credentials not configured. Set ONEMAP_EMAIL and ONEMAP_PASSWORD environment variables."
    );
  }

  const response = await fetch(`${ONEMAP_BASE_URL}/api/auth/post/getToken`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });

  if (!response.ok) {
    throw new Error(
      `OneMap authentication failed: ${response.status} ${response.statusText}`
    );
  }

  const data = (await response.json()) as OneMapTokenResponse;
  cachedToken = data.access_token;
  // Token is valid for 3 days; parse the expiry timestamp
  tokenExpiry = new Date(data.expiry_timestamp).getTime();

  return cachedToken;
}

// ─── Geocoding (Search) ──────────────────────────────────────────────────────────

/**
 * Geocodes an address query using OneMap's Search API.
 * The search endpoint does NOT require authentication.
 *
 * @param searchValue - The address, postal code, or location name to geocode.
 * @returns The raw search response from OneMap.
 */
export async function geocodeAddress(
  searchValue: string
): Promise<OneMapSearchResponse> {
  const params = new URLSearchParams({
    searchVal: searchValue,
    returnGeom: "Y",
    getAddrDetails: "Y",
    pageNum: "1",
  });

  const response = await fetch(
    `${ONEMAP_BASE_URL}/api/common/elastic/search?${params.toString()}`
  );

  if (!response.ok) {
    throw new Error(
      `OneMap geocoding request failed: ${response.status} ${response.statusText}`
    );
  }

  return (await response.json()) as OneMapSearchResponse;
}

/**
 * Resolves an address to geographic coordinates.
 * Handles multiple/zero results as specified:
 *  - Multiple results: returns top 5 for user selection
 *  - Zero results: throws an error prompting the user to refine input
 *
 * @param address - The address string to resolve.
 * @returns An object containing resolved locations or an error indication.
 */
export async function resolveAddress(address: string): Promise<{
  status: "single" | "multiple" | "none";
  locations: GeocodedLocation[];
  message?: string;
}> {
  const searchResponse = await geocodeAddress(address);

  if (searchResponse.found === 0 || searchResponse.results.length === 0) {
    return {
      status: "none",
      locations: [],
      message:
        "No results found for the provided address. Please refine your input and try again.",
    };
  }

  const locations: GeocodedLocation[] = searchResponse.results
    .slice(0, 5)
    .map((r) => ({
      address: r.ADDRESS,
      latitude: parseFloat(r.LATITUDE),
      longitude: parseFloat(r.LONGITUDE),
      postalCode: r.POSTAL,
      building: r.BUILDING,
    }));

  if (searchResponse.results.length === 1) {
    return { status: "single", locations };
  }

  return {
    status: "multiple",
    locations,
    message:
      "Multiple results found. Please select one of the following locations.",
  };
}

// ─── BFA Routing ─────────────────────────────────────────────────────────────────

/**
 * Decodes an encoded polyline string (Google Polyline Encoding) into
 * an array of [latitude, longitude] coordinate pairs.
 */
export function decodePolyline(encoded: string): Array<[number, number]> {
  const coordinates: Array<[number, number]> = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte: number;

    // Decode latitude
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const deltaLat = result & 1 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    // Decode longitude
    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    const deltaLng = result & 1 ? ~(result >> 1) : result >> 1;
    lng += deltaLng;

    coordinates.push([lat / 1e5, lng / 1e5]);
  }

  return coordinates;
}

/**
 * Requests a Barrier-Free Access (BFA) route from OneMap.
 * Uses the walk routeType which provides the BFA-compatible pedestrian route.
 *
 * Note: OneMap's routing service requires authentication.
 *
 * @param startLat - Origin latitude
 * @param startLng - Origin longitude
 * @param endLat - Destination latitude
 * @param endLng - Destination longitude
 * @returns The parsed BFA route result.
 */
export async function getBFARoute(
  startLat: number,
  startLng: number,
  endLat: number,
  endLng: number
): Promise<BFARouteResult> {
  const token = await getOneMapToken();

  const params = new URLSearchParams({
    start: `${startLat},${startLng}`,
    end: `${endLat},${endLng}`,
    routeType: "walk",
    token,
  });

  const url = `${ONEMAP_BASE_URL}/api/public/routingsvc/route?${params.toString()}`;

  // Retry up to 2 times with 2s timeout per attempt (per design error handling)
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);

      const response = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(
          `OneMap BFA routing request failed: ${response.status} ${response.statusText}`
        );
      }

      const data = (await response.json()) as OneMapRouteResponse;

      if (data.status !== 0) {
        throw new Error(
          `OneMap routing error: ${data.status_message || "Unknown error"}`
        );
      }

      const coordinates = decodePolyline(data.route_geometry);

      return {
        routeGeometry: data.route_geometry,
        routeInstructions: data.route_instructions,
        routeName: data.route_name,
        totalTime: data.route_summary.total_time,
        totalDistance: data.route_summary.total_distance,
        coordinates,
      };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      // Don't retry on abort (timeout) unless we have attempts left
      if (attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  }

  throw new Error(
    `OneMap BFA routing unavailable after 3 attempts: ${lastError?.message}`
  );
}

/**
 * Clears the cached OneMap token.
 * Useful for testing or when credentials are rotated.
 */
export function clearTokenCache(): void {
  cachedToken = null;
  tokenExpiry = 0;
}
