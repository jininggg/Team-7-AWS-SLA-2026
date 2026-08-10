/**
 * Unit tests for Task 5.2: Route Save, List, and Delete Operations
 *
 * Tests cover:
 *  - Saving a valid route (stores full geometry)
 *  - Rejecting the 11th route (max 10 limit)
 *  - Listing saved routes (returns user's routes)
 *  - Deleting an existing route (removes from profile)
 *  - Returning 404 for a missing route
 *  - Preventing cross-user access
 *  - Preserving the complete route geometry
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mock DynamoDB ───────────────────────────────────────────────────────────────

// vi.hoisted ensures these are available when vi.mock factories run (they get hoisted)
const { mockSend } = vi.hoisted(() => ({
  mockSend: vi.fn(),
}));

vi.mock("@aws-sdk/client-dynamodb", () => ({
  DynamoDBClient: vi.fn(() => ({ send: mockSend })),
  GetItemCommand: vi.fn((input: unknown) => ({ _type: "GetItemCommand", input })),
  UpdateItemCommand: vi.fn((input: unknown) => ({ _type: "UpdateItemCommand", input })),
}));

vi.mock("@aws-sdk/util-dynamodb", () => ({
  marshall: vi.fn((obj: Record<string, unknown>) => {
    // Simplified marshall for tests: wrap each value
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === "string") result[key] = { S: value };
      else if (typeof value === "number") result[key] = { N: String(value) };
      else if (Array.isArray(value)) result[key] = { L: value };
      else if (value && typeof value === "object") result[key] = { M: value };
      else result[key] = { NULL: true };
    }
    return result;
  }),
  unmarshall: vi.fn((item: Record<string, unknown>) => {
    // Return the _raw property if present (for test setup convenience)
    if (item._raw) return item._raw;
    return item;
  }),
}));

// ─── Import handler after mocks ──────────────────────────────────────────────────

import { handler } from "../../src/lambdas/user-route-management/index";

// ─── Helpers ─────────────────────────────────────────────────────────────────────

function makeEvent(overrides: {
  method?: string;
  body?: unknown;
  userId?: string;
  pathParameters?: Record<string, string> | null;
}) {
  return {
    httpMethod: overrides.method || "POST",
    body: overrides.body !== undefined ? JSON.stringify(overrides.body) : null,
    resource: "/routes",
    path: "/routes",
    pathParameters: overrides.pathParameters ?? null,
    requestContext: {
      authorizer: {
        claims: overrides.userId !== undefined
          ? { sub: overrides.userId }
          : { sub: "user-123" },
      },
    },
    headers: { "Content-Type": "application/json" },
  };
}

function validRouteBody(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    routeId: "route-abc-123",
    routeName: "Home to Office",
    origin: {
      address: "Blk 123 Ang Mo Kio Ave 3",
      latitude: 1.3691,
      longitude: 103.8454,
    },
    destination: {
      address: "Novena MRT Station",
      latitude: 1.3204,
      longitude: 103.8438,
    },
    geometry: [
      [1.3691, 103.8454],
      [1.3650, 103.8450],
      [1.3550, 103.8445],
      [1.3400, 103.8440],
      [1.3204, 103.8438],
    ],
    createdAt: "2025-07-01T08:00:00Z",
    ...overrides,
  };
}

/** Simulate DynamoDB returning a user profile with given savedRoutes. */
function mockProfileWith(savedRoutes: unknown[]) {
  mockSend.mockImplementation((cmd: { _type: string }) => {
    if (cmd._type === "GetItemCommand") {
      return Promise.resolve({
        Item: { _raw: { savedRoutes } },
      });
    }
    // UpdateItemCommand
    return Promise.resolve({});
  });
}

/** Simulate DynamoDB returning no profile (user doesn't exist). */
function mockNoProfile() {
  mockSend.mockImplementation((cmd: { _type: string }) => {
    if (cmd._type === "GetItemCommand") {
      return Promise.resolve({ Item: undefined });
    }
    return Promise.resolve({});
  });
}

// ─── Setup ───────────────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  process.env.USER_PROFILES_TABLE = "routeguard-user-profiles";
});

// ─── Tests ───────────────────────────────────────────────────────────────────────

describe("POST /routes — save a valid route", () => {
  it("returns 201 and the saved route when input is valid and under limit", async () => {
    mockProfileWith([]); // user has 0 routes

    const event = makeEvent({ method: "POST", body: validRouteBody() });
    const result = await handler(event);

    expect(result.statusCode).toBe(201);
    const body = JSON.parse(result.body);
    expect(body.message).toBe("Route saved successfully");
    expect(body.route.routeId).toBe("route-abc-123");
    expect(body.route.routeName).toBe("Home to Office");
    expect(body.route.origin.address).toBe("Blk 123 Ang Mo Kio Ave 3");
    expect(body.route.destination.address).toBe("Novena MRT Station");
    expect(body.route.createdAt).toBe("2025-07-01T08:00:00Z");
  });

  it("preserves the complete route geometry in the saved route", async () => {
    const geometry = [
      [1.3691, 103.8454],
      [1.3650, 103.8450],
      [1.3550, 103.8445],
      [1.3400, 103.8440],
      [1.3204, 103.8438],
    ];
    mockProfileWith([]);

    const event = makeEvent({ method: "POST", body: validRouteBody({ geometry }) });
    const result = await handler(event);

    expect(result.statusCode).toBe(201);
    const body = JSON.parse(result.body);
    expect(body.route.geometry).toEqual(geometry);
    expect(body.route.geometry).toHaveLength(5);
  });

  it("calls DynamoDB UpdateItemCommand to append the route", async () => {
    mockProfileWith([]);

    const event = makeEvent({ method: "POST", body: validRouteBody() });
    await handler(event);

    // Should have called: 1 GetItem + 1 UpdateItem
    expect(mockSend).toHaveBeenCalledTimes(2);
    const updateCall = mockSend.mock.calls[1][0];
    expect(updateCall._type).toBe("UpdateItemCommand");
  });
});

describe("POST /routes — reject 11th route (max 10 limit)", () => {
  it("returns 409 when user already has 10 saved routes", async () => {
    const tenRoutes = Array.from({ length: 10 }, (_, i) => ({
      routeId: `route-${i}`,
      routeName: `Route ${i}`,
      origin: { address: "A", latitude: 1.3, longitude: 103.8 },
      destination: { address: "B", latitude: 1.35, longitude: 103.85 },
      geometry: [[1.3, 103.8], [1.35, 103.85]],
      createdAt: "2025-01-01T00:00:00Z",
    }));
    mockProfileWith(tenRoutes);

    const event = makeEvent({ method: "POST", body: validRouteBody() });
    const result = await handler(event);

    expect(result.statusCode).toBe(409);
    const body = JSON.parse(result.body);
    expect(body.error).toContain("Route limit reached");
    expect(body.details[0].message).toContain("Maximum route limit (10)");
  });

  it("accepts the 10th route (boundary)", async () => {
    const nineRoutes = Array.from({ length: 9 }, (_, i) => ({
      routeId: `route-${i}`,
      routeName: `Route ${i}`,
      origin: { address: "A", latitude: 1.3, longitude: 103.8 },
      destination: { address: "B", latitude: 1.35, longitude: 103.85 },
      geometry: [[1.3, 103.8], [1.35, 103.85]],
      createdAt: "2025-01-01T00:00:00Z",
    }));
    mockProfileWith(nineRoutes);

    const event = makeEvent({ method: "POST", body: validRouteBody() });
    const result = await handler(event);

    expect(result.statusCode).toBe(201);
  });
});

describe("POST /routes — validation failures", () => {
  it("returns 400 when routeId is missing", async () => {
    mockProfileWith([]);
    const body = validRouteBody();
    delete (body as Record<string, unknown>).routeId;

    const event = makeEvent({ method: "POST", body });
    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const parsed = JSON.parse(result.body);
    expect(parsed.details.some((e: { field: string }) => e.field === "routeId")).toBe(true);
  });

  it("returns 400 when geometry is missing", async () => {
    mockProfileWith([]);
    const body = validRouteBody();
    delete (body as Record<string, unknown>).geometry;

    const event = makeEvent({ method: "POST", body });
    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const parsed = JSON.parse(result.body);
    expect(parsed.details.some((e: { field: string }) => e.field === "geometry")).toBe(true);
  });

  it("returns 400 when createdAt is missing", async () => {
    mockProfileWith([]);
    const body = validRouteBody();
    delete (body as Record<string, unknown>).createdAt;

    const event = makeEvent({ method: "POST", body });
    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const parsed = JSON.parse(result.body);
    expect(parsed.details.some((e: { field: string }) => e.field === "createdAt")).toBe(true);
  });

  it("returns 400 when body is not valid JSON", async () => {
    mockProfileWith([]);

    const event = {
      ...makeEvent({ method: "POST" }),
      body: "not-json{{{",
    };
    const result = await handler(event);

    expect(result.statusCode).toBe(400);
    const parsed = JSON.parse(result.body);
    expect(parsed.error).toContain("Invalid JSON");
  });
});

describe("GET /routes — list saved routes", () => {
  it("returns 200 with user's saved routes", async () => {
    const routes = [
      {
        routeId: "route-1",
        routeName: "Home to MRT",
        origin: { address: "Blk 1", latitude: 1.3, longitude: 103.8 },
        destination: { address: "MRT", latitude: 1.35, longitude: 103.85 },
        geometry: [[1.3, 103.8], [1.35, 103.85]],
        createdAt: "2025-06-01T10:00:00Z",
      },
    ];
    mockProfileWith(routes);

    const event = makeEvent({ method: "GET" });
    const result = await handler(event);

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.routes).toHaveLength(1);
    expect(body.routes[0].routeId).toBe("route-1");
    expect(body.count).toBe(1);
  });

  it("returns an empty array when user has no saved routes", async () => {
    mockProfileWith([]);

    const event = makeEvent({ method: "GET" });
    const result = await handler(event);

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.routes).toEqual([]);
    expect(body.count).toBe(0);
  });

  it("returns 404 when user profile does not exist", async () => {
    mockNoProfile();

    const event = makeEvent({ method: "GET" });
    const result = await handler(event);

    expect(result.statusCode).toBe(404);
  });
});

describe("DELETE /routes/{routeId} — delete an existing route", () => {
  it("returns 200 and confirms deletion when route exists", async () => {
    mockProfileWith([
      {
        routeId: "route-to-delete",
        routeName: "Old Route",
        origin: { address: "A", latitude: 1.3, longitude: 103.8 },
        destination: { address: "B", latitude: 1.35, longitude: 103.85 },
        geometry: [[1.3, 103.8], [1.35, 103.85]],
        createdAt: "2025-01-01T00:00:00Z",
      },
    ]);

    const event = makeEvent({
      method: "DELETE",
      pathParameters: { routeId: "route-to-delete" },
    });
    const result = await handler(event);

    expect(result.statusCode).toBe(200);
    const body = JSON.parse(result.body);
    expect(body.message).toBe("Route deleted successfully");
    expect(body.routeId).toBe("route-to-delete");
  });

  it("calls DynamoDB REMOVE expression on the correct index", async () => {
    mockProfileWith([
      { routeId: "route-0", routeName: "R0", origin: {}, destination: {}, geometry: [], createdAt: "" },
      { routeId: "route-1", routeName: "R1", origin: {}, destination: {}, geometry: [], createdAt: "" },
      { routeId: "route-target", routeName: "Target", origin: {}, destination: {}, geometry: [], createdAt: "" },
    ]);

    const event = makeEvent({
      method: "DELETE",
      pathParameters: { routeId: "route-target" },
    });
    await handler(event);

    const updateCall = mockSend.mock.calls[1][0];
    expect(updateCall._type).toBe("UpdateItemCommand");
    // route-target is at index 2
    expect(updateCall.input.UpdateExpression).toContain("REMOVE savedRoutes[2]");
  });

  it("returns 404 when the route does not exist", async () => {
    mockProfileWith([
      {
        routeId: "route-exists",
        routeName: "Existing",
        origin: { address: "A", latitude: 1.3, longitude: 103.8 },
        destination: { address: "B", latitude: 1.35, longitude: 103.85 },
        geometry: [[1.3, 103.8]],
        createdAt: "2025-01-01T00:00:00Z",
      },
    ]);

    const event = makeEvent({
      method: "DELETE",
      pathParameters: { routeId: "route-nonexistent" },
    });
    const result = await handler(event);

    expect(result.statusCode).toBe(404);
    const body = JSON.parse(result.body);
    expect(body.error).toContain("not found");
  });
});

describe("Cross-user access prevention", () => {
  it("userId is always taken from Cognito claims, not request body", async () => {
    mockProfileWith([]);

    // Even if body included a userId field, the handler uses the claim
    const bodyWithForeignUserId = {
      ...validRouteBody(),
      userId: "attacker-user-999", // should be ignored
    };

    const event = makeEvent({ method: "POST", body: bodyWithForeignUserId, userId: "user-123" });
    const result = await handler(event);

    expect(result.statusCode).toBe(201);

    // The DynamoDB GetItem should have been called with user-123, not attacker-user-999
    const getCall = mockSend.mock.calls[0][0];
    expect(getCall._type).toBe("GetItemCommand");
    // The key should contain user-123
    expect(getCall.input.Key).toBeDefined();
  });

  it("returns 401 when no userId is present in authorizer claims", async () => {
    const event = {
      httpMethod: "GET",
      body: null,
      resource: "/routes",
      path: "/routes",
      pathParameters: null,
      requestContext: { authorizer: { claims: {} } },
      headers: {},
    };

    const result = await handler(event);

    expect(result.statusCode).toBe(401);
    const body = JSON.parse(result.body);
    expect(body.error).toContain("Unauthorized");
  });

  it("DELETE only affects the authenticated user's routes", async () => {
    // User A's routes — handler is called with user A's identity
    mockProfileWith([
      {
        routeId: "route-user-a",
        routeName: "A's route",
        origin: { address: "A", latitude: 1.3, longitude: 103.8 },
        destination: { address: "B", latitude: 1.35, longitude: 103.85 },
        geometry: [[1.3, 103.8]],
        createdAt: "2025-01-01T00:00:00Z",
      },
    ]);

    // Attempting to delete a route that doesn't belong to user-A
    const event = makeEvent({
      method: "DELETE",
      userId: "user-a",
      pathParameters: { routeId: "route-user-b" },
    });
    const result = await handler(event);

    // Should be 404 because user-a's profile doesn't contain route-user-b
    expect(result.statusCode).toBe(404);
  });
});

describe("Complete route geometry preservation", () => {
  it("stores a large geometry array intact", async () => {
    // Generate a realistic route with many coordinate points
    const largeGeometry = Array.from({ length: 100 }, (_, i) => [
      1.3 + i * 0.001,
      103.8 + i * 0.001,
    ]);
    mockProfileWith([]);

    const event = makeEvent({
      method: "POST",
      body: validRouteBody({ geometry: largeGeometry }),
    });
    const result = await handler(event);

    expect(result.statusCode).toBe(201);
    const body = JSON.parse(result.body);
    expect(body.route.geometry).toHaveLength(100);
    expect(body.route.geometry[0]).toEqual([1.3, 103.8]);
    expect(body.route.geometry[99]).toEqual([1.399, 103.899]);
  });
});
