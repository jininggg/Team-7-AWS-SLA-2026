/**
 * Shared constants for the RouteGuard application.
 * Central source of truth for validation bounds, enums, and limits.
 *
 * Requirements addressed: 1.1, 4.4, 7.6
 */

// ─── Singapore Coordinate Bounds (Requirement 1.1) ───────────────────────────
export const SG_LAT_MIN = 1.15;
export const SG_LAT_MAX = 1.47;
export const SG_LNG_MIN = 103.60;
export const SG_LNG_MAX = 104.05;

// ─── Disruption Types (Requirement 1.1) ──────────────────────────────────────
export const DISRUPTION_TYPES = [
  "lift_breakdown",
  "escalator_breakdown",
  "blocked_ramp",
  "blocked_path",
  "construction",
  "flooding",
  "other",
] as const;

export type DisruptionType = (typeof DISRUPTION_TYPES)[number];

// ─── Route Matching Thresholds ───────────────────────────────────────────────
export const ROUTE_MATCH_DISTANCE_M = 50;
export const EN_ROUTE_ALERT_AHEAD_M = 200;
export const PRE_DEPARTURE_RADIUS_M = 100;

// ─── User Profile Limits ─────────────────────────────────────────────────────
export const MAX_SAVED_ROUTES = 10;
export const MAX_CAREGIVERS = 3;

// ─── Alert Constraints ───────────────────────────────────────────────────────
export const MAX_ALERT_MESSAGE_LENGTH = 450;
export const BEDROCK_TIMEOUT_MS = 5000;

// ─── Risk Score (Requirement 5.2) ────────────────────────────────────────────
export const RISK_WEIGHT_30D = 2;
export const RISK_WEIGHT_31_90D = 1;
export const RISK_SCORE_MAX = 100;
export const RISK_RECENT_DAYS = 30;
export const RISK_OLDER_DAYS = 90;

// ─── Help Points (Requirement 6.4, 6.9) ─────────────────────────────────────
export const HELP_POINT_RADIUS_M = 500;
export const HELP_POINT_EXPANDED_RADIUS_M = 1000;
export const HELP_POINT_MAX_RESULTS = 5;

// ─── DynamoDB Table Names ────────────────────────────────────────────────────
export const TABLE_DISRUPTIONS = "RouteGuard-Disruptions";
export const TABLE_USER_PROFILES = "RouteGuard-UserProfiles";
export const TABLE_RISK_SCORES = "RouteGuard-RiskScores";
export const TABLE_ALERT_DEDUP = "RouteGuard-AlertDedup";

// ─── Disruption Statuses ─────────────────────────────────────────────────────
export const DISRUPTION_STATUS_ACTIVE = "active" as const;
export const DISRUPTION_STATUS_RESOLVED = "resolved" as const;

export type DisruptionStatus =
  | typeof DISRUPTION_STATUS_ACTIVE
  | typeof DISRUPTION_STATUS_RESOLVED;
