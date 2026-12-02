import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { get } from '../api/client';
import type { Category, ItemCard } from '../api/types';
import { CategoryChips } from '../components/CategoryChips';
import { ItemsMap } from '../components/LazyMap';
import { LocationBar } from '../components/LocationBar';
import { ErrorState } from '../components/States';
import { locationQuery, useMyLocation } from '../lib/geo';
import { useAsync } from '../lib/useAsync';

/** Full map of all items: photo + price pins, distance from the viewer. */
export function MapPage() {
  const { location } = useMyLocation();
  const [category, setCategory] = useState<Category | ''>('');
  const q = `${category ? `&category=${category}` : ''}${locationQuery(location)}`;
  const { data, error, reload } = useAsync(() => get<{ items: ItemCard[]; total: number }>(`/api/items?limit=200${q}`), [q]);
  const items = data?.items ?? [];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Link to="/" className="btn btn-ghost btn-sm !px-2" aria-label="Späť"><ArrowLeft className="h-5 w-5" aria-hidden /></Link>
        <h1 className="text-xl font-extrabold sm:text-2xl">Mapa vecí</h1>
        {data && <span className="text-sm text-ink-3">{items.filter((i) => i.location).length} na mape</span>}
      </div>
      <LocationBar />
      <CategoryChips value={category} onChange={(c) => setCategory(c as Category | '')} />
      {error ? <ErrorState message={error.message} onRetry={reload} /> : <ItemsMap items={items} me={location} className="h-[calc(100dvh-17rem)] min-h-[22rem]" />}
    </div>
  );
}
