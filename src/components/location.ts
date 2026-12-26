import { CITIES, CITY_CENTRES, type City } from "@/server/domain";
import { distanceKm } from "@/server/geo";

export const MAX_DELIVERY_KM = 50;

export type NearestCityResult =
  | { ok: true; city: City; distanceKm: number }
  | { ok: false; nearest: City; distanceKm: number };

/** Picks the nearest served city within 50 km of the given coordinates. */
export function nearestCity(point: { lat: number; lng: number }): NearestCityResult {
  let nearest: City = CITIES[0]!;
  let minDistance = Infinity;
  for (const city of CITIES) {
    const km = distanceKm(CITY_CENTRES[city], point);
    if (km < minDistance) {
      minDistance = km;
      nearest = city;
    }
  }
  if (minDistance > MAX_DELIVERY_KM) {
    return { ok: false, nearest, distanceKm: minDistance };
  }
  return { ok: true, city: nearest, distanceKm: minDistance };
}
