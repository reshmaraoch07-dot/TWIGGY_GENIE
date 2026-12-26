import { CITY_CENTRES, type City } from "@/server/domain";

export type Weather = { temperature: number; weatherCode: number };

const CACHE_TTL_MS = 30 * 60_000;
const TIMEOUT_MS = 1500;
const cache = new Map<City, { weather: Weather; expiresAt: number }>();

export function clearWeatherCache() {
  cache.clear();
}

/** Fetches current temperature and weather code for a city's centre from Open-Meteo, cached for 30 minutes. */
export async function weatherForCity(
  city: City,
  options: { fetch?: typeof fetch; now?: number } = {},
): Promise<Weather | null> {
  const now = options.now ?? Date.now();
  const cached = cache.get(city);
  if (cached && cached.expiresAt > now) {
    return cached.weather;
  }

  const { lat, lng } = CITY_CENTRES[city];
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,weather_code`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const fetchImpl = options.fetch ?? fetch;

  try {
    const response = await fetchImpl(url, { signal: controller.signal, next: { revalidate: 1800 } });
    if (!response.ok) return null;
    const data = (await response.json()) as { current?: { temperature_2m?: unknown; weather_code?: unknown } };
    const temperature = data?.current?.temperature_2m;
    const weatherCode = data?.current?.weather_code;
    if (typeof temperature !== "number" || !Number.isFinite(temperature) || typeof weatherCode !== "number" || !Number.isFinite(weatherCode)) {
      return null;
    }
    const weather: Weather = { temperature, weatherCode };
    cache.set(city, { weather, expiresAt: now + CACHE_TTL_MS });
    return weather;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
