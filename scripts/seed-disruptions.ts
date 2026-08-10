/**
 * Seed Data Script — Task 2.5
 *
 * Inserts at least 10 sample disruption records into DynamoDB,
 * modeled on real LTA and SMRT lift-status report formats.
 *
 * Coverage:
 *  - All 7 disruption types
 *  - Spread across Singapore regions (North, South, East, West, Central)
 *  - Mix of sources (lta_feed, smrt_lift_status, manual_report)
 *
 * Requirements addressed: 1.8
 *
 * Usage:
 *   npx ts-node scripts/seed-disruptions.ts
 *
 * Set DISRUPTIONS_TABLE env var to override the default table name.
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "crypto";
import { TABLE_DISRUPTIONS, DISRUPTION_STATUS_ACTIVE } from "../src/shared/constants";
import { encodeGeohash } from "../src/shared/geohash";

const TABLE_NAME = process.env.DISRUPTIONS_TABLE ?? TABLE_DISRUPTIONS;

const ddbClient = new DynamoDBClient({
  region: process.env.AWS_REGION ?? "ap-southeast-1",
});
const docClient = DynamoDBDocumentClient.from(ddbClient);

/**
 * Sample disruption records modeled on LTA DataMall lift/escalator status
 * and SMRT service advisory formats.
 */
const SEED_DISRUPTIONS = [
  // ─── North: Yishun ───────────────────────────────────────────────────────────
  {
    location: { latitude: 1.4304, longitude: 103.8354 },
    disruptionType: "lift_breakdown",
    timestamp: "2025-07-28T08:15:00+08:00",
    description: "Lift A at Yishun MRT Station (NS13) is out of service. SMRT lift status report ref: LSR-2025-0451.",
    source: "smrt_lift_status",
  },
  {
    location: { latitude: 1.4297, longitude: 103.8350 },
    disruptionType: "escalator_breakdown",
    timestamp: "2025-07-28T09:00:00+08:00",
    description: "Escalator 2 (platform to concourse) at Yishun MRT not operating. Expected repair: 4 hours.",
    source: "smrt_lift_status",
  },

  // ─── South: HarbourFront ─────────────────────────────────────────────────────
  {
    location: { latitude: 1.2654, longitude: 103.8218 },
    disruptionType: "blocked_ramp",
    timestamp: "2025-07-27T14:30:00+08:00",
    description: "Wheelchair ramp at HarbourFront MRT Exit B blocked by construction hoarding. LTA advisory ref: ADV-2025-1122.",
    source: "lta_feed",
  },
  {
    location: { latitude: 1.2640, longitude: 103.8200 },
    disruptionType: "construction",
    timestamp: "2025-07-26T07:00:00+08:00",
    description: "Construction works on accessible pathway between HarbourFront Centre and bus interchange. Estimated completion: 2 weeks.",
    source: "lta_feed",
  },

  // ─── East: Tampines ──────────────────────────────────────────────────────────
  {
    location: { latitude: 1.3545, longitude: 103.9452 },
    disruptionType: "lift_breakdown",
    timestamp: "2025-07-28T07:45:00+08:00",
    description: "Lift at Tampines MRT (EW2) Exit A not working. SMRT technicians dispatched. Ref: LSR-2025-0449.",
    source: "smrt_lift_status",
  },
  {
    location: { latitude: 1.3530, longitude: 103.9440 },
    disruptionType: "flooding",
    timestamp: "2025-07-27T16:20:00+08:00",
    description: "Flash flood at Tampines Ave 5 underpass affecting wheelchair-accessible path. PUB drainage team on site.",
    source: "manual_report",
  },

  // ─── West: Jurong East ───────────────────────────────────────────────────────
  {
    location: { latitude: 1.3329, longitude: 103.7422 },
    disruptionType: "blocked_path",
    timestamp: "2025-07-28T10:00:00+08:00",
    description: "Accessible path between Jurong East MRT and JCube blocked by delivery vehicles. LTA enforcement notified.",
    source: "lta_feed",
  },
  {
    location: { latitude: 1.3335, longitude: 103.7430 },
    disruptionType: "escalator_breakdown",
    timestamp: "2025-07-27T11:30:00+08:00",
    description: "Escalator at Jurong East Interchange (NS1/EW24) Link Bridge out of service. Estimated repair: 6 hours.",
    source: "smrt_lift_status",
  },

  // ─── Central: Novena ─────────────────────────────────────────────────────────
  {
    location: { latitude: 1.3204, longitude: 103.8437 },
    disruptionType: "lift_breakdown",
    timestamp: "2025-07-28T06:30:00+08:00",
    description: "Lift at Novena MRT (NS20) platform level undergoing emergency maintenance. SMRT ref: LSR-2025-0450.",
    source: "smrt_lift_status",
  },
  {
    location: { latitude: 1.3198, longitude: 103.8445 },
    disruptionType: "other",
    timestamp: "2025-07-27T13:00:00+08:00",
    description: "Tactile guidance path at Novena Square link bridge partially damaged. Reported by building management.",
    source: "manual_report",
  },

  // ─── Central: Orchard (bonus 12th record) ────────────────────────────────────
  {
    location: { latitude: 1.3040, longitude: 103.8318 },
    disruptionType: "blocked_ramp",
    timestamp: "2025-07-28T12:00:00+08:00",
    description: "Wheelchair ramp at Orchard MRT Exit 1 obstructed by event setup. Expected clearance: 3 hours. LTA ref: ADV-2025-1125.",
    source: "lta_feed",
  },
];

async function seedDisruptions(): Promise<void> {
  console.log(`Seeding ${SEED_DISRUPTIONS.length} disruption records into table: ${TABLE_NAME}`);
  console.log("─".repeat(70));

  let successCount = 0;

  for (const disruption of SEED_DISRUPTIONS) {
    const disruptionId = randomUUID();
    const geohash = encodeGeohash(
      disruption.location.latitude,
      disruption.location.longitude
    );

    const item = {
      disruptionId,
      geohash,
      status: DISRUPTION_STATUS_ACTIVE,
      latitude: disruption.location.latitude,
      longitude: disruption.location.longitude,
      disruptionType: disruption.disruptionType,
      timestamp: disruption.timestamp,
      description: disruption.description,
      source: disruption.source,
      resolvedAt: null,
    };

    try {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: item,
        })
      );
      successCount++;
      console.log(
        `  ✓ [${disruption.disruptionType}] ${disruption.description.substring(0, 60)}...`
      );
    } catch (error) {
      console.error(`  ✗ Failed to insert: ${disruptionId}`, error);
    }
  }

  console.log("─".repeat(70));
  console.log(`Done. ${successCount}/${SEED_DISRUPTIONS.length} records inserted successfully.`);
}

// Run if executed directly
seedDisruptions().catch((err) => {
  console.error("Seed script failed:", err);
  process.exit(1);
});
