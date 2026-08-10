import { describe, it, expect } from "vitest";
import {
  validateDisruptionPayload,
  DisruptionPayload,
} from "../../src/shared/validation/disruption-validation";

describe("validateDisruptionPayload", () => {
  const validPayload: DisruptionPayload = {
    location: { latitude: 1.3521, longitude: 103.8198 },
    disruptionType: "lift_breakdown",
    timestamp: "2025-01-15T08:30:00Z",
    description: "Lift at Block 123 is out of service",
    source: "lta_feed",
  };

  it("accepts a fully valid payload", () => {
    const result = validateDisruptionPayload(validPayload);
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  // ─── Latitude bounds ─────────────────────────────────────────────────────────

  it("rejects latitude below 1.15", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      location: { latitude: 1.14, longitude: 103.8198 },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === "location.latitude")).toBe(true);
  });

  it("rejects latitude above 1.47", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      location: { latitude: 1.48, longitude: 103.8198 },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === "location.latitude")).toBe(true);
  });

  it("accepts latitude at exact lower bound (1.15)", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      location: { latitude: 1.15, longitude: 103.8198 },
    });
    expect(result.valid).toBe(true);
  });

  it("accepts latitude at exact upper bound (1.47)", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      location: { latitude: 1.47, longitude: 103.8198 },
    });
    expect(result.valid).toBe(true);
  });

  // ─── Longitude bounds ────────────────────────────────────────────────────────

  it("rejects longitude below 103.60", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      location: { latitude: 1.35, longitude: 103.59 },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === "location.longitude")).toBe(true);
  });

  it("rejects longitude above 104.05", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      location: { latitude: 1.35, longitude: 104.06 },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === "location.longitude")).toBe(true);
  });

  it("accepts longitude at exact lower bound (103.60)", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      location: { latitude: 1.35, longitude: 103.60 },
    });
    expect(result.valid).toBe(true);
  });

  it("accepts longitude at exact upper bound (104.05)", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      location: { latitude: 1.35, longitude: 104.05 },
    });
    expect(result.valid).toBe(true);
  });

  // ─── Missing location ────────────────────────────────────────────────────────

  it("rejects missing location entirely", () => {
    const { location, ...noLocation } = validPayload;
    const result = validateDisruptionPayload(noLocation);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === "location")).toBe(true);
  });

  // ─── Disruption type validation ──────────────────────────────────────────────

  it("accepts each valid disruption type", () => {
    const types = [
      "lift_breakdown",
      "escalator_breakdown",
      "blocked_ramp",
      "blocked_path",
      "construction",
      "flooding",
      "other",
    ];
    for (const t of types) {
      const result = validateDisruptionPayload({
        ...validPayload,
        disruptionType: t,
      });
      expect(result.valid).toBe(true);
    }
  });

  it("rejects an invalid disruption type", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      disruptionType: "earthquake",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === "disruptionType")).toBe(true);
  });

  it("rejects missing disruption type", () => {
    const { disruptionType, ...noType } = validPayload;
    const result = validateDisruptionPayload(noType);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === "disruptionType")).toBe(true);
  });

  // ─── Timestamp validation ────────────────────────────────────────────────────

  it("accepts ISO 8601 with timezone offset", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      timestamp: "2025-01-15T08:30:00+08:00",
    });
    expect(result.valid).toBe(true);
  });

  it("accepts ISO 8601 date-only format", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      timestamp: "2025-01-15",
    });
    expect(result.valid).toBe(true);
  });

  it("accepts ISO 8601 with milliseconds", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      timestamp: "2025-01-15T08:30:00.123Z",
    });
    expect(result.valid).toBe(true);
  });

  it("rejects an invalid timestamp format", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      timestamp: "15/01/2025 08:30",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === "timestamp")).toBe(true);
  });

  it("rejects a timestamp with invalid date (Feb 30)", () => {
    const result = validateDisruptionPayload({
      ...validPayload,
      timestamp: "2025-02-30T08:30:00Z",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === "timestamp")).toBe(true);
  });

  it("rejects missing timestamp", () => {
    const { timestamp, ...noTimestamp } = validPayload;
    const result = validateDisruptionPayload(noTimestamp);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.field === "timestamp")).toBe(true);
  });

  // ─── Multiple errors ─────────────────────────────────────────────────────────

  it("reports all field errors when multiple fields are invalid", () => {
    const result = validateDisruptionPayload({
      location: { latitude: 999, longitude: -999 },
      disruptionType: "invalid",
      timestamp: "not-a-date",
    });
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(3);
    expect(result.errors.some((e) => e.field === "location.latitude")).toBe(true);
    expect(result.errors.some((e) => e.field === "location.longitude")).toBe(true);
    expect(result.errors.some((e) => e.field === "disruptionType")).toBe(true);
    expect(result.errors.some((e) => e.field === "timestamp")).toBe(true);
  });
});
