/**
 * Unit tests for Task 5.1: Geocoding and BFA Route Search
 *
 * Tests cover:
 *  - Multiple geocoding results → max 5 returned
 *  - Zero geocoding results → appropriate error
 *  - Successful geocoding → BFA Routing is called
 *  - OneMap routing failure → routing-unavailable error
 *  - Malformed/unexpected OneMap response → controlled error
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock the onemap-client module
vi.mock("../../src/shared/onemap-client", () => ({
  resolveAddress: vi.fn(),
  getBFARoute: vi.fn(),
  decodePolyline: vi.fn(),
  clearTokenCache: vi.fn(),
  geocodeAddress: vi.fn(),
  getOneMapToken: vi.fn(),
}));

import {
  resolveAddress,
  getBFARoute,
  decodePolyline,
} from "../../src/shared/onemap-client";
import { handler } from "../../src/lambdas/user-route-management/search-route";

// Cast mocked functions
const mockResolveAddress = vi.mocked(resolveAddress);
const mockGetBFARoute = vi.mocked(getBFARoute);
const mockDecodePolyline = vi.mocked(decodePolyline);

beforeEach(() => {
  vi.clearAllMocks();
});

// ─── Tests: handler geocoding behavior ───────────────────────────────────────────

describe("handler: geocoding multiple results", () => {
  it("returns selection_required with max 5 locations when origin has multiple results", async () => {
    const multipleLocations = Array.from({ length: 5 }, (_, i) => ({
      address: `${i + 1} TEST ROAD SINGAPORE`,
      latitude: 1.32 + i * 0.001,
      longitude: 103.84 + i * 0.001,
      postalCode: `12345${i}`,
      building: `PLACE ${i + 1}`,
    }));

    mockResolveAddress
      .mockResolvedValueOnce({
        status: "multiple",
        locations: multipleLocations,
        message: "Multiple results found. Please select one of the following locations.",
      })
      .mockResolvedValueOnce({
        status: "single",
        locations: [{
          address: "1 ORCHARD ROAD SINGAPORE",
          latitude: 1.3,
          longitude: 103.83,
          postalCode: "238823",
          building: "ORCHARD MRT",
        }],
      });

    const result = await handler({
      queryStringParameters: {
        origin: "Novena",
        destination: "Orchard MRT",
      },
    });

    expect(result.statusCode).toBe(300);
    const body = JSON.parse(result.body);
    expect(body.status).toBe("selection_required");
    expect(body.field).toBe("origin");
    expect(body.origin.locations).toHaveLength(5);
    expect(body.destination.resolved).toBe(true);
  });
});

describe("handler: geocoding zero results", () => {
  it("returns 400 error when origin geocoding returns zero results", async () => {
    mockResolveAddress.mockResolvedValueOnce({
      status: "none",
      locations: [],
      message: "No results found for the provided address. Please refine your input and try again.",
    });

    const result = await handler({
      queryStringParameters: {
        origin: "nonexistentxyz",
        destination: "Novena MRT",
      },
    });

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.status).toBe("error");
    expect(body.field).toBe("origin");
    expect(body.message).toContain("No results found");
    expect(body.message).toContain("refine");
  });

  it("returns 400 error when destination geocoding returns zero results", async () => {
    mockResolveAddress
      .mockResolvedValueOnce({
        status: "single",
        locations: [{
          address: "1 TEST ROAD SINGAPORE",
          latitude: 1.32,
          longitude: 103.84,
          postalCode: "123456",
          building: "TEST",
        }],
      })
      .mockResolvedValueOnce({
        status: "none",
        locations: [],
        message: "No results found for the provided address. Please refine your input and try again.",
      });

    const result = await handler({
      queryStringParameters: {
        origin: "Block 123",
        destination: "nonexistentxyz",
      },
    });

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.status).toBe("error");
    expect(body.field).toBe("destination");
    expect(body.message).toContain("No results found");
  });
});

describe("handler: successful geocoding triggers BFA routing", () => {
  it("calls getBFARoute when both addresses resolve to single results", async () => {
    mockResolveAddress
      .mockResolvedValueOnce({
        status: "single",
        locations: [{
          address: "1 ORIGIN ROAD SINGAPORE",
          latitude: 1.32,
          longitude: 103.84,
          postalCode: "123456",
          building: "ORIGIN BLDG",
        }],
      })
      .mockResolvedValueOnce({
        status: "single",
        locations: [{
          address: "1 DEST ROAD SINGAPORE",
          latitude: 1.33,
          longitude: 103.85,
          postalCode: "654321",
          building: "DEST BLDG",
        }],
      });

    mockGetBFARoute.mockResolvedValueOnce({
      routeGeometry: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
      routeInstructions: [["Head", "TEST ROAD", 100]],
      routeName: ["TEST ROAD"],
      totalTime: 120,
      totalDistance: 500,
      coordinates: [[1.32, 103.84], [1.325, 103.845], [1.33, 103.85]],
    });

    const result = await handler({
      queryStringParameters: {
        origin: "Block 123",
        destination: "Novena MRT",
      },
    });

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.status).toBe("route_found");
    expect(body.route.totalDistance).toBe(500);
    expect(body.route.totalTime).toBe(120);
    expect(body.route.coordinates).toHaveLength(3);

    // Verify BFA route was called with correct coordinates
    expect(mockGetBFARoute).toHaveBeenCalledWith(1.32, 103.84, 1.33, 103.85);
  });

  it("does not call getBFARoute when selection is required", async () => {
    mockResolveAddress
      .mockResolvedValueOnce({
        status: "multiple",
        locations: [
          { address: "A", latitude: 1.32, longitude: 103.84, postalCode: "1", building: "A" },
          { address: "B", latitude: 1.33, longitude: 103.85, postalCode: "2", building: "B" },
        ],
        message: "Multiple results found. Please select one of the following locations.",
      })
      .mockResolvedValueOnce({
        status: "single",
        locations: [{
          address: "C",
          latitude: 1.34,
          longitude: 103.86,
          postalCode: "3",
          building: "C",
        }],
      });

    await handler({
      queryStringParameters: {
        origin: "Novena",
        destination: "Orchard",
      },
    });

    expect(mockGetBFARoute).not.toHaveBeenCalled();
  });
});

describe("handler: OneMap routing failure", () => {
  it("returns 503 with routing-unavailable message when BFA routing throws", async () => {
    mockResolveAddress
      .mockResolvedValueOnce({
        status: "single",
        locations: [{
          address: "1 ORIGIN ROAD",
          latitude: 1.32,
          longitude: 103.84,
          postalCode: "123456",
          building: "ORIGIN",
        }],
      })
      .mockResolvedValueOnce({
        status: "single",
        locations: [{
          address: "1 DEST ROAD",
          latitude: 1.33,
          longitude: 103.85,
          postalCode: "654321",
          building: "DEST",
        }],
      });

    mockGetBFARoute.mockRejectedValueOnce(
      new Error("OneMap BFA routing unavailable after 3 attempts: Service Unavailable")
    );

    const result = await handler({
      queryStringParameters: {
        origin: "Block 123",
        destination: "Novena MRT",
      },
    });

    expect(result.statusCode).toBe(503);
    const body = JSON.parse(result.body);
    expect(body.status).toBe("error");
    expect(body.message).toContain("temporarily unavailable");
  });
});

describe("handler: malformed/unexpected OneMap response", () => {
  it("returns 502 when geocoding throws unexpectedly", async () => {
    mockResolveAddress.mockRejectedValueOnce(
      new Error("Unexpected JSON parse error")
    );

    const result = await handler({
      queryStringParameters: {
        origin: "Block 123",
        destination: "Novena MRT",
      },
    });

    expect(result.statusCode).toBe(502);
    const body = JSON.parse(result.body);
    expect(body.status).toBe("error");
    expect(body.message).toContain("geocoding service is temporarily unavailable");
  });
});

describe("handler: input validation", () => {
  it("returns 400 when no query parameters provided", async () => {
    const result = await handler({ queryStringParameters: null });

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.status).toBe("error");
    expect(body.message).toContain("Missing query parameters");
  });

  it("returns 400 when origin is missing", async () => {
    const result = await handler({
      queryStringParameters: { destination: "Novena" },
    });

    expect(result.statusCode).toBe(400);
    const body = JSON.parse(result.body);
    expect(body.field).toBe("origin");
  });

  it("skips geocoding when coordinates are provided directly", async () => {
    mockGetBFARoute.mockResolvedValueOnce({
      routeGeometry: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
      routeInstructions: [],
      routeName: ["DIRECT ROUTE"],
      totalTime: 60,
      totalDistance: 200,
      coordinates: [[1.32, 103.84], [1.33, 103.85]],
    });

    const result = await handler({
      queryStringParameters: {
        originLat: "1.32",
        originLng: "103.84",
        destLat: "1.33",
        destLng: "103.85",
      },
    });

    expect(result.statusCode).toBe(200);
    // resolveAddress should NOT have been called
    expect(mockResolveAddress).not.toHaveBeenCalled();
    // getBFARoute should have been called with the coordinates
    expect(mockGetBFARoute).toHaveBeenCalledWith(1.32, 103.84, 1.33, 103.85);
  });
});
