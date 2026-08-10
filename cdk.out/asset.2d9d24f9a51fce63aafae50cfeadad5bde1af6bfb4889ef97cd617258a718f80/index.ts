/**
 * Cognito Post-Confirmation Trigger Lambda.
 *
 * Fires after a user successfully confirms their account (email/phone verification).
 * Creates a User_Profile record in DynamoDB linked to the Cognito identity.
 *
 * Requirements addressed:
 *  - 7.3: On registration, create a User_Profile in DynamoDB linked to Cognito identity
 */

import { DynamoDBClient, PutItemCommand } from "@aws-sdk/client-dynamodb";
import { marshall } from "@aws-sdk/util-dynamodb";

const ddb = new DynamoDBClient({});
const TABLE_NAME = process.env.USER_PROFILES_TABLE!;

interface CognitoPostConfirmationEvent {
  version: string;
  triggerSource: string;
  region: string;
  userPoolId: string;
  userName: string;
  callerContext: {
    awsSdkVersion: string;
    clientId: string;
  };
  request: {
    userAttributes: Record<string, string>;
  };
  response: Record<string, unknown>;
}

export async function handler(
  event: CognitoPostConfirmationEvent
): Promise<CognitoPostConfirmationEvent> {
  const { userAttributes } = event.request;
  const userId = userAttributes.sub;
  const email = userAttributes.email ?? "";
  const phone = userAttributes.phone_number ?? "";

  const userProfile = {
    userId,
    email,
    phone,
    savedRoutes: [],
    caregivers: [],
    snsEndpointArn: "",
    createdAt: new Date().toISOString(),
  };

  try {
    await ddb.send(
      new PutItemCommand({
        TableName: TABLE_NAME,
        Item: marshall(userProfile, { removeUndefinedValues: true }),
        ConditionExpression: "attribute_not_exists(userId)", // prevent overwrite on re-trigger
      })
    );
    console.log(`Created user profile for userId=${userId}`);
  } catch (error: unknown) {
    if ((error as { name?: string }).name === "ConditionalCheckFailedException") {
      // Profile already exists — idempotent, no-op
      console.log(`User profile already exists for userId=${userId}, skipping`);
    } else {
      console.error("Failed to create user profile:", error);
      throw error; // Let Cognito know the trigger failed
    }
  }

  // Must return the event object for Cognito triggers
  return event;
}
