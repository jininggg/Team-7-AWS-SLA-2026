/**
 * Caregiver Management Lambda.
 *
 * Handles PUT /profile/caregivers — update the user's caregiver list.
 * Validates contacts (E.164 phone or email) and enforces the max-3 limit.
 *
 * Requirements addressed:
 *  - 7.4: Validate E.164 phone or standard email format
 *  - 7.5: Return field-level errors on invalid contact
 *  - 7.6: Allow up to 3 caregivers
 *  - 7.7: Reject additions beyond the limit
 */

import { DynamoDBClient, UpdateItemCommand, GetItemCommand } from "@aws-sdk/client-dynamodb";
import { marshall, unmarshall } from "@aws-sdk/util-dynamodb";
import {
  CaregiverContact,
  validateCaregiverList,
} from "../../shared/validation/caregiver-validation";

const ddb = new DynamoDBClient({});
const TABLE_NAME = process.env.USER_PROFILES_TABLE!;

interface APIGatewayProxyEvent {
  body: string | null;
  requestContext: {
    authorizer?: {
      claims?: Record<string, string>;
    };
  };
  headers: Record<string, string>;
  httpMethod: string;
  path: string;
}

interface APIGatewayProxyResult {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

const CORS_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type,Authorization",
};

export async function handler(event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> {
  try {
    // Extract userId from Cognito JWT claims
    const userId = event.requestContext.authorizer?.claims?.sub;
    if (!userId) {
      return response(401, { error: "Unauthorized: missing user identity" });
    }

    if (!event.body) {
      return response(400, { error: "Request body is required" });
    }

    const body = JSON.parse(event.body);
    const caregivers: CaregiverContact[] = body.caregivers;

    if (!Array.isArray(caregivers)) {
      return response(400, {
        error: "Invalid request: 'caregivers' must be an array",
      });
    }

    // Validate all caregiver contacts and enforce max-3 limit
    const validation = validateCaregiverList(caregivers);
    if (!validation.valid) {
      return response(400, {
        error: "Caregiver validation failed",
        details: validation.errors,
      });
    }

    // Update the user profile with the new caregiver list
    await ddb.send(
      new UpdateItemCommand({
        TableName: TABLE_NAME,
        Key: marshall({ userId }),
        UpdateExpression: "SET caregivers = :caregivers, updatedAt = :updatedAt",
        ExpressionAttributeValues: marshall({
          ":caregivers": caregivers,
          ":updatedAt": new Date().toISOString(),
        }),
        ConditionExpression: "attribute_exists(userId)",
      })
    );

    return response(200, {
      message: "Caregivers updated successfully",
      caregivers,
    });
  } catch (error: unknown) {
    if ((error as { name?: string }).name === "ConditionalCheckFailedException") {
      return response(404, { error: "User profile not found" });
    }

    console.error("Error updating caregivers:", error);
    return response(500, { error: "Internal server error" });
  }
}

function response(statusCode: number, body: Record<string, unknown>): APIGatewayProxyResult {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  };
}
