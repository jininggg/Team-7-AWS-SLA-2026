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
/** Maximum distance (metres) for disruption-to-route proximity matching */
export const ROUTE_MATCH_DISTANCE_M = 50;
/** Minimum distance (metres) ahead of user for en-route alerts */
export const EN_ROUTE_ALERT_AHEAD_M = 200;
/** Maximum distance (metres) from route origin to classify as pre-departure */
export const PRE_DEPARTURE_RADIUS_M = 100;

// ─── User Profile Limits ─────────────────────────────────────────────────────
/** Maximum saved BFA routes per user (Requirement 4.4) */
export const MAX_SAVED_ROUTES = 10;
/** Maximum designated caregivers per user (Requirement 7.6) */
export const MAX_CAREGIVERS = 3;

// ─── Alert Constraints ───────────────────────────────────────────────────────
/** Maximum alert message length in characters (Requirement 8.4) */
export const MAX_ALERT_MESSAGE_LENGTH = 450;
/** Bedrock generation timeout in milliseconds (Requirement 8.3) */
export const BEDROCK_TIMEOUT_MS = 5000;

// ─── Risk Score (Requirement 5.2) ────────────────────────────────────────────
/** Weight for disruptions within the past 30 days */
export const RISK_WEIGHT_30D = 2;
/** Weight for disruptions 31–90 days ago */
export const RISK_WEIGHT_31_90D = 1;
/** Maximum risk score value */
export const RISK_SCORE_MAX = 100;
/** Days threshold for recent disruptions */
export const RISK_RECENT_DAYS = 30;
/** Days threshold for older disruptions (upper bound, exclusive) */
export const RISK_OLDER_DAYS = 90;

// ─── Help Points (Requirement 6.4, 6.9) ─────────────────────────────────────
/** Initial search radius for nearby Help_Points (metres) */
export const HELP_POINT_RADIUS_M = 500;
/** Expanded search radius if zero Help_Points found within initial radius */
export const HELP_POINT_EXPANDED_RADIUS_M = 1000;
/** Maximum number of Help_Points to return */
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
