// Location matching for the workday (simulated in the demo).
//
// While someone is clocked in, a location fix near exactly one of today's job addresses links
// their time to that job automatically. Imprecise fixes, fixes near several jobs, or no fix at all
// ask the person to pick the job instead. Stale locations are never presented as live.

import type { GeoPoint, ID, Instant, LocationFix } from "./types";

export const ARRIVAL_RADIUS_M = 150;
export const MAX_USABLE_ACCURACY_M = 100;
export const LIVE_MAX_AGE_MS = 5 * 60_000;

export function distanceM(a: GeoPoint, b: GeoPoint): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface JobPlace {
  jobId: ID;
  geo: GeoPoint;
}

export type MatchResult =
  | { kind: "match"; jobId: ID; distanceM: number }
  | { kind: "ambiguous"; jobIds: ID[]; reason: string }
  | { kind: "none" };

export function matchJob(fix: LocationFix, places: JobPlace[]): MatchResult {
  const near = places
    .map((p) => ({ ...p, d: distanceM(fix, p.geo) }))
    .filter((p) => p.d <= ARRIVAL_RADIUS_M + fix.accuracyM)
    .sort((a, b) => a.d - b.d);
  if (near.length === 0) return { kind: "none" };
  if (fix.accuracyM > MAX_USABLE_ACCURACY_M) {
    return { kind: "ambiguous", jobIds: near.map((n) => n.jobId), reason: `Location is imprecise (±${Math.round(fix.accuracyM)} m).` };
  }
  // Two different jobs at (nearly) the same spot: don't guess.
  const sameSpot = near.filter((n) => n.d <= ARRIVAL_RADIUS_M);
  const distinctJobs = [...new Set(sameSpot.map((n) => n.jobId))];
  if (distinctJobs.length > 1) return { kind: "ambiguous", jobIds: distinctJobs, reason: "More than one of today's jobs is at this location." };
  if (sameSpot.length === 1) return { kind: "match", jobId: sameSpot[0].jobId, distanceM: sameSpot[0].d };
  return { kind: "none" };
}

export type Freshness = { state: "live"; ageMs: number } | { state: "stale"; ageMs: number } | { state: "none" };

export function freshness(fix: LocationFix | undefined, now: Instant): Freshness {
  if (!fix) return { state: "none" };
  const ageMs = Math.max(0, Date.parse(now) - Date.parse(fix.at));
  return ageMs <= LIVE_MAX_AGE_MS ? { state: "live", ageMs } : { state: "stale", ageMs };
}
