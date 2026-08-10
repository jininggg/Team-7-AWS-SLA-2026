/**
 * Disruption Ingestion Lambda handler.
 *
 * Handles:
 *  - POST /disruptions: Validate payload, compute geohash, store in DynamoDB with status "active"
 *  - PUT /disruptions/{disruptionId}/resolve: Update status to "resolved" with resolution timestamp
 *  - GET /disruptions?status=active: Query GSI for active disruptions (for dashboard)
 *
 * Requirements addressed: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 1.9
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "crypto";
import {
  TABLE_DISRUPTIONS,
  DISRUPTION_STATUS_ACTIVE,
  DISRUPTION_STATUS_RESOLVED,
} from "../../shared/constants";
import {
  validateDisruptionPayload,
  DisruptionPayload,
} from "../../shared/validation/disruption-validation";
import { encodeGeohash } from "../../shared/geohash";

// ─── DynamoDB Client ─────────────────────────────────────────────────────────
const ddbClient = new DynamoDBClient({});
const docClient = DynamoDBDocumentClient.from(ddbClient);

const TABLE_NAME = process.env.DISRUPTIONS_TABLE ?? TABLE_DISRUPTIONS;

// ─── Types ───────────────────────────────────────────────────────────────────
interface APIGatewayEvent {
  httpMethod: string;
  resource: string;
  pathParameters?: Record<string, string> | null;
  queryStringParameters?: Record<string, string> | null;
  body?: string | null;
}

interface APIGatewayResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────
function jsonResponse(statusCode: number, body: unknown): APIGatewayResponse {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
    },
    body: JSON.stringify(body),
  };
}

// ─── Handlers ────────────────────────────────────────────────────────────────

/**
 * POST /disruptions
 * Validate payload, compute geohash, store in DynamoDB with status "active" and generated UUID.
 */
async function handleCreateDisruption(event: APIGatewayEvent): Promise<APIGatewayResponse> {
  let payload: DisruptionPayload;
  try {
    payload = JSON.parse(event.body ?? "{}");
  } catch {
    return jsonResponse(400, { message: "Invalid JSON body" });
  }

  const validation = validateDisruptionPayload(payload);
  if (!validation.valid) {
    return jsonResponse(400, {
      message: "Validation failed",
      errors: validation.errors,
    });
  }

  const disruptionId = randomUUID();
  const geohash = encodeGeohash(
    payload.location!.latitude!,
    payload.location!.longitude!
  );

  const item = {
    disruptionId,
    geohash,
    status: DISRUPTION_STATUS_ACTIVE,
    latitude: payload.location!.latitude!,
    longitude: payload.location!.longitude!,
    disruptionType: payload.disruptionType!,
    timestamp: payload.timestamp!,
    description: payload.description ?? "",
    source: payload.source ?? "unknown",
    resolvedAt: null,
  };

  try {
    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: item,
      })
    );
  } catch (error) {
    console.error("DynamoDB write failure:", JSON.stringify(error));
    return jsonResponse(500, {
      message: "Internal server error: failed to store disruption record",
    });
  }

  return jsonResponse(201, item);
}

/**
 * PUT /disruptions/{disruptionId}/resolve
 * Lookup disruption, update status to "resolved" with resolution timestamp.
 * Returns 404 if disruption ID does not exist.
 */
async function handleResolveDisruption(event: APIGatewayEvent): Promise<APIGatewayResponse> {
  const disruptionId = event.pathParameters?.disruptionId;
  if (!disruptionId) {
    return jsonResponse(400, { message: "Missing disruptionId path parameter" });
  }

  // Check if disruption exists
  try {
    const getResult = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: { disruptionId },
      })
    );

    if (!getResult.Item) {
      return jsonResponse(404, {
        message: `Disruption with ID '${disruptionId}' not found`,
      });
    }
  } catch (error) {
    console.error("DynamoDB read failure:", JSON.stringify(error));
    return jsonResponse(500, { message: "Internal server error" });
  }

  // Update status to resolved
  const resolvedAt = new Date().toISOString();
  try {
    await docClient.send(
      new UpdateCommand({
        TableName: TABLE_NAME,
        Key: { disruptionId },
        UpdateExpression: "SET #status = :resolved, resolvedAt = :resolvedAt",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: {
          ":resolved": DISRUPTION_STATUS_RESOLVED,
          ":resolvedAt": resolvedAt,
        },
      })
    );
  } catch (error) {
    console.error("DynamoDB update failure:", JSON.stringify(error));
    return jsonResponse(500, { message: "Internal server error" });
  }

  return jsonResponse(200, {
    disruptionId,
    status: DISRUPTION_STATUS_RESOLVED,
    resolvedAt,
  });
}

/**
 * GET /disruptions?status=active
 * Query the geohash-status-index GSI for active disruptions.
 * Note: For a full scan of all active disruptions, we query without a geohash filter.
 * At MVP scale this uses a Scan with status filter — acceptable for small datasets.
 */
async function handleGetDisruptions(event: APIGatewayEvent): Promise<APIGatewayResponse> {
  const statusFilter = event.queryStringParameters?.status ?? DISRUPTION_STATUS_ACTIVE;

  try {
    // At MVP scale, scan with filter is acceptable. For production, use GSI query per geohash.
    const result = await docClient.send(
      new QueryCommand({
        TableName: TABLE_NAME,
        IndexName: "geohash-status-index",
        KeyConditionExpression: "#status = :status",
        ExpressionAttributeNames: { "#status": "status" },
        ExpressionAttributeValues: { ":status": statusFilter },
      })
    );

    return jsonResponse(200, {
      disruptions: result.Items ?? [],
      count: result.Count ?? 0,
    });
  } catch {
    // Fallback: if the GSI query fails (e.g., status is SK not PK), use Scan
    try {
      const { ScanCommand } = await import("@aws-sdk/lib-dynamodb");
      const scanResult = await docClient.send(
        new ScanCommand({
          TableName: TABLE_NAME,
          FilterExpression: "#status = :status",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: { ":status": statusFilter },
        })
      );

      return jsonResponse(200, {
        disruptions: scanResult.Items ?? [],
        count: scanResult.Count ?? 0,
      });
    } catch (scanError) {
      console.error("DynamoDB scan failure:", JSON.stringify(scanError));
      return jsonResponse(500, { message: "Internal server error" });
    }
  }
}

// ─── Main Handler (Router) ───────────────────────────────────────────────────
export async function handler(event: APIGatewayEvent): Promise<APIGatewayResponse> {
  const method = event.httpMethod;
  const resource = event.resource;

  try {
    // POST /disruptions
    if (method === "POST" && resource === "/disruptions") {
      return await handleCreateDisruption(event);
    }

    // PUT /disruptions/{disruptionId}/resolve
    if (method === "PUT" && resource === "/disruptions/{disruptionId}/resolve") {
      return await handleResolveDisruption(event);
    }

    // GET /disruptions
    if (method === "GET" && resource === "/disruptions") {
      return await handleGetDisruptions(event);
    }

    return jsonResponse(404, { message: "Not found" });
  } catch (error) {
    console.error("Unexpected error:", JSON.stringify(error));
    return jsonResponse(500, { message: "Internal server error" });
  }
}
