/**
 * User Route Management Lambda — Save, List, Delete routes.
 *
 * Endpoints:
 *  - POST /routes       → Save a new BFA route to the user's profile (max 10)
 *  - GET /routes        → List all saved routes for the authenticated user
 *  - DELETE /routes/{routeId} → Remove a saved route from the user's profile
 *
 * Routes are stored as an embedded list within the User Profile DynamoDB item.
 * Each route stores the full geometry (ordered array of coordinate pairs),
 * origin, destination, route name, and creation timestamp.
 *
 * Requirements addressed: 4.3, 4.4, 4.5, 4.6
 */

import {
  DynamoDBClient,
  GetItemCommand,
  UpdateItemCommand,
} from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import {
  validateRouteInput,
  canSaveRoute,
  SaveRouteInput,
  RouteLocation,
} from "../../shared/validation/route-validation";

// ─── Types ───────────────────────────────────────────────────────────────────────

interface APIGatewayProxyEvent {
  body: string | null;
  httpMethod: string;
  resource: string;
  path: string;
  pathParameters?: Record<string, string> | null;
  requestContext: {
    authorizer?: {
      claims?: Record<string, string>;
    };
  };
  headers: Record<string, string>;
}

interface APIGatewayProxyResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export interface SavedRoute {
  routeId: string;
  routeName: string;
  origin: RouteLocation;
  destination: RouteLocation;
  geometry: Array<[number, number]>;
  createdAt: string;
}

// ─── Configuration ───────────────────────────────────────────────────────────────

const ddb = new DynamoDBClient({});
const TABLE_NAME = process.env.USER_PROFILES_TABLE!;

const CORS_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
};

// ─── Helpers ─────────────────────────────────────────────────────────────────────

function response(statusCode: number, body: Record<string, unknown>): APIGatewayProxyResult {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  };
}

/**
 * Fetches the user profile from DynamoDB and returns the savedRoutes array.
 */
async function getUserProfile(userId: string): Promise<{ exists: boolean; savedRoutes: SavedRoute[] }> {
  const result = await ddb.send(
    new GetItemCommand({
      TableName: TABLE_NAME,
      Key: marshall({ userId }),
      ProjectionExpression: "savedRoutes",
    })
  );

  if (!result.Item) {
    return { exists: false, savedRoutes: [] };
  }

  const item = unmarshall(result.Item);
  return {
    exists: true,
    savedRoutes: (item.savedRoutes as SavedRoute[]) || [],
  };
}

// ─── Route Handlers ──────────────────────────────────────────────────────────────

/**
 * POST /routes — Save a new route to the user's profile.
 *
 * The route object (including routeId and createdAt) is provided by the client.
 * The userId is taken from the Cognito authorizer claims, NOT from the body.
 */
async function handleSaveRoute(userId: string, body: string | null): Promise<APIGatewayProxyResult> {
  if (!body) {
    return response(400, { error: "Request body is required" });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return response(400, { error: "Invalid JSON in request body" });
  }

  // Validate route input completeness
  const validation = validateRouteInput(parsed);
  if (!validation.valid) {
    return response(400, {
      error: "Route validation failed",
      details: validation.errors,
    });
  }

  const input = parsed as SaveRouteInput;

  // Fetch current routes to check limit
  const profile = await getUserProfile(userId);
  if (!profile.exists) {
    return response(404, { error: "User profile not found" });
  }

  const limitCheck = canSaveRoute(profile.savedRoutes.length);
  if (!limitCheck.valid) {
    return response(409, {
      error: "Route limit reached",
      details: limitCheck.errors,
    });
  }

  // Build the saved route object preserving full geometry
  const newRoute: SavedRoute = {
    routeId: input.routeId,
    routeName: input.routeName.trim(),
    origin: {
      address: input.origin.address,
      latitude: input.origin.latitude,
      longitude: input.origin.longitude,
    },
    destination: {
      address: input.destination.address,
      latitude: input.destination.latitude,
      longitude: input.destination.longitude,
    },
    geometry: input.geometry,
    createdAt: input.createdAt,
  };

  // Append to savedRoutes list in DynamoDB
  await ddb.send(
    new UpdateItemCommand({
      TableName: TABLE_NAME,
      Key: marshall({ userId }),
      UpdateExpression:
        "SET savedRoutes = list_append(if_not_exists(savedRoutes, :empty), :newRoute), updatedAt = :updatedAt",
      ExpressionAttributeValues: marshall({
        ":newRoute": [newRoute],
        ":empty": [],
        ":updatedAt": new Date().toISOString(),
      }),
      ConditionExpression: "attribute_exists(userId)",
    })
  );

  return response(201, {
    message: "Route saved successfully",
    route: newRoute,
  });
}

/**
 * GET /routes — List all saved routes for the authenticated user.
 * Returns an empty array if the user has no saved routes.
 */
async function handleListRoutes(userId: string): Promise<APIGatewayProxyResult> {
  const profile = await getUserProfile(userId);
  if (!profile.exists) {
    return response(404, { error: "User profile not found" });
  }

  return response(200, {
    routes: profile.savedRoutes,
    count: profile.savedRoutes.length,
  });
}

/**
 * DELETE /routes/{routeId} — Remove a saved route from the user's profile.
 *
 * Only removes the route from the authenticated user's profile.
 * After deletion the route is no longer stored, so it will not be
 * matched by the Route Matcher (ceases monitoring).
 */
async function handleDeleteRoute(userId: string, routeId: string): Promise<APIGatewayProxyResult> {
  const profile = await getUserProfile(userId);
  if (!profile.exists) {
    return response(404, { error: "User profile not found" });
  }

  const routeIndex = profile.savedRoutes.findIndex((r) => r.routeId === routeId);
  if (routeIndex === -1) {
    return response(404, { error: `Route '${routeId}' not found` });
  }

  // Remove the route at the identified index
  await ddb.send(
    new UpdateItemCommand({
      TableName: TABLE_NAME,
      Key: marshall({ userId }),
      UpdateExpression: `REMOVE savedRoutes[${routeIndex}] SET updatedAt = :updatedAt`,
      ExpressionAttributeValues: marshall({
        ":updatedAt": new Date().toISOString(),
      }),
      ConditionExpression: "attribute_exists(userId)",
    })
  );

  return response(200, {
    message: "Route deleted successfully",
    routeId,
  });
}

// ─── Main Handler ────────────────────────────────────────────────────────────────

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  try {
    // Extract userId from Cognito JWT claims — never from the request body
    const userId = event.requestContext.authorizer?.claims?.sub;
    if (!userId) {
      return response(401, { error: "Unauthorized: missing user identity" });
    }

    const method = event.httpMethod;
    const routeId = event.pathParameters?.routeId;

    // Route to appropriate handler based on HTTP method and path
    if (method === "POST" && !routeId) {
      return await handleSaveRoute(userId, event.body);
    }

    if (method === "GET" && !routeId) {
      return await handleListRoutes(userId);
    }

    if (method === "DELETE" && routeId) {
      return await handleDeleteRoute(userId, routeId);
    }

    return response(405, { error: "Method not allowed" });
  } catch (error: unknown) {
    if ((error as { name?: string }).name === "ConditionalCheckFailedException") {
      return response(404, { error: "User profile not found" });
    }

    console.error("Route management error:", error);
    return response(500, { error: "Internal server error" });
  }
}
