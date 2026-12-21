import placesJson from "@/content/guidebook/places.json";
import basicsJson from "@/content/guidebook/basics.json";
import snapshot from "@/lib/transit/schedule-snapshot.json";
import type {
  GuideBasicsArticle,
  GuideLang,
  GuideNearestTransit,
  GuidePlace,
} from "@/types/guidebook";
import { filterGuidePlaces } from "./filter";

const PLACES = placesJson as unknown as GuidePlace[];
const BASICS = basicsJson as unknown as GuideBasicsArticle[];

export { filterGuidePlaces } from "./filter";

export function getAllPlaces(): GuidePlace[] {
  return PLACES;
}

export function getAllBasics(): GuideBasicsArticle[] {
  return BASICS;
}

export function getPlaceBySlug(slug: string): GuidePlace | undefined {
  return PLACES.find((place) => place.slug === slug);
}

export function getBasicsBySlug(slug: string): GuideBasicsArticle | undefined {
  return BASICS.find((article) => article.slug === slug);
}

export function localized<T>(value: { id: T; en: T }, lang: GuideLang): T {
  return value[lang];
}

export function nearestTransit(
  lat: number,
  lng: number,
  limit = 5,
  maxKm = 4,
): GuideNearestTransit[] {
  const candidates: GuideNearestTransit[] = [];
  for (const line of snapshot.lines) {
    const stations = Array.isArray(line.stations) ? line.stations : [];
    const seen = new Set<string>();
    for (const station of stations) {
      const [name, stationLat, stationLng] = station as [string, number, number];
      if (typeof stationLat !== "number" || typeof stationLng !== "number") continue;
      const key = `${line.id}:${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const distanceKm = haversineKm(lat, lng, stationLat, stationLng) * 1.35;
      if (distanceKm > maxKm) continue;
      candidates.push({
        name,
        lineName: line.shortName || line.name,
        network: line.network,
        mode: line.mode as GuideNearestTransit["mode"],
        color: line.color,
        distanceKm: Math.round(distanceKm * 10) / 10,
        walkMinutes: Math.max(1, Math.round((distanceKm / 4.5) * 60)),
      });
    }
  }
  candidates.sort((a, b) => a.distanceKm - b.distanceKm);

  const unique: GuideNearestTransit[] = [];
  const seenNames = new Set<string>();
  for (const item of candidates) {
    if (seenNames.has(item.name)) continue;
    seenNames.add(item.name);
    unique.push(item);
    if (unique.length >= limit) break;
  }
  return unique;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthKm * Math.asin(Math.sqrt(a));
}

export function nearbyPlaces(place: GuidePlace, limit = 4): GuidePlace[] {
  return PLACES.filter((candidate) => candidate.slug !== place.slug)
    .map((candidate) => ({
      place: candidate,
      score:
        haversineKm(place.lat, place.lng, candidate.lat, candidate.lng) -
        (candidate.category === place.category ? 1.5 : 0) -
        (candidate.region === place.region ? 4 : 0),
    }))
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((entry) => entry.place);
}

export function guidePlaceToPlaceInput(place: GuidePlace) {
  return {
    id: `geo:guide:${place.slug}`,
    name: place.name.en,
    area: place.area.en,
    region: place.region,
    category: "landmark" as const,
    lat: place.lat,
    lng: place.lng,
    description: place.summary.en,
  };
}
