import { useCallback, useEffect, useState } from 'react';
import type { LatLng } from '../api/types';
import { patch } from '../api/client';
import { useAuth } from '../context/AuthContext';

export const KOSICE: LatLng = { lat: 48.7206, lng: 21.2581 };

export interface Place extends LatLng {
  label: string;
}

const NOMINATIM = 'https://nominatim.openstreetmap.org';

interface NominatimHit {
  lat: string;
  lon: string;
  display_name: string;
  address?: Record<string, string>;
}

/** "Hlavná 12, Košice" from a Nominatim address. */
const shortLabel = (h: NominatimHit) => {
  const a = h.address ?? {};
  const street = [a.road ?? a.pedestrian ?? a.footway ?? a.square, a.house_number].filter(Boolean).join(' ');
  const town = a.city ?? a.town ?? a.village ?? a.municipality;
  const part = a.suburb ?? a.city_district ?? a.quarter;
  const out = [street || part, town].filter(Boolean).join(', ');
  return out || h.display_name.split(',').slice(0, 2).join(',');
};

/** Address search (OpenStreetMap Nominatim) – Slovakia, Košice first. Called on submit only (fair use: max 1 req/s). */
export const geocode = async (query: string): Promise<Place[]> => {
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    addressdetails: '1',
    limit: '5',
    countrycodes: 'sk',
    'accept-language': 'sk',
    viewbox: '21.10,48.80,21.40,48.62', // Košice area preferred, not exclusive
  });
  const res = await fetch(`${NOMINATIM}/search?${params}`);
  if (!res.ok) throw new Error('Vyhľadávanie adresy teraz nefunguje. Skús to o chvíľu alebo označ miesto na mape.');
  const hits = (await res.json()) as NominatimHit[];
  return hits.map((h) => ({ lat: Number(h.lat), lng: Number(h.lon), label: shortLabel(h) }));
};

/** Point → short address, or null when it cannot be resolved. */
export const reverseGeocode = async (p: LatLng): Promise<string | null> => {
  try {
    const params = new URLSearchParams({ lat: String(p.lat), lon: String(p.lng), format: 'jsonv2', addressdetails: '1', zoom: '18', 'accept-language': 'sk' });
    const res = await fetch(`${NOMINATIM}/reverse?${params}`);
    if (!res.ok) return null;
    return shortLabel((await res.json()) as NominatimHit);
  } catch {
    return null;
  }
};

/** Browser location (asks the user for permission). */
export const browserLocation = () =>
  new Promise<LatLng>((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Tvoj prehliadač nevie zistiť polohu. Zadaj adresu.'));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: Math.round(pos.coords.latitude * 1e5) / 1e5, lng: Math.round(pos.coords.longitude * 1e5) / 1e5 }),
      () => reject(new Error('Polohu sa nepodarilo zistiť. Povoľ ju v prehliadači alebo zadaj adresu.')),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  });

export const formatKmShort = (km: number) => `${km.toLocaleString('sk-SK', { maximumFractionDigits: km < 10 ? 1 : 0 })} km`;

const KEY = 'shareon.myLocation.v1';
const EVENT = 'shareon:location';

const readStored = (): Place | null => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && typeof v.lat === 'number' && typeof v.lng === 'number' ? v : null;
  } catch {
    return null;
  }
};

/**
 * "My location" for distances and nearest-first lists: the saved home address of a logged-in user,
 * otherwise the place chosen on this device. Setting it also saves it to the profile when logged in.
 */
export function useMyLocation() {
  const { user, refresh } = useAuth();
  const [stored, setStored] = useState<Place | null>(readStored);

  useEffect(() => {
    const on = () => setStored(readStored());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);

  const fromProfile: Place | null =
    user?.latitude != null && user.longitude != null ? { lat: user.latitude, lng: user.longitude, label: user.address ?? 'Moja adresa' } : null;
  const location = fromProfile ?? stored;

  const setLocation = useCallback(
    async (p: Place | null) => {
      try {
        if (p) localStorage.setItem(KEY, JSON.stringify(p));
        else localStorage.removeItem(KEY);
      } catch {
        /* storage unavailable – keep in memory */
      }
      setStored(p);
      window.dispatchEvent(new Event(EVENT));
      if (user) {
        try {
          await patch('/api/users/me', p ? { address: p.label, latitude: p.lat, longitude: p.lng } : { address: null, latitude: null, longitude: null });
          await refresh();
        } catch {
          /* profile save is a convenience */
        }
      }
    },
    [user, refresh],
  );

  return { location, setLocation };
}

/** Query string part with the viewer location. */
export const locationQuery = (l: LatLng | null) => (l ? `&lat=${l.lat}&lng=${l.lng}` : '');
