"use strict";
/**
 * User Route Management — Search Route Handler
 *
 * Endpoint: GET /routes/search?origin={address}&destination={address}
 *
 * Flow:
 *  1. Geocode origin and destination addresses via OneMap Search API
 *  2. If multiple results for either, return top 5 for user selection
 *  3. If zero results for either, return error prompting refinement
 *  4. Once coordinates resolved, call OneMap BFA Routing endpoint
 *  5. Return the route geometry and metadata to the caller
 *
 * Requirements addressed: 4.1, 4.2, 4.7, 4.8, 4.9
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.handler = void 0;
const onemap_client_1 = require("../../shared/onemap-client");
// ─── Helpers ─────────────────────────────────────────────────────────────────────
const CORS_HEADERS = {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
};
function response(statusCode, body) {
    return {
        statusCode,
        headers: CORS_HEADERS,
        body: JSON.stringify(body),
    };
}
// ─── Handler ─────────────────────────────────────────────────────────────────────
/**
 * Lambda handler for GET /routes/search
 *
 * Query parameters:
 *  - origin: The origin address string
 *  - destination: The destination address string
 *  - originLat, originLng: (optional) Pre-resolved origin coordinates
 *  - destLat, destLng: (optional) Pre-resolved destination coordinates
 *
 * When coordinates are provided directly (e.g., after user selects from
 * multiple geocoding results), geocoding is skipped for that endpoint.
 */
async function handler(event) {
    const params = event.queryStringParameters;
    if (!params) {
        return response(400, {
            status: "error",
            message: "Missing query parameters. Provide 'origin' and 'destination' addresses.",
        });
    }
    const originAddress = params.origin;
    const destinationAddress = params.destination;
    const originLat = params.originLat ? parseFloat(params.originLat) : undefined;
    const originLng = params.originLng ? parseFloat(params.originLng) : undefined;
    const destLat = params.destLat ? parseFloat(params.destLat) : undefined;
    const destLng = params.destLng ? parseFloat(params.destLng) : undefined;
    // Validate that at least address or coordinates are provided for both endpoints
    const hasOriginCoords = originLat !== undefined && originLng !== undefined && !isNaN(originLat) && !isNaN(originLng);
    const hasDestCoords = destLat !== undefined && destLng !== undefined && !isNaN(destLat) && !isNaN(destLng);
    if (!originAddress && !hasOriginCoords) {
        return response(400, {
            status: "error",
            message: "Origin is required. Provide 'origin' address or 'originLat'/'originLng' coordinates.",
            field: "origin",
        });
    }
    if (!destinationAddress && !hasDestCoords) {
        return response(400, {
            status: "error",
            message: "Destination is required. Provide 'destination' address or 'destLat'/'destLng' coordinates.",
            field: "destination",
        });
    }
    // ─── Step 1: Resolve origin ──────────────────────────────────────────────────
    let resolvedOrigin = null;
    let originNeedsSelection = false;
    let originLocations;
    let originMessage;
    if (hasOriginCoords) {
        resolvedOrigin = {
            address: originAddress || `${originLat},${originLng}`,
            latitude: originLat,
            longitude: originLng,
            postalCode: "",
            building: "",
        };
    }
    else {
        try {
            const originResult = await (0, onemap_client_1.resolveAddress)(originAddress);
            if (originResult.status === "none") {
                return response(400, {
                    status: "error",
                    message: originResult.message || "Origin address could not be found. Please refine your input.",
                    field: "origin",
                });
            }
            else if (originResult.status === "multiple") {
                originNeedsSelection = true;
                originLocations = originResult.locations;
                originMessage = originResult.message;
            }
            else {
                // Single result — use it directly
                resolvedOrigin = originResult.locations[0];
            }
        }
        catch (err) {
            console.error("Geocoding error for origin:", err);
            return response(502, {
                status: "error",
                message: "Unable to geocode origin address. The geocoding service is temporarily unavailable.",
                field: "origin",
            });
        }
    }
    // ─── Step 2: Resolve destination ─────────────────────────────────────────────
    let resolvedDestination = null;
    let destNeedsSelection = false;
    let destLocations;
    let destMessage;
    if (hasDestCoords) {
        resolvedDestination = {
            address: destinationAddress || `${destLat},${destLng}`,
            latitude: destLat,
            longitude: destLng,
            postalCode: "",
            building: "",
        };
    }
    else {
        try {
            const destResult = await (0, onemap_client_1.resolveAddress)(destinationAddress);
            if (destResult.status === "none") {
                return response(400, {
                    status: "error",
                    message: destResult.message || "Destination address could not be found. Please refine your input.",
                    field: "destination",
                });
            }
            else if (destResult.status === "multiple") {
                destNeedsSelection = true;
                destLocations = destResult.locations;
                destMessage = destResult.message;
            }
            else {
                resolvedDestination = destResult.locations[0];
            }
        }
        catch (err) {
            console.error("Geocoding error for destination:", err);
            return response(502, {
                status: "error",
                message: "Unable to geocode destination address. The geocoding service is temporarily unavailable.",
                field: "destination",
            });
        }
    }
    // ─── Step 3: If either needs selection, return choices ───────────────────────
    if (originNeedsSelection || destNeedsSelection) {
        const selectionResponse = {
            status: "selection_required",
            field: originNeedsSelection && destNeedsSelection
                ? "both"
                : originNeedsSelection
                    ? "origin"
                    : "destination",
        };
        if (originNeedsSelection) {
            selectionResponse.origin = {
                resolved: false,
                locations: originLocations,
                message: originMessage,
            };
        }
        else {
            selectionResponse.origin = { resolved: true };
        }
        if (destNeedsSelection) {
            selectionResponse.destination = {
                resolved: false,
                locations: destLocations,
                message: destMessage,
            };
        }
        else {
            selectionResponse.destination = { resolved: true };
        }
        return response(300, selectionResponse);
    }
    // ─── Step 4: Call BFA Routing ────────────────────────────────────────────────
    if (!resolvedOrigin || !resolvedDestination) {
        return response(500, {
            status: "error",
            message: "Internal error resolving coordinates.",
        });
    }
    let routeResult;
    try {
        routeResult = await (0, onemap_client_1.getBFARoute)(resolvedOrigin.latitude, resolvedOrigin.longitude, resolvedDestination.latitude, resolvedDestination.longitude);
    }
    catch (err) {
        console.error("BFA routing error:", err);
        return response(503, {
            status: "error",
            message: "Routing is temporarily unavailable. Please try again later.",
        });
    }
    // ─── Step 5: Return successful route ─────────────────────────────────────────
    return response(200, {
        status: "route_found",
        route: {
            origin: resolvedOrigin,
            destination: resolvedDestination,
            routeGeometry: routeResult.routeGeometry,
            routeInstructions: routeResult.routeInstructions,
            routeName: routeResult.routeName,
            totalTime: routeResult.totalTime,
            totalDistance: routeResult.totalDistance,
            coordinates: routeResult.coordinates,
        },
    });
}
exports.handler = handler;
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoic2VhcmNoLXJvdXRlLmpzIiwic291cmNlUm9vdCI6IiIsInNvdXJjZXMiOlsiLi4vLi4vLi4vLi4vc3JjL2xhbWJkYXMvdXNlci1yb3V0ZS1tYW5hZ2VtZW50L3NlYXJjaC1yb3V0ZS50cyJdLCJuYW1lcyI6W10sIm1hcHBpbmdzIjoiO0FBQUE7Ozs7Ozs7Ozs7Ozs7R0FhRzs7O0FBRUgsOERBS29DO0FBdURwQyxvRkFBb0Y7QUFFcEYsTUFBTSxZQUFZLEdBQUc7SUFDbkIsY0FBYyxFQUFFLGtCQUFrQjtJQUNsQyw2QkFBNkIsRUFBRSxHQUFHO0lBQ2xDLDhCQUE4QixFQUFFLDRCQUE0QjtDQUM3RCxDQUFDO0FBRUYsU0FBUyxRQUFRLENBQUMsVUFBa0IsRUFBRSxJQUF5QjtJQUM3RCxPQUFPO1FBQ0wsVUFBVTtRQUNWLE9BQU8sRUFBRSxZQUFZO1FBQ3JCLElBQUksRUFBRSxJQUFJLENBQUMsU0FBUyxDQUFDLElBQUksQ0FBQztLQUMzQixDQUFDO0FBQ0osQ0FBQztBQUVELG9GQUFvRjtBQUVwRjs7Ozs7Ozs7Ozs7R0FXRztBQUNJLEtBQUssVUFBVSxPQUFPLENBQUMsS0FBc0I7SUFDbEQsTUFBTSxNQUFNLEdBQUcsS0FBSyxDQUFDLHFCQUFxQixDQUFDO0lBRTNDLElBQUksQ0FBQyxNQUFNLEVBQUUsQ0FBQztRQUNaLE9BQU8sUUFBUSxDQUFDLEdBQUcsRUFBRTtZQUNuQixNQUFNLEVBQUUsT0FBTztZQUNmLE9BQU8sRUFBRSx5RUFBeUU7U0FDbkYsQ0FBQyxDQUFDO0lBQ0wsQ0FBQztJQUVELE1BQU0sYUFBYSxHQUFHLE1BQU0sQ0FBQyxNQUFNLENBQUM7SUFDcEMsTUFBTSxrQkFBa0IsR0FBRyxNQUFNLENBQUMsV0FBVyxDQUFDO0lBQzlDLE1BQU0sU0FBUyxHQUFHLE1BQU0sQ0FBQyxTQUFTLENBQUMsQ0FBQyxDQUFDLFVBQVUsQ0FBQyxNQUFNLENBQUMsU0FBUyxDQUFDLENBQUMsQ0FBQyxDQUFDLFNBQVMsQ0FBQztJQUM5RSxNQUFNLFNBQVMsR0FBRyxNQUFNLENBQUMsU0FBUyxDQUFDLENBQUMsQ0FBQyxVQUFVLENBQUMsTUFBTSxDQUFDLFNBQVMsQ0FBQyxDQUFDLENBQUMsQ0FBQyxTQUFTLENBQUM7SUFDOUUsTUFBTSxPQUFPLEdBQUcsTUFBTSxDQUFDLE9BQU8sQ0FBQyxDQUFDLENBQUMsVUFBVSxDQUFDLE1BQU0sQ0FBQyxPQUFPLENBQUMsQ0FBQyxDQUFDLENBQUMsU0FBUyxDQUFDO0lBQ3hFLE1BQU0sT0FBTyxHQUFHLE1BQU0sQ0FBQyxPQUFPLENBQUMsQ0FBQyxDQUFDLFVBQVUsQ0FBQyxNQUFNLENBQUMsT0FBTyxDQUFDLENBQUMsQ0FBQyxDQUFDLFNBQVMsQ0FBQztJQUV4RSxnRkFBZ0Y7SUFDaEYsTUFBTSxlQUFlLEdBQUcsU0FBUyxLQUFLLFNBQVMsSUFBSSxTQUFTLEtBQUssU0FBUyxJQUFJLENBQUMsS0FBSyxDQUFDLFNBQVMsQ0FBQyxJQUFJLENBQUMsS0FBSyxDQUFDLFNBQVMsQ0FBQyxDQUFDO0lBQ3JILE1BQU0sYUFBYSxHQUFHLE9BQU8sS0FBSyxTQUFTLElBQUksT0FBTyxLQUFLLFNBQVMsSUFBSSxDQUFDLEtBQUssQ0FBQyxPQUFPLENBQUMsSUFBSSxDQUFDLEtBQUssQ0FBQyxPQUFPLENBQUMsQ0FBQztJQUUzRyxJQUFJLENBQUMsYUFBYSxJQUFJLENBQUMsZUFBZSxFQUFFLENBQUM7UUFDdkMsT0FBTyxRQUFRLENBQUMsR0FBRyxFQUFFO1lBQ25CLE1BQU0sRUFBRSxPQUFPO1lBQ2YsT0FBTyxFQUFFLHNGQUFzRjtZQUMvRixLQUFLLEVBQUUsUUFBUTtTQUNoQixDQUFDLENBQUM7SUFDTCxDQUFDO0lBRUQsSUFBSSxDQUFDLGtCQUFrQixJQUFJLENBQUMsYUFBYSxFQUFFLENBQUM7UUFDMUMsT0FBTyxRQUFRLENBQUMsR0FBRyxFQUFFO1lBQ25CLE1BQU0sRUFBRSxPQUFPO1lBQ2YsT0FBTyxFQUFFLDRGQUE0RjtZQUNyRyxLQUFLLEVBQUUsYUFBYTtTQUNyQixDQUFDLENBQUM7SUFDTCxDQUFDO0lBRUQsZ0ZBQWdGO0lBQ2hGLElBQUksY0FBYyxHQUE0QixJQUFJLENBQUM7SUFDbkQsSUFBSSxvQkFBb0IsR0FBRyxLQUFLLENBQUM7SUFDakMsSUFBSSxlQUErQyxDQUFDO0lBQ3BELElBQUksYUFBaUMsQ0FBQztJQUV0QyxJQUFJLGVBQWUsRUFBRSxDQUFDO1FBQ3BCLGNBQWMsR0FBRztZQUNmLE9BQU8sRUFBRSxhQUFhLElBQUksR0FBRyxTQUFTLElBQUksU0FBUyxFQUFFO1lBQ3JELFFBQVEsRUFBRSxTQUFVO1lBQ3BCLFNBQVMsRUFBRSxTQUFVO1lBQ3JCLFVBQVUsRUFBRSxFQUFFO1lBQ2QsUUFBUSxFQUFFLEVBQUU7U0FDYixDQUFDO0lBQ0osQ0FBQztTQUFNLENBQUM7UUFDTixJQUFJLENBQUM7WUFDSCxNQUFNLFlBQVksR0FBRyxNQUFNLElBQUEsOEJBQWMsRUFBQyxhQUFjLENBQUMsQ0FBQztZQUMxRCxJQUFJLFlBQVksQ0FBQyxNQUFNLEtBQUssTUFBTSxFQUFFLENBQUM7Z0JBQ25DLE9BQU8sUUFBUSxDQUFDLEdBQUcsRUFBRTtvQkFDbkIsTUFBTSxFQUFFLE9BQU87b0JBQ2YsT0FBTyxFQUFFLFlBQVksQ0FBQyxPQUFPLElBQUksOERBQThEO29CQUMvRixLQUFLLEVBQUUsUUFBUTtpQkFDaEIsQ0FBQyxDQUFDO1lBQ0wsQ0FBQztpQkFBTSxJQUFJLFlBQVksQ0FBQyxNQUFNLEtBQUssVUFBVSxFQUFFLENBQUM7Z0JBQzlDLG9CQUFvQixHQUFHLElBQUksQ0FBQztnQkFDNUIsZUFBZSxHQUFHLFlBQVksQ0FBQyxTQUFTLENBQUM7Z0JBQ3pDLGFBQWEsR0FBRyxZQUFZLENBQUMsT0FBTyxDQUFDO1lBQ3ZDLENBQUM7aUJBQU0sQ0FBQztnQkFDTixrQ0FBa0M7Z0JBQ2xDLGNBQWMsR0FBRyxZQUFZLENBQUMsU0FBUyxDQUFDLENBQUMsQ0FBQyxDQUFDO1lBQzdDLENBQUM7UUFDSCxDQUFDO1FBQUMsT0FBTyxHQUFHLEVBQUUsQ0FBQztZQUNiLE9BQU8sQ0FBQyxLQUFLLENBQUMsNkJBQTZCLEVBQUUsR0FBRyxDQUFDLENBQUM7WUFDbEQsT0FBTyxRQUFRLENBQUMsR0FBRyxFQUFFO2dCQUNuQixNQUFNLEVBQUUsT0FBTztnQkFDZixPQUFPLEVBQUUscUZBQXFGO2dCQUM5RixLQUFLLEVBQUUsUUFBUTthQUNoQixDQUFDLENBQUM7UUFDTCxDQUFDO0lBQ0gsQ0FBQztJQUVELGdGQUFnRjtJQUNoRixJQUFJLG1CQUFtQixHQUE0QixJQUFJLENBQUM7SUFDeEQsSUFBSSxrQkFBa0IsR0FBRyxLQUFLLENBQUM7SUFDL0IsSUFBSSxhQUE2QyxDQUFDO0lBQ2xELElBQUksV0FBK0IsQ0FBQztJQUVwQyxJQUFJLGFBQWEsRUFBRSxDQUFDO1FBQ2xCLG1CQUFtQixHQUFHO1lBQ3BCLE9BQU8sRUFBRSxrQkFBa0IsSUFBSSxHQUFHLE9BQU8sSUFBSSxPQUFPLEVBQUU7WUFDdEQsUUFBUSxFQUFFLE9BQVE7WUFDbEIsU0FBUyxFQUFFLE9BQVE7WUFDbkIsVUFBVSxFQUFFLEVBQUU7WUFDZCxRQUFRLEVBQUUsRUFBRTtTQUNiLENBQUM7SUFDSixDQUFDO1NBQU0sQ0FBQztRQUNOLElBQUksQ0FBQztZQUNILE1BQU0sVUFBVSxHQUFHLE1BQU0sSUFBQSw4QkFBYyxFQUFDLGtCQUFtQixDQUFDLENBQUM7WUFDN0QsSUFBSSxVQUFVLENBQUMsTUFBTSxLQUFLLE1BQU0sRUFBRSxDQUFDO2dCQUNqQyxPQUFPLFFBQVEsQ0FBQyxHQUFHLEVBQUU7b0JBQ25CLE1BQU0sRUFBRSxPQUFPO29CQUNmLE9BQU8sRUFBRSxVQUFVLENBQUMsT0FBTyxJQUFJLG1FQUFtRTtvQkFDbEcsS0FBSyxFQUFFLGFBQWE7aUJBQ3JCLENBQUMsQ0FBQztZQUNMLENBQUM7aUJBQU0sSUFBSSxVQUFVLENBQUMsTUFBTSxLQUFLLFVBQVUsRUFBRSxDQUFDO2dCQUM1QyxrQkFBa0IsR0FBRyxJQUFJLENBQUM7Z0JBQzFCLGFBQWEsR0FBRyxVQUFVLENBQUMsU0FBUyxDQUFDO2dCQUNyQyxXQUFXLEdBQUcsVUFBVSxDQUFDLE9BQU8sQ0FBQztZQUNuQyxDQUFDO2lCQUFNLENBQUM7Z0JBQ04sbUJBQW1CLEdBQUcsVUFBVSxDQUFDLFNBQVMsQ0FBQyxDQUFDLENBQUMsQ0FBQztZQUNoRCxDQUFDO1FBQ0gsQ0FBQztRQUFDLE9BQU8sR0FBRyxFQUFFLENBQUM7WUFDYixPQUFPLENBQUMsS0FBSyxDQUFDLGtDQUFrQyxFQUFFLEdBQUcsQ0FBQyxDQUFDO1lBQ3ZELE9BQU8sUUFBUSxDQUFDLEdBQUcsRUFBRTtnQkFDbkIsTUFBTSxFQUFFLE9BQU87Z0JBQ2YsT0FBTyxFQUFFLDBGQUEwRjtnQkFDbkcsS0FBSyxFQUFFLGFBQWE7YUFDckIsQ0FBQyxDQUFDO1FBQ0wsQ0FBQztJQUNILENBQUM7SUFFRCxnRkFBZ0Y7SUFDaEYsSUFBSSxvQkFBb0IsSUFBSSxrQkFBa0IsRUFBRSxDQUFDO1FBQy9DLE1BQU0saUJBQWlCLEdBQWlDO1lBQ3RELE1BQU0sRUFBRSxvQkFBb0I7WUFDNUIsS0FBSyxFQUFFLG9CQUFvQixJQUFJLGtCQUFrQjtnQkFDL0MsQ0FBQyxDQUFDLE1BQU07Z0JBQ1IsQ0FBQyxDQUFDLG9CQUFvQjtvQkFDcEIsQ0FBQyxDQUFDLFFBQVE7b0JBQ1YsQ0FBQyxDQUFDLGFBQWE7U0FDcEIsQ0FBQztRQUVGLElBQUksb0JBQW9CLEVBQUUsQ0FBQztZQUN6QixpQkFBaUIsQ0FBQyxNQUFNLEdBQUc7Z0JBQ3pCLFFBQVEsRUFBRSxLQUFLO2dCQUNmLFNBQVMsRUFBRSxlQUFlO2dCQUMxQixPQUFPLEVBQUUsYUFBYTthQUN2QixDQUFDO1FBQ0osQ0FBQzthQUFNLENBQUM7WUFDTixpQkFBaUIsQ0FBQyxNQUFNLEdBQUcsRUFBRSxRQUFRLEVBQUUsSUFBSSxFQUFFLENBQUM7UUFDaEQsQ0FBQztRQUVELElBQUksa0JBQWtCLEVBQUUsQ0FBQztZQUN2QixpQkFBaUIsQ0FBQyxXQUFXLEdBQUc7Z0JBQzlCLFFBQVEsRUFBRSxLQUFLO2dCQUNmLFNBQVMsRUFBRSxhQUFhO2dCQUN4QixPQUFPLEVBQUUsV0FBVzthQUNyQixDQUFDO1FBQ0osQ0FBQzthQUFNLENBQUM7WUFDTixpQkFBaUIsQ0FBQyxXQUFXLEdBQUcsRUFBRSxRQUFRLEVBQUUsSUFBSSxFQUFFLENBQUM7UUFDckQsQ0FBQztRQUVELE9BQU8sUUFBUSxDQUFDLEdBQUcsRUFBRSxpQkFBaUIsQ0FBQyxDQUFDO0lBQzFDLENBQUM7SUFFRCxnRkFBZ0Y7SUFDaEYsSUFBSSxDQUFDLGNBQWMsSUFBSSxDQUFDLG1CQUFtQixFQUFFLENBQUM7UUFDNUMsT0FBTyxRQUFRLENBQUMsR0FBRyxFQUFFO1lBQ25CLE1BQU0sRUFBRSxPQUFPO1lBQ2YsT0FBTyxFQUFFLHVDQUF1QztTQUNqRCxDQUFDLENBQUM7SUFDTCxDQUFDO0lBRUQsSUFBSSxXQUEyQixDQUFDO0lBQ2hDLElBQUksQ0FBQztRQUNILFdBQVcsR0FBRyxNQUFNLElBQUEsMkJBQVcsRUFDN0IsY0FBYyxDQUFDLFFBQVEsRUFDdkIsY0FBYyxDQUFDLFNBQVMsRUFDeEIsbUJBQW1CLENBQUMsUUFBUSxFQUM1QixtQkFBbUIsQ0FBQyxTQUFTLENBQzlCLENBQUM7SUFDSixDQUFDO0lBQUMsT0FBTyxHQUFHLEVBQUUsQ0FBQztRQUNiLE9BQU8sQ0FBQyxLQUFLLENBQUMsb0JBQW9CLEVBQUUsR0FBRyxDQUFDLENBQUM7UUFDekMsT0FBTyxRQUFRLENBQUMsR0FBRyxFQUFFO1lBQ25CLE1BQU0sRUFBRSxPQUFPO1lBQ2YsT0FBTyxFQUFFLDZEQUE2RDtTQUN2RSxDQUFDLENBQUM7SUFDTCxDQUFDO0lBRUQsZ0ZBQWdGO0lBQ2hGLE9BQU8sUUFBUSxDQUFDLEdBQUcsRUFBRTtRQUNuQixNQUFNLEVBQUUsYUFBYTtRQUNyQixLQUFLLEVBQUU7WUFDTCxNQUFNLEVBQUUsY0FBYztZQUN0QixXQUFXLEVBQUUsbUJBQW1CO1lBQ2hDLGFBQWEsRUFBRSxXQUFXLENBQUMsYUFBYTtZQUN4QyxpQkFBaUIsRUFBRSxXQUFXLENBQUMsaUJBQWlCO1lBQ2hELFNBQVMsRUFBRSxXQUFXLENBQUMsU0FBUztZQUNoQyxTQUFTLEVBQUUsV0FBVyxDQUFDLFNBQVM7WUFDaEMsYUFBYSxFQUFFLFdBQVcsQ0FBQyxhQUFhO1lBQ3hDLFdBQVcsRUFBRSxXQUFXLENBQUMsV0FBVztTQUNyQztLQUNGLENBQUMsQ0FBQztBQUNMLENBQUM7QUE5TEQsMEJBOExDIiwic291cmNlc0NvbnRlbnQiOlsiLyoqXG4gKiBVc2VyIFJvdXRlIE1hbmFnZW1lbnQg4oCUIFNlYXJjaCBSb3V0ZSBIYW5kbGVyXG4gKlxuICogRW5kcG9pbnQ6IEdFVCAvcm91dGVzL3NlYXJjaD9vcmlnaW49e2FkZHJlc3N9JmRlc3RpbmF0aW9uPXthZGRyZXNzfVxuICpcbiAqIEZsb3c6XG4gKiAgMS4gR2VvY29kZSBvcmlnaW4gYW5kIGRlc3RpbmF0aW9uIGFkZHJlc3NlcyB2aWEgT25lTWFwIFNlYXJjaCBBUElcbiAqICAyLiBJZiBtdWx0aXBsZSByZXN1bHRzIGZvciBlaXRoZXIsIHJldHVybiB0b3AgNSBmb3IgdXNlciBzZWxlY3Rpb25cbiAqICAzLiBJZiB6ZXJvIHJlc3VsdHMgZm9yIGVpdGhlciwgcmV0dXJuIGVycm9yIHByb21wdGluZyByZWZpbmVtZW50XG4gKiAgNC4gT25jZSBjb29yZGluYXRlcyByZXNvbHZlZCwgY2FsbCBPbmVNYXAgQkZBIFJvdXRpbmcgZW5kcG9pbnRcbiAqICA1LiBSZXR1cm4gdGhlIHJvdXRlIGdlb21ldHJ5IGFuZCBtZXRhZGF0YSB0byB0aGUgY2FsbGVyXG4gKlxuICogUmVxdWlyZW1lbnRzIGFkZHJlc3NlZDogNC4xLCA0LjIsIDQuNywgNC44LCA0LjlcbiAqL1xuXG5pbXBvcnQge1xuICByZXNvbHZlQWRkcmVzcyxcbiAgZ2V0QkZBUm91dGUsXG4gIEdlb2NvZGVkTG9jYXRpb24sXG4gIEJGQVJvdXRlUmVzdWx0LFxufSBmcm9tIFwiLi4vLi4vc2hhcmVkL29uZW1hcC1jbGllbnRcIjtcblxuLy8g4pSA4pSA4pSAIFR5cGVzIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxuXG5pbnRlcmZhY2UgQVBJR2F0ZXdheUV2ZW50IHtcbiAgcXVlcnlTdHJpbmdQYXJhbWV0ZXJzPzogUmVjb3JkPHN0cmluZywgc3RyaW5nIHwgdW5kZWZpbmVkPiB8IG51bGw7XG4gIGhlYWRlcnM/OiBSZWNvcmQ8c3RyaW5nLCBzdHJpbmcgfCB1bmRlZmluZWQ+O1xufVxuXG5pbnRlcmZhY2UgQVBJR2F0ZXdheVJlc3BvbnNlIHtcbiAgc3RhdHVzQ29kZTogbnVtYmVyO1xuICBoZWFkZXJzOiBSZWNvcmQ8c3RyaW5nLCBzdHJpbmc+O1xuICBib2R5OiBzdHJpbmc7XG59XG5cbmludGVyZmFjZSBTZWFyY2hSb3V0ZVN1Y2Nlc3NSZXNwb25zZSB7XG4gIHN0YXR1czogXCJyb3V0ZV9mb3VuZFwiO1xuICByb3V0ZToge1xuICAgIG9yaWdpbjogR2VvY29kZWRMb2NhdGlvbjtcbiAgICBkZXN0aW5hdGlvbjogR2VvY29kZWRMb2NhdGlvbjtcbiAgICByb3V0ZUdlb21ldHJ5OiBzdHJpbmc7XG4gICAgcm91dGVJbnN0cnVjdGlvbnM6IHVua25vd25bXTtcbiAgICByb3V0ZU5hbWU6IHN0cmluZ1tdO1xuICAgIHRvdGFsVGltZTogbnVtYmVyO1xuICAgIHRvdGFsRGlzdGFuY2U6IG51bWJlcjtcbiAgICBjb29yZGluYXRlczogQXJyYXk8W251bWJlciwgbnVtYmVyXT47XG4gIH07XG59XG5cbmludGVyZmFjZSBTZWFyY2hSb3V0ZVNlbGVjdGlvblJlc3BvbnNlIHtcbiAgc3RhdHVzOiBcInNlbGVjdGlvbl9yZXF1aXJlZFwiO1xuICBmaWVsZDogXCJvcmlnaW5cIiB8IFwiZGVzdGluYXRpb25cIiB8IFwiYm90aFwiO1xuICBvcmlnaW4/OiB7XG4gICAgcmVzb2x2ZWQ6IGJvb2xlYW47XG4gICAgbG9jYXRpb25zPzogR2VvY29kZWRMb2NhdGlvbltdO1xuICAgIG1lc3NhZ2U/OiBzdHJpbmc7XG4gIH07XG4gIGRlc3RpbmF0aW9uPzoge1xuICAgIHJlc29sdmVkOiBib29sZWFuO1xuICAgIGxvY2F0aW9ucz86IEdlb2NvZGVkTG9jYXRpb25bXTtcbiAgICBtZXNzYWdlPzogc3RyaW5nO1xuICB9O1xufVxuXG5pbnRlcmZhY2UgU2VhcmNoUm91dGVFcnJvclJlc3BvbnNlIHtcbiAgc3RhdHVzOiBcImVycm9yXCI7XG4gIG1lc3NhZ2U6IHN0cmluZztcbiAgZmllbGQ/OiBcIm9yaWdpblwiIHwgXCJkZXN0aW5hdGlvblwiO1xufVxuXG50eXBlIFNlYXJjaFJvdXRlUmVzcG9uc2UgPVxuICB8IFNlYXJjaFJvdXRlU3VjY2Vzc1Jlc3BvbnNlXG4gIHwgU2VhcmNoUm91dGVTZWxlY3Rpb25SZXNwb25zZVxuICB8IFNlYXJjaFJvdXRlRXJyb3JSZXNwb25zZTtcblxuLy8g4pSA4pSA4pSAIEhlbHBlcnMg4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSAXG5cbmNvbnN0IENPUlNfSEVBREVSUyA9IHtcbiAgXCJDb250ZW50LVR5cGVcIjogXCJhcHBsaWNhdGlvbi9qc29uXCIsXG4gIFwiQWNjZXNzLUNvbnRyb2wtQWxsb3ctT3JpZ2luXCI6IFwiKlwiLFxuICBcIkFjY2Vzcy1Db250cm9sLUFsbG93LUhlYWRlcnNcIjogXCJDb250ZW50LVR5cGUsQXV0aG9yaXphdGlvblwiLFxufTtcblxuZnVuY3Rpb24gcmVzcG9uc2Uoc3RhdHVzQ29kZTogbnVtYmVyLCBib2R5OiBTZWFyY2hSb3V0ZVJlc3BvbnNlKTogQVBJR2F0ZXdheVJlc3BvbnNlIHtcbiAgcmV0dXJuIHtcbiAgICBzdGF0dXNDb2RlLFxuICAgIGhlYWRlcnM6IENPUlNfSEVBREVSUyxcbiAgICBib2R5OiBKU09OLnN0cmluZ2lmeShib2R5KSxcbiAgfTtcbn1cblxuLy8g4pSA4pSA4pSAIEhhbmRsZXIg4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSAXG5cbi8qKlxuICogTGFtYmRhIGhhbmRsZXIgZm9yIEdFVCAvcm91dGVzL3NlYXJjaFxuICpcbiAqIFF1ZXJ5IHBhcmFtZXRlcnM6XG4gKiAgLSBvcmlnaW46IFRoZSBvcmlnaW4gYWRkcmVzcyBzdHJpbmdcbiAqICAtIGRlc3RpbmF0aW9uOiBUaGUgZGVzdGluYXRpb24gYWRkcmVzcyBzdHJpbmdcbiAqICAtIG9yaWdpbkxhdCwgb3JpZ2luTG5nOiAob3B0aW9uYWwpIFByZS1yZXNvbHZlZCBvcmlnaW4gY29vcmRpbmF0ZXNcbiAqICAtIGRlc3RMYXQsIGRlc3RMbmc6IChvcHRpb25hbCkgUHJlLXJlc29sdmVkIGRlc3RpbmF0aW9uIGNvb3JkaW5hdGVzXG4gKlxuICogV2hlbiBjb29yZGluYXRlcyBhcmUgcHJvdmlkZWQgZGlyZWN0bHkgKGUuZy4sIGFmdGVyIHVzZXIgc2VsZWN0cyBmcm9tXG4gKiBtdWx0aXBsZSBnZW9jb2RpbmcgcmVzdWx0cyksIGdlb2NvZGluZyBpcyBza2lwcGVkIGZvciB0aGF0IGVuZHBvaW50LlxuICovXG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gaGFuZGxlcihldmVudDogQVBJR2F0ZXdheUV2ZW50KTogUHJvbWlzZTxBUElHYXRld2F5UmVzcG9uc2U+IHtcbiAgY29uc3QgcGFyYW1zID0gZXZlbnQucXVlcnlTdHJpbmdQYXJhbWV0ZXJzO1xuXG4gIGlmICghcGFyYW1zKSB7XG4gICAgcmV0dXJuIHJlc3BvbnNlKDQwMCwge1xuICAgICAgc3RhdHVzOiBcImVycm9yXCIsXG4gICAgICBtZXNzYWdlOiBcIk1pc3NpbmcgcXVlcnkgcGFyYW1ldGVycy4gUHJvdmlkZSAnb3JpZ2luJyBhbmQgJ2Rlc3RpbmF0aW9uJyBhZGRyZXNzZXMuXCIsXG4gICAgfSk7XG4gIH1cblxuICBjb25zdCBvcmlnaW5BZGRyZXNzID0gcGFyYW1zLm9yaWdpbjtcbiAgY29uc3QgZGVzdGluYXRpb25BZGRyZXNzID0gcGFyYW1zLmRlc3RpbmF0aW9uO1xuICBjb25zdCBvcmlnaW5MYXQgPSBwYXJhbXMub3JpZ2luTGF0ID8gcGFyc2VGbG9hdChwYXJhbXMub3JpZ2luTGF0KSA6IHVuZGVmaW5lZDtcbiAgY29uc3Qgb3JpZ2luTG5nID0gcGFyYW1zLm9yaWdpbkxuZyA/IHBhcnNlRmxvYXQocGFyYW1zLm9yaWdpbkxuZykgOiB1bmRlZmluZWQ7XG4gIGNvbnN0IGRlc3RMYXQgPSBwYXJhbXMuZGVzdExhdCA/IHBhcnNlRmxvYXQocGFyYW1zLmRlc3RMYXQpIDogdW5kZWZpbmVkO1xuICBjb25zdCBkZXN0TG5nID0gcGFyYW1zLmRlc3RMbmcgPyBwYXJzZUZsb2F0KHBhcmFtcy5kZXN0TG5nKSA6IHVuZGVmaW5lZDtcblxuICAvLyBWYWxpZGF0ZSB0aGF0IGF0IGxlYXN0IGFkZHJlc3Mgb3IgY29vcmRpbmF0ZXMgYXJlIHByb3ZpZGVkIGZvciBib3RoIGVuZHBvaW50c1xuICBjb25zdCBoYXNPcmlnaW5Db29yZHMgPSBvcmlnaW5MYXQgIT09IHVuZGVmaW5lZCAmJiBvcmlnaW5MbmcgIT09IHVuZGVmaW5lZCAmJiAhaXNOYU4ob3JpZ2luTGF0KSAmJiAhaXNOYU4ob3JpZ2luTG5nKTtcbiAgY29uc3QgaGFzRGVzdENvb3JkcyA9IGRlc3RMYXQgIT09IHVuZGVmaW5lZCAmJiBkZXN0TG5nICE9PSB1bmRlZmluZWQgJiYgIWlzTmFOKGRlc3RMYXQpICYmICFpc05hTihkZXN0TG5nKTtcblxuICBpZiAoIW9yaWdpbkFkZHJlc3MgJiYgIWhhc09yaWdpbkNvb3Jkcykge1xuICAgIHJldHVybiByZXNwb25zZSg0MDAsIHtcbiAgICAgIHN0YXR1czogXCJlcnJvclwiLFxuICAgICAgbWVzc2FnZTogXCJPcmlnaW4gaXMgcmVxdWlyZWQuIFByb3ZpZGUgJ29yaWdpbicgYWRkcmVzcyBvciAnb3JpZ2luTGF0Jy8nb3JpZ2luTG5nJyBjb29yZGluYXRlcy5cIixcbiAgICAgIGZpZWxkOiBcIm9yaWdpblwiLFxuICAgIH0pO1xuICB9XG5cbiAgaWYgKCFkZXN0aW5hdGlvbkFkZHJlc3MgJiYgIWhhc0Rlc3RDb29yZHMpIHtcbiAgICByZXR1cm4gcmVzcG9uc2UoNDAwLCB7XG4gICAgICBzdGF0dXM6IFwiZXJyb3JcIixcbiAgICAgIG1lc3NhZ2U6IFwiRGVzdGluYXRpb24gaXMgcmVxdWlyZWQuIFByb3ZpZGUgJ2Rlc3RpbmF0aW9uJyBhZGRyZXNzIG9yICdkZXN0TGF0Jy8nZGVzdExuZycgY29vcmRpbmF0ZXMuXCIsXG4gICAgICBmaWVsZDogXCJkZXN0aW5hdGlvblwiLFxuICAgIH0pO1xuICB9XG5cbiAgLy8g4pSA4pSA4pSAIFN0ZXAgMTogUmVzb2x2ZSBvcmlnaW4g4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSA4pSAXG4gIGxldCByZXNvbHZlZE9yaWdpbjogR2VvY29kZWRMb2NhdGlvbiB8IG51bGwgPSBudWxsO1xuICBsZXQgb3JpZ2luTmVlZHNTZWxlY3Rpb24gPSBmYWxzZTtcbiAgbGV0IG9yaWdpbkxvY2F0aW9uczogR2VvY29kZWRMb2NhdGlvbltdIHwgdW5kZWZpbmVkO1xuICBsZXQgb3JpZ2luTWVzc2FnZTogc3RyaW5nIHwgdW5kZWZpbmVkO1xuXG4gIGlmIChoYXNPcmlnaW5Db29yZHMpIHtcbiAgICByZXNvbHZlZE9yaWdpbiA9IHtcbiAgICAgIGFkZHJlc3M6IG9yaWdpbkFkZHJlc3MgfHwgYCR7b3JpZ2luTGF0fSwke29yaWdpbkxuZ31gLFxuICAgICAgbGF0aXR1ZGU6IG9yaWdpbkxhdCEsXG4gICAgICBsb25naXR1ZGU6IG9yaWdpbkxuZyEsXG4gICAgICBwb3N0YWxDb2RlOiBcIlwiLFxuICAgICAgYnVpbGRpbmc6IFwiXCIsXG4gICAgfTtcbiAgfSBlbHNlIHtcbiAgICB0cnkge1xuICAgICAgY29uc3Qgb3JpZ2luUmVzdWx0ID0gYXdhaXQgcmVzb2x2ZUFkZHJlc3Mob3JpZ2luQWRkcmVzcyEpO1xuICAgICAgaWYgKG9yaWdpblJlc3VsdC5zdGF0dXMgPT09IFwibm9uZVwiKSB7XG4gICAgICAgIHJldHVybiByZXNwb25zZSg0MDAsIHtcbiAgICAgICAgICBzdGF0dXM6IFwiZXJyb3JcIixcbiAgICAgICAgICBtZXNzYWdlOiBvcmlnaW5SZXN1bHQubWVzc2FnZSB8fCBcIk9yaWdpbiBhZGRyZXNzIGNvdWxkIG5vdCBiZSBmb3VuZC4gUGxlYXNlIHJlZmluZSB5b3VyIGlucHV0LlwiLFxuICAgICAgICAgIGZpZWxkOiBcIm9yaWdpblwiLFxuICAgICAgICB9KTtcbiAgICAgIH0gZWxzZSBpZiAob3JpZ2luUmVzdWx0LnN0YXR1cyA9PT0gXCJtdWx0aXBsZVwiKSB7XG4gICAgICAgIG9yaWdpbk5lZWRzU2VsZWN0aW9uID0gdHJ1ZTtcbiAgICAgICAgb3JpZ2luTG9jYXRpb25zID0gb3JpZ2luUmVzdWx0LmxvY2F0aW9ucztcbiAgICAgICAgb3JpZ2luTWVzc2FnZSA9IG9yaWdpblJlc3VsdC5tZXNzYWdlO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgLy8gU2luZ2xlIHJlc3VsdCDigJQgdXNlIGl0IGRpcmVjdGx5XG4gICAgICAgIHJlc29sdmVkT3JpZ2luID0gb3JpZ2luUmVzdWx0LmxvY2F0aW9uc1swXTtcbiAgICAgIH1cbiAgICB9IGNhdGNoIChlcnIpIHtcbiAgICAgIGNvbnNvbGUuZXJyb3IoXCJHZW9jb2RpbmcgZXJyb3IgZm9yIG9yaWdpbjpcIiwgZXJyKTtcbiAgICAgIHJldHVybiByZXNwb25zZSg1MDIsIHtcbiAgICAgICAgc3RhdHVzOiBcImVycm9yXCIsXG4gICAgICAgIG1lc3NhZ2U6IFwiVW5hYmxlIHRvIGdlb2NvZGUgb3JpZ2luIGFkZHJlc3MuIFRoZSBnZW9jb2Rpbmcgc2VydmljZSBpcyB0ZW1wb3JhcmlseSB1bmF2YWlsYWJsZS5cIixcbiAgICAgICAgZmllbGQ6IFwib3JpZ2luXCIsXG4gICAgICB9KTtcbiAgICB9XG4gIH1cblxuICAvLyDilIDilIDilIAgU3RlcCAyOiBSZXNvbHZlIGRlc3RpbmF0aW9uIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxuICBsZXQgcmVzb2x2ZWREZXN0aW5hdGlvbjogR2VvY29kZWRMb2NhdGlvbiB8IG51bGwgPSBudWxsO1xuICBsZXQgZGVzdE5lZWRzU2VsZWN0aW9uID0gZmFsc2U7XG4gIGxldCBkZXN0TG9jYXRpb25zOiBHZW9jb2RlZExvY2F0aW9uW10gfCB1bmRlZmluZWQ7XG4gIGxldCBkZXN0TWVzc2FnZTogc3RyaW5nIHwgdW5kZWZpbmVkO1xuXG4gIGlmIChoYXNEZXN0Q29vcmRzKSB7XG4gICAgcmVzb2x2ZWREZXN0aW5hdGlvbiA9IHtcbiAgICAgIGFkZHJlc3M6IGRlc3RpbmF0aW9uQWRkcmVzcyB8fCBgJHtkZXN0TGF0fSwke2Rlc3RMbmd9YCxcbiAgICAgIGxhdGl0dWRlOiBkZXN0TGF0ISxcbiAgICAgIGxvbmdpdHVkZTogZGVzdExuZyEsXG4gICAgICBwb3N0YWxDb2RlOiBcIlwiLFxuICAgICAgYnVpbGRpbmc6IFwiXCIsXG4gICAgfTtcbiAgfSBlbHNlIHtcbiAgICB0cnkge1xuICAgICAgY29uc3QgZGVzdFJlc3VsdCA9IGF3YWl0IHJlc29sdmVBZGRyZXNzKGRlc3RpbmF0aW9uQWRkcmVzcyEpO1xuICAgICAgaWYgKGRlc3RSZXN1bHQuc3RhdHVzID09PSBcIm5vbmVcIikge1xuICAgICAgICByZXR1cm4gcmVzcG9uc2UoNDAwLCB7XG4gICAgICAgICAgc3RhdHVzOiBcImVycm9yXCIsXG4gICAgICAgICAgbWVzc2FnZTogZGVzdFJlc3VsdC5tZXNzYWdlIHx8IFwiRGVzdGluYXRpb24gYWRkcmVzcyBjb3VsZCBub3QgYmUgZm91bmQuIFBsZWFzZSByZWZpbmUgeW91ciBpbnB1dC5cIixcbiAgICAgICAgICBmaWVsZDogXCJkZXN0aW5hdGlvblwiLFxuICAgICAgICB9KTtcbiAgICAgIH0gZWxzZSBpZiAoZGVzdFJlc3VsdC5zdGF0dXMgPT09IFwibXVsdGlwbGVcIikge1xuICAgICAgICBkZXN0TmVlZHNTZWxlY3Rpb24gPSB0cnVlO1xuICAgICAgICBkZXN0TG9jYXRpb25zID0gZGVzdFJlc3VsdC5sb2NhdGlvbnM7XG4gICAgICAgIGRlc3RNZXNzYWdlID0gZGVzdFJlc3VsdC5tZXNzYWdlO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgcmVzb2x2ZWREZXN0aW5hdGlvbiA9IGRlc3RSZXN1bHQubG9jYXRpb25zWzBdO1xuICAgICAgfVxuICAgIH0gY2F0Y2ggKGVycikge1xuICAgICAgY29uc29sZS5lcnJvcihcIkdlb2NvZGluZyBlcnJvciBmb3IgZGVzdGluYXRpb246XCIsIGVycik7XG4gICAgICByZXR1cm4gcmVzcG9uc2UoNTAyLCB7XG4gICAgICAgIHN0YXR1czogXCJlcnJvclwiLFxuICAgICAgICBtZXNzYWdlOiBcIlVuYWJsZSB0byBnZW9jb2RlIGRlc3RpbmF0aW9uIGFkZHJlc3MuIFRoZSBnZW9jb2Rpbmcgc2VydmljZSBpcyB0ZW1wb3JhcmlseSB1bmF2YWlsYWJsZS5cIixcbiAgICAgICAgZmllbGQ6IFwiZGVzdGluYXRpb25cIixcbiAgICAgIH0pO1xuICAgIH1cbiAgfVxuXG4gIC8vIOKUgOKUgOKUgCBTdGVwIDM6IElmIGVpdGhlciBuZWVkcyBzZWxlY3Rpb24sIHJldHVybiBjaG9pY2VzIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxuICBpZiAob3JpZ2luTmVlZHNTZWxlY3Rpb24gfHwgZGVzdE5lZWRzU2VsZWN0aW9uKSB7XG4gICAgY29uc3Qgc2VsZWN0aW9uUmVzcG9uc2U6IFNlYXJjaFJvdXRlU2VsZWN0aW9uUmVzcG9uc2UgPSB7XG4gICAgICBzdGF0dXM6IFwic2VsZWN0aW9uX3JlcXVpcmVkXCIsXG4gICAgICBmaWVsZDogb3JpZ2luTmVlZHNTZWxlY3Rpb24gJiYgZGVzdE5lZWRzU2VsZWN0aW9uXG4gICAgICAgID8gXCJib3RoXCJcbiAgICAgICAgOiBvcmlnaW5OZWVkc1NlbGVjdGlvblxuICAgICAgICAgID8gXCJvcmlnaW5cIlxuICAgICAgICAgIDogXCJkZXN0aW5hdGlvblwiLFxuICAgIH07XG5cbiAgICBpZiAob3JpZ2luTmVlZHNTZWxlY3Rpb24pIHtcbiAgICAgIHNlbGVjdGlvblJlc3BvbnNlLm9yaWdpbiA9IHtcbiAgICAgICAgcmVzb2x2ZWQ6IGZhbHNlLFxuICAgICAgICBsb2NhdGlvbnM6IG9yaWdpbkxvY2F0aW9ucyxcbiAgICAgICAgbWVzc2FnZTogb3JpZ2luTWVzc2FnZSxcbiAgICAgIH07XG4gICAgfSBlbHNlIHtcbiAgICAgIHNlbGVjdGlvblJlc3BvbnNlLm9yaWdpbiA9IHsgcmVzb2x2ZWQ6IHRydWUgfTtcbiAgICB9XG5cbiAgICBpZiAoZGVzdE5lZWRzU2VsZWN0aW9uKSB7XG4gICAgICBzZWxlY3Rpb25SZXNwb25zZS5kZXN0aW5hdGlvbiA9IHtcbiAgICAgICAgcmVzb2x2ZWQ6IGZhbHNlLFxuICAgICAgICBsb2NhdGlvbnM6IGRlc3RMb2NhdGlvbnMsXG4gICAgICAgIG1lc3NhZ2U6IGRlc3RNZXNzYWdlLFxuICAgICAgfTtcbiAgICB9IGVsc2Uge1xuICAgICAgc2VsZWN0aW9uUmVzcG9uc2UuZGVzdGluYXRpb24gPSB7IHJlc29sdmVkOiB0cnVlIH07XG4gICAgfVxuXG4gICAgcmV0dXJuIHJlc3BvbnNlKDMwMCwgc2VsZWN0aW9uUmVzcG9uc2UpO1xuICB9XG5cbiAgLy8g4pSA4pSA4pSAIFN0ZXAgNDogQ2FsbCBCRkEgUm91dGluZyDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIDilIBcbiAgaWYgKCFyZXNvbHZlZE9yaWdpbiB8fCAhcmVzb2x2ZWREZXN0aW5hdGlvbikge1xuICAgIHJldHVybiByZXNwb25zZSg1MDAsIHtcbiAgICAgIHN0YXR1czogXCJlcnJvclwiLFxuICAgICAgbWVzc2FnZTogXCJJbnRlcm5hbCBlcnJvciByZXNvbHZpbmcgY29vcmRpbmF0ZXMuXCIsXG4gICAgfSk7XG4gIH1cblxuICBsZXQgcm91dGVSZXN1bHQ6IEJGQVJvdXRlUmVzdWx0O1xuICB0cnkge1xuICAgIHJvdXRlUmVzdWx0ID0gYXdhaXQgZ2V0QkZBUm91dGUoXG4gICAgICByZXNvbHZlZE9yaWdpbi5sYXRpdHVkZSxcbiAgICAgIHJlc29sdmVkT3JpZ2luLmxvbmdpdHVkZSxcbiAgICAgIHJlc29sdmVkRGVzdGluYXRpb24ubGF0aXR1ZGUsXG4gICAgICByZXNvbHZlZERlc3RpbmF0aW9uLmxvbmdpdHVkZVxuICAgICk7XG4gIH0gY2F0Y2ggKGVycikge1xuICAgIGNvbnNvbGUuZXJyb3IoXCJCRkEgcm91dGluZyBlcnJvcjpcIiwgZXJyKTtcbiAgICByZXR1cm4gcmVzcG9uc2UoNTAzLCB7XG4gICAgICBzdGF0dXM6IFwiZXJyb3JcIixcbiAgICAgIG1lc3NhZ2U6IFwiUm91dGluZyBpcyB0ZW1wb3JhcmlseSB1bmF2YWlsYWJsZS4gUGxlYXNlIHRyeSBhZ2FpbiBsYXRlci5cIixcbiAgICB9KTtcbiAgfVxuXG4gIC8vIOKUgOKUgOKUgCBTdGVwIDU6IFJldHVybiBzdWNjZXNzZnVsIHJvdXRlIOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgOKUgFxuICByZXR1cm4gcmVzcG9uc2UoMjAwLCB7XG4gICAgc3RhdHVzOiBcInJvdXRlX2ZvdW5kXCIsXG4gICAgcm91dGU6IHtcbiAgICAgIG9yaWdpbjogcmVzb2x2ZWRPcmlnaW4sXG4gICAgICBkZXN0aW5hdGlvbjogcmVzb2x2ZWREZXN0aW5hdGlvbixcbiAgICAgIHJvdXRlR2VvbWV0cnk6IHJvdXRlUmVzdWx0LnJvdXRlR2VvbWV0cnksXG4gICAgICByb3V0ZUluc3RydWN0aW9uczogcm91dGVSZXN1bHQucm91dGVJbnN0cnVjdGlvbnMsXG4gICAgICByb3V0ZU5hbWU6IHJvdXRlUmVzdWx0LnJvdXRlTmFtZSxcbiAgICAgIHRvdGFsVGltZTogcm91dGVSZXN1bHQudG90YWxUaW1lLFxuICAgICAgdG90YWxEaXN0YW5jZTogcm91dGVSZXN1bHQudG90YWxEaXN0YW5jZSxcbiAgICAgIGNvb3JkaW5hdGVzOiByb3V0ZVJlc3VsdC5jb29yZGluYXRlcyxcbiAgICB9LFxuICB9KTtcbn1cbiJdfQ==