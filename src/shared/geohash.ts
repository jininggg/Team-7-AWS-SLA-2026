/**
 * Minimal geohash encoding for DynamoDB storage.
 * Used to compute a geohash for disruption records (GSI key).
 * Precision 6 ≈ ~1.2km cell.
 */

const BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";

/**
 * Encode a latitude/longitude pair into a geohash string of the given precision.
 * Default precision is 6 (~1.2km cells), matching the design spec.
 */
export function encodeGeohash(lat: number, lng: number, precision = 6): string {
  let minLat = -90;
  let maxLat = 90;
  let minLng = -180;
  let maxLng = 180;

  let hash = "";
  let bit = 0;
  let ch = 0;
  let isLng = true;

  while (hash.length < precision) {
    if (isLng) {
      const mid = (minLng + maxLng) / 2;
      if (lng >= mid) {
        ch = ch | (1 << (4 - bit));
        minLng = mid;
      } else {
        maxLng = mid;
      }
    } else {
      const mid = (minLat + maxLat) / 2;
      if (lat >= mid) {
        ch = ch | (1 << (4 - bit));
        minLat = mid;
      } else {
        maxLat = mid;
      }
    }

    isLng = !isLng;
    bit++;

    if (bit === 5) {
      hash += BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }

  return hash;
}
