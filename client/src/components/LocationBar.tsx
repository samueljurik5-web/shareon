import { MapPin, X } from 'lucide-react';
import { useState } from 'react';
import { useMyLocation } from '../lib/geo';
import { PlaceSearch } from './LazyMap';

/** "Distances from: <address> · Zmeniť" – sets the viewer location used for nearest-first lists. */
export function LocationBar() {
  const { location, setLocation } = useMyLocation();
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm">
        <MapPin className="h-4 w-4 shrink-0 text-neon-blue" aria-hidden />
        {location ? (
          <span className="min-w-0 truncate text-ink-2">
            Najbližšie k: <span className="font-semibold text-ink">{location.label}</span>
          </span>
        ) : (
          <span className="text-ink-2">Zadaj svoju adresu a uvidíš veci najbližšie k tebe.</span>
        )}
        <button type="button" className="shrink-0 font-semibold text-neon-blue hover:underline" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Zavrieť' : location ? 'Zmeniť' : 'Zadať'}
        </button>
        {location && !open && (
          <button type="button" className="shrink-0 text-ink-3 hover:text-ink" onClick={() => void setLocation(null)} aria-label="Zrušiť polohu">
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      {open && (
        <div className="card p-3">
          <PlaceSearch autoFocus onPick={(p) => { void setLocation(p); setOpen(false); }} placeholder="Tvoja adresa, napr. Hlavná 1, Košice" />
        </div>
      )}
    </div>
  );
}
