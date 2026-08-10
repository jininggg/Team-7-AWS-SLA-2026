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
interface APIGatewayEvent {
    queryStringParameters?: Record<string, string | undefined> | null;
    headers?: Record<string, string | undefined>;
}
interface APIGatewayResponse {
    statusCode: number;
    headers: Record<string, string>;
    body: string;
}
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
export declare function handler(event: APIGatewayEvent): Promise<APIGatewayResponse>;
export {};
