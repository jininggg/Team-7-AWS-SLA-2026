/**
 * OneMap API Client
 *
 * Handles authentication, geocoding (search), and BFA routing
 * against the OneMap Singapore REST API.
 *
 * Reference: https://www.onemap.gov.sg/apidocs/
 */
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
/**
 * Retrieves a valid OneMap access token.
 * Caches the token and refreshes it when expired.
 * Credentials are sourced from environment variables:
 *   ONEMAP_EMAIL, ONEMAP_PASSWORD
 */
export declare function getOneMapToken(): Promise<string>;
/**
 * Geocodes an address query using OneMap's Search API.
 * The search endpoint does NOT require authentication.
 *
 * @param searchValue - The address, postal code, or location name to geocode.
 * @returns The raw search response from OneMap.
 */
export declare function geocodeAddress(searchValue: string): Promise<OneMapSearchResponse>;
/**
 * Resolves an address to geographic coordinates.
 * Handles multiple/zero results as specified:
 *  - Multiple results: returns top 5 for user selection
 *  - Zero results: throws an error prompting the user to refine input
 *
 * @param address - The address string to resolve.
 * @returns An object containing resolved locations or an error indication.
 */
export declare function resolveAddress(address: string): Promise<{
    status: "single" | "multiple" | "none";
    locations: GeocodedLocation[];
    message?: string;
}>;
/**
 * Decodes an encoded polyline string (Google Polyline Encoding) into
 * an array of [latitude, longitude] coordinate pairs.
 */
export declare function decodePolyline(encoded: string): Array<[number, number]>;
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
export declare function getBFARoute(startLat: number, startLng: number, endLat: number, endLng: number): Promise<BFARouteResult>;
/**
 * Clears the cached OneMap token.
 * Useful for testing or when credentials are rotated.
 */
export declare function clearTokenCache(): void;
