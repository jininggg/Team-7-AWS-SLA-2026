import * as cdk from "aws-cdk-lib";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import { Construct } from "constructs";

/**
 * DataStack provisions all DynamoDB tables for RouteGuard.
 *
 * Tables:
 *  - Disruptions (with GSI and DynamoDB Stream)
 *  - User Profiles (stores saved routes as embedded list with full geometry)
 *  - Risk Scores
 *  - Alert Deduplication (with TTL)
 *
 * Requirements addressed: 1.3, 1.6, 4.3, 5.1
 * Task: 1.2
 */
export class DataStack extends cdk.Stack {
  /** Disruptions table — stores all disruption records */
  public readonly disruptionsTable: dynamodb.Table;
  /** User Profiles table — stores user data, saved routes (embedded), and caregivers */
  public readonly userProfilesTable: dynamodb.Table;
  /** Risk Scores table — stores per-Location_Node risk scores */
  public readonly riskScoresTable: dynamodb.Table;
  /** Alert Deduplication table — prevents duplicate alerts per (userId, routeId, disruptionId) */
  public readonly alertDedupTable: dynamodb.Table;

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ─── Disruptions Table ─────────────────────────────────────────────────────
    // PK: disruptionId
    // GSI: geohash-status-index (PK: geohash, SK: status)
    // DynamoDB Stream: NEW_IMAGE (triggers Route Matcher Lambda)
    this.disruptionsTable = new dynamodb.Table(this, "DisruptionsTable", {
      tableName: "RouteGuard-Disruptions",
      partitionKey: { name: "disruptionId", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      stream: dynamodb.StreamViewType.NEW_IMAGE,
      removalPolicy: cdk.RemovalPolicy.DESTROY, // MVP — not production
    });

    this.disruptionsTable.addGlobalSecondaryIndex({
      indexName: "geohash-status-index",
      partitionKey: { name: "geohash", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "status", type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // ─── User Profiles Table ───────────────────────────────────────────────────
    // PK: userId (Cognito identity ID)
    // Saved routes stored as embedded list with full geometry (no separate Route Segments table)
    this.userProfilesTable = new dynamodb.Table(this, "UserProfilesTable", {
      tableName: "RouteGuard-UserProfiles",
      partitionKey: { name: "userId", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // ─── Risk Scores Table ─────────────────────────────────────────────────────
    // PK: locationNodeId (geohash + node identifier)
    this.riskScoresTable = new dynamodb.Table(this, "RiskScoresTable", {
      tableName: "RouteGuard-RiskScores",
      partitionKey: { name: "locationNodeId", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // ─── Alert Deduplication Table ─────────────────────────────────────────────
    // PK: userId#routeId#disruptionId (composite deduplication key)
    // TTL: auto-expire after 7 days
    this.alertDedupTable = new dynamodb.Table(this, "AlertDedupTable", {
      tableName: "RouteGuard-AlertDedup",
      partitionKey: { name: "dedupKey", type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: "ttl",
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });

    // ─── Stack Outputs ─────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, "DisruptionsTableName", {
      value: this.disruptionsTable.tableName,
      exportName: "RouteGuard-DisruptionsTableName",
    });

    new cdk.CfnOutput(this, "DisruptionsTableStreamArn", {
      value: this.disruptionsTable.tableStreamArn!,
      exportName: "RouteGuard-DisruptionsStreamArn",
    });

    new cdk.CfnOutput(this, "UserProfilesTableName", {
      value: this.userProfilesTable.tableName,
      exportName: "RouteGuard-UserProfilesTableName",
    });

    new cdk.CfnOutput(this, "RiskScoresTableName", {
      value: this.riskScoresTable.tableName,
      exportName: "RouteGuard-RiskScoresTableName",
    });

    new cdk.CfnOutput(this, "AlertDedupTableName", {
      value: this.alertDedupTable.tableName,
      exportName: "RouteGuard-AlertDedupTableName",
    });
  }
}
