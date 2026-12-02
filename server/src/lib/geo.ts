import { z } from 'zod';
import { KOSICE_DISTRICTS } from './districts.js';

export interface Point {
  lat: number;
  lng: number;
}

/** Coordinates inside Slovakia (with a small margin) – the service area. */
export const latitude = z.coerce.number().min(47.7, 'Poloha musí byť na Slovensku.').max(49.7, 'Poloha musí byť na Slovensku.');
export const longitude = z.coerce.number().min(16.8, 'Poloha musí byť na Slovensku.').max(22.6, 'Poloha musí byť na Slovensku.');

const rad = (d: number) => (d * Math.PI) / 180;

/** Straight-line distance in km. */
export const haversineKm = (a: Point, b: Point) => {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
};

/** Rough road distance (straight line × 1.3), 1 decimal. */
export const roadKm = (a: Point, b: Point) => Math.round(haversineKm(a, b) * 1.3 * 10) / 10;

/** Small deterministic hash → [0, 1). */
const hash01 = (s: string, salt: number) => {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
};

/**
 * Public point of an item: the exact pick-up point shifted by 80–250 m in a direction derived from the item id.
 * The exact address is shared only with the renter after the owner accepts the request.
 */
export const publicPoint = (id: string, p: Point): Point => {
  const meters = 80 + hash01(id, 1) * 170;
  const angle = hash01(id, 2) * 2 * Math.PI;
  const dLat = (meters * Math.cos(angle)) / 111_320;
  const dLng = (meters * Math.sin(angle)) / (111_320 * Math.cos(rad(p.lat)));
  return { lat: Math.round((p.lat + dLat) * 10000) / 10000, lng: Math.round((p.lng + dLng) * 10000) / 10000 };
};

/** Where an item is shown publicly: its shifted point, or the district centre when only a district is known. */
export const itemPublicPoint = (i: { id: string; latitude: number | null; longitude: number | null; district: string | null }): Point | null => {
  if (i.latitude != null && i.longitude != null) return publicPoint(i.id, { lat: i.latitude, lng: i.longitude });
  const d = i.district && (KOSICE_DISTRICTS as Record<string, readonly [number, number]>)[i.district];
  return d ? { lat: d[0], lng: d[1] } : null;
};

export const pointOf = (o: { latitude: number | null; longitude: number | null }): Point | null =>
  o.latitude != null && o.longitude != null ? { lat: o.latitude, lng: o.longitude } : null;

/** Delivery fee suggested by distance: per-km rate × road km, at least the minimum fee, rounded to 10 cents. */
export const deliveryFeeCents = (item: { deliveryFeePerKmCents: number; deliveryMinFeeCents: number }, km: number) =>
  Math.max(item.deliveryMinFeeCents, Math.round((item.deliveryFeePerKmCents * km) / 10) * 10);
