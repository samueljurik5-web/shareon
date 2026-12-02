import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Search } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ItemCard, LatLng } from '../api/types';
import { browserLocation, formatKmShort, geocode, KOSICE, reverseGeocode, type Place } from '../lib/geo';
import { formatEur, imageUrl } from '../lib/format';

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Creates a Leaflet map in a div; destroyed on unmount. */
function useLeaflet(ref: React.RefObject<HTMLDivElement | null>, opts: { center: LatLng; zoom: number; interactive?: boolean }) {
  const [map, setMap] = useState<L.Map | null>(null);
  useEffect(() => {
    if (!ref.current) return;
    const interactive = opts.interactive ?? true;
    const m = L.map(ref.current, {
      center: [opts.center.lat, opts.center.lng],
      zoom: opts.zoom,
      zoomControl: interactive,
      dragging: interactive,
      scrollWheelZoom: false,
      touchZoom: interactive,
      doubleClickZoom: interactive,
      boxZoom: false,
      keyboard: interactive,
      attributionControl: true,
    });
    m.attributionControl.setPrefix(false);
    L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION, referrerPolicy: 'strict-origin-when-cross-origin' }).addTo(m);
    setMap(m);
    return () => {
      m.remove();
      setMap(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return map;
}

const meIcon = () => L.divIcon({ className: 'map-me', html: '<span></span>', iconSize: [18, 18], iconAnchor: [9, 9] });

const priceText = (i: ItemCard) =>
  i.dailyPriceCents ? `${formatEur(i.dailyPriceCents)}/deň` : i.hourlyPriceCents ? `${formatEur(i.hourlyPriceCents)}/h` : '';

/** Photo + price pin; `compact` (small preview map) = photo dot only, so pins do not overlap. */
const itemIcon = (i: ItemCard, compact = false) =>
  L.divIcon({
    className: compact ? 'map-pin map-pin--dot' : 'map-pin',
    html: `<div class="map-pin__body"><img src="${esc(imageUrl(i.images[0]?.url))}" alt="">${compact ? '' : `<span>${esc(priceText(i))}</span>`}</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });

/** Map of items: photo + price pins, "you" dot, popup with title/distance and a link. */
export function ItemsMap({ items, me, className = 'h-80', interactive = true, onOpen }: {
  items: ItemCard[];
  me?: LatLng | null;
  className?: string;
  interactive?: boolean;
  /** non-interactive preview: whole map is a button */
  onOpen?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const map = useLeaflet(ref, { center: me ?? KOSICE, zoom: 13, interactive });

  useEffect(() => {
    if (!map) return;
    const layer = L.layerGroup().addTo(map);
    const pts: L.LatLngExpression[] = [];
    for (const i of items) {
      if (!i.location) continue;
      pts.push([i.location.lat, i.location.lng]);
      const marker = L.marker([i.location.lat, i.location.lng], { icon: itemIcon(i, !interactive), keyboard: interactive, title: i.title }).addTo(layer);
      if (interactive) {
        const dist = i.distanceKm != null ? `${formatKmShort(i.distanceKm)} ${i.distanceFrom === 'YOU' ? 'od teba' : 'od centra'}` : '';
        const el = document.createElement('div');
        el.className = 'map-popup';
        el.innerHTML = `<img src="${esc(imageUrl(i.images[0]?.url))}" alt=""><div><strong>${esc(i.title)}</strong><span class="map-popup__price">${esc(priceText(i))}</span><span class="map-popup__meta">${esc(dist)}</span><button type="button">Pozrieť</button></div>`;
        el.querySelector('button')!.addEventListener('click', () => navigate(`/items/${i.id}`));
        marker.bindPopup(el, { closeButton: false, offset: [0, -4], minWidth: 220 });
      }
    }
    if (me) {
      L.marker([me.lat, me.lng], { icon: meIcon(), interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(layer);
      pts.push([me.lat, me.lng]);
    }
    if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 15 });
    else if (pts.length === 1) map.setView(pts[0], 14);
    return () => {
      layer.remove();
    };
  }, [map, items, me, interactive, navigate]);

  return (
    <div className={`map-shell relative overflow-hidden rounded-2xl border border-line ${className}`}>
      <div ref={ref} className="h-full w-full" />
      {onOpen && <button type="button" onClick={onOpen} className="absolute inset-0 z-[500]" aria-label="Otvoriť mapu" />}
    </div>
  );
}

/** Small map with the approximate area of an item (circle, no exact point). */
export function AreaMap({ point, className = 'h-44' }: { point: LatLng; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const map = useLeaflet(ref, { center: point, zoom: 15 });
  useEffect(() => {
    if (!map) return;
    const c = L.circle([point.lat, point.lng], { radius: 300, color: '#00c2ff', weight: 2, fillColor: '#00c2ff', fillOpacity: 0.15 }).addTo(map);
    map.setView([point.lat, point.lng], 15);
    return () => {
      c.remove();
    };
  }, [map, point]);
  return (
    <div className={`map-shell overflow-hidden rounded-2xl border border-line ${className}`}>
      <div ref={ref} className="h-full w-full" />
    </div>
  );
}

/** Exact point (shown to the renter after acceptance). */
export function PointMap({ point, className = 'h-44' }: { point: LatLng; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const map = useLeaflet(ref, { center: point, zoom: 16 });
  useEffect(() => {
    if (!map) return;
    const m = L.marker([point.lat, point.lng], { icon: meIcon() }).addTo(map);
    map.setView([point.lat, point.lng], 16);
    return () => {
      m.remove();
    };
  }, [map, point]);
  return (
    <div className={`map-shell overflow-hidden rounded-2xl border border-line ${className}`}>
      <div ref={ref} className="h-full w-full" />
    </div>
  );
}

/** Address search + "my location" – used by the location bar, delivery address and the item form. */
export function PlaceSearch({ onPick, placeholder = 'Ulica a číslo, Košice', autoFocus = false }: {
  onPick: (p: Place) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Place[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const search = async (e?: FormEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    if (q.trim().length < 3) return;
    setBusy(true);
    setError(null);
    try {
      const r = await geocode(q.trim());
      setHits(r);
      if (!r.length) setError('Adresu sa nepodarilo nájsť. Skús ju napísať inak.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chyba');
    } finally {
      setBusy(false);
    }
  };

  const mine = async () => {
    setBusy(true);
    setError(null);
    try {
      const p = await browserLocation();
      onPick({ ...p, label: (await reverseGeocode(p)) ?? 'Moja poloha' });
      setHits(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chyba');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <input
            className="input pl-10"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void search();
              }
            }}
            placeholder={placeholder}
            aria-label="Adresa"
            autoFocus={autoFocus}
          />
        </div>
        <button type="button" className="btn btn-secondary shrink-0" onClick={() => void search()} disabled={busy}>Hľadať</button>
      </div>
      <button type="button" className="inline-flex items-center gap-1.5 text-sm font-semibold text-neon-blue hover:underline" onClick={() => void mine()} disabled={busy}>
        <Crosshair className="h-4 w-4" aria-hidden />Použiť moju polohu
      </button>
      {busy && <p className="text-xs text-ink-3">Hľadám…</p>}
      {error && <p className="field-error">{error}</p>}
      {hits && hits.length > 0 && (
        <ul className="overflow-hidden rounded-2xl border border-line bg-night-2">
          {hits.map((h) => (
            <li key={`${h.lat},${h.lng}`}>
              <button type="button" className="w-full px-4 py-2.5 text-left text-sm hover:bg-elevated" onClick={() => { onPick(h); setHits(null); setQ(''); }}>
                {h.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Item form: find the address or tap the map; the pin can be dragged. */
export function LocationPicker({ value, onChange }: { value: Place | null; onChange: (p: Place) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const map = useLeaflet(ref, { center: value ?? KOSICE, zoom: value ? 16 : 13 });
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!map) return;
    const place = async (p: LatLng) => onChangeRef.current({ ...p, label: (await reverseGeocode(p)) ?? 'Označené miesto' });
    const click = (e: L.LeafletMouseEvent) => void place({ lat: Math.round(e.latlng.lat * 1e5) / 1e5, lng: Math.round(e.latlng.lng * 1e5) / 1e5 });
    map.on('click', click);
    return () => {
      map.off('click', click);
    };
  }, [map]);

  useEffect(() => {
    if (!map) return;
    if (!value) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (!markerRef.current) {
      const m = L.marker([value.lat, value.lng], { icon: meIcon(), draggable: true }).addTo(map);
      m.on('dragend', async () => {
        const ll = m.getLatLng();
        const p = { lat: Math.round(ll.lat * 1e5) / 1e5, lng: Math.round(ll.lng * 1e5) / 1e5 };
        onChangeRef.current({ ...p, label: (await reverseGeocode(p)) ?? 'Označené miesto' });
      });
      markerRef.current = m;
    } else markerRef.current.setLatLng([value.lat, value.lng]);
    map.setView([value.lat, value.lng], Math.max(map.getZoom(), 16));
  }, [map, value]);

  return (
    <div className="space-y-3">
      <PlaceSearch onPick={onChange} />
      <div className="map-shell h-56 overflow-hidden rounded-2xl border border-line">
        <div ref={ref} className="h-full w-full" />
      </div>
      <p className="text-xs text-ink-3">
        {value ? <>📍 {value.label}. </> : 'Ťukni na mapu, kde si vec dá vyzdvihnúť. '}
        Ostatní uvidia len približné miesto (okruh ~300 m), presnú adresu až po prijatí žiadosti.
      </p>
    </div>
  );
}
