import { ArrowRight, Bike, Map as MapIcon, Hammer, LayoutGrid, Laptop, PackagePlus, Search, Sofa, Sparkles, Sprout, Tent, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { get } from '../api/client';
import type { Category, ItemCard as Item } from '../api/types';
import { ItemCard } from '../components/ItemCard';
import { CardSkeletons, EmptyState, ErrorState } from '../components/States';
import { useAsync } from '../lib/useAsync';
import { HOW_STEPS } from '../lib/content';
import { track } from '../lib/track';
import { ItemsMap } from '../components/LazyMap';
import { LocationBar } from '../components/LocationBar';
import { locationQuery, useMyLocation } from '../lib/geo';

type ListRes = { items: Item[]; total: number };

/** One filter row – each chip maps to one or more item categories. */
const FILTERS: { label: string; categories: Category[]; icon: LucideIcon }[] = [
  { label: 'Všetko', categories: [], icon: LayoutGrid },
  { label: 'Dielňa', categories: ['WORKSHOP'], icon: Hammer },
  { label: 'Záhrada', categories: ['GARDEN'], icon: Sprout },
  { label: 'Šport', categories: ['SPORT'], icon: Bike },
  { label: 'Technika', categories: ['ELECTRONICS'], icon: Laptop },
  { label: 'Domácnosť', categories: ['HOUSEHOLD'], icon: Sofa },
  { label: 'Voľný čas', categories: ['LEISURE'], icon: Tent },
  { label: 'Ostatné', categories: ['OTHER'], icon: Sparkles },
];

/** Items in the main section: mobile 4 rows of 2, md 2 rows of 3, lg 2 rows of 4. */
const MAIN_LIMIT = 8;
const EMPTY_TEXT = 'Zatiaľ tu nie sú žiadne veci. Skús inú kategóriu alebo pridaj prvú vec.';

const sameSet = (a: Category[], b: Category[]) => a.length === b.length && a.every((c) => b.includes(c));

export function HomePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  // The selected categories live in the URL (?category=WORKSHOP,GARDEN), so "back" from a detail keeps the filter.
  const raw = params.get('category') ?? '';
  const selected = raw.split(',').filter(Boolean) as Category[];
  const categoryQuery = selected.length ? `&category=${selected.join(',')}` : '';

  const { location } = useMyLocation();
  const locQ = locationQuery(location);
  const main = useAsync(() => get<ListRes>(`/api/items?limit=${MAIN_LIMIT}${categoryQuery}${locQ}`), [raw, locQ]);
  const mapItems = useAsync(() => get<ListRes>(`/api/items?limit=200${locQ}`), [locQ]);

  const select = (categories: Category[]) =>
    setParams(categories.length ? { category: categories.join(',') } : {}, { replace: true, preventScrollReset: true });

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    const sp = new URLSearchParams();
    if (q.trim()) sp.set('q', q.trim());
    if (selected.length) sp.set('category', selected.join(','));
    const qs = sp.toString();
    navigate(`/search${qs ? `?${qs}` : ''}`);
  };

  const items = main.data?.items ?? [];
  useEffect(() => track('visit_home'), []);

  return (
    <div className="space-y-8 sm:space-y-10">
      <section className="relative overflow-hidden rounded-[28px] border border-line bg-night-2 px-5 py-6 sm:px-8 sm:py-9" aria-labelledby="hero-heading">
        <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-neon-purple/20 blur-3xl" />
        <img
          src="/brand/maskot.webp"
          alt=""
          aria-hidden
          width={520}
          height={410}
          className="pointer-events-none absolute right-3 top-2 w-28 select-none sm:right-5 sm:top-4 sm:w-44 lg:w-52"
        />
        <div className="relative space-y-4 sm:space-y-5">
          <h1 id="hero-heading" className="max-w-[15rem] text-[1.6rem] font-extrabold leading-[1.1] tracking-tight text-ink sm:max-w-xl sm:text-4xl">
            Nekupuj.{" "}<br /><span className="text-neon-blue">Požičaj si.</span>
          </h1>
          <p className="max-w-[13rem] text-sm text-ink-2 sm:max-w-md sm:text-lg">Bez kaucie, na hodiny aj dni.</p>
          <form onSubmit={onSearch} role="search" className="relative sm:max-w-xl">
            <label htmlFor="home-search" className="sr-only">Čo si chceš požičať?</label>
            <Search className="pointer-events-none absolute left-5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-3" aria-hidden />
            <input
              id="home-search"
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Čo si chceš požičať?"
              className="input h-14 rounded-full pr-28 text-base"
              style={{ paddingLeft: '3.25rem' }}
            />
            <button type="submit" className="btn btn-primary btn-sm absolute right-2 top-1/2 -translate-y-1/2">Hľadať</button>
          </form>
        </div>
      </section>

      <section className="space-y-3" aria-label="Mapa vecí">
        <LocationBar />
        <div className="relative">
          <ItemsMap items={mapItems.data?.items ?? []} me={location} interactive={false} className="h-40 sm:h-52" onOpen={() => navigate('/mapa')} />
          <span className="pointer-events-none absolute bottom-3 right-3 z-[600] inline-flex items-center gap-1.5 rounded-full bg-night/85 px-3 py-1.5 text-sm font-semibold backdrop-blur">
            <MapIcon className="h-4 w-4 text-neon-blue" aria-hidden />Otvoriť mapu
          </span>
        </div>
      </section>

      <section id="veci" className="scroll-mt-20 space-y-4" aria-labelledby="rent-heading">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="rent-heading" className="text-xl font-extrabold tracking-tight sm:text-2xl">{location ? 'Najbližšie k tebe' : 'Veci v okolí'}</h2>
          {items.length > 0 && (
            <Link to={`/search${selected.length ? `?category=${selected.join(',')}` : ''}`} className="shrink-0 text-sm font-semibold text-neon-blue hover:underline">
              Zobraziť všetko
            </Link>
          )}
        </div>
        <div className="h-scroll -mx-4 gap-2 px-4 md:mx-0 md:flex-wrap md:overflow-visible md:px-0" role="group" aria-label="Kategórie">
          {FILTERS.map(({ label, categories, icon: Icon }) => {
            const active = sameSet(categories, selected);
            return (
              <button key={label} type="button" className={`chip shrink-0 gap-1.5 ${active ? 'chip-active' : ''}`} aria-pressed={active} onClick={() => select(categories)}>
                <Icon className="h-4 w-4" aria-hidden />
                {label}
              </button>
            );
          })}
        </div>
        {main.loading ? (
          <CardSkeletons count={4} />
        ) : main.error ? (
          <ErrorState message={main.error.message} onRetry={main.reload} />
        ) : items.length ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4" data-testid="rent-grid">
            {items.map((item, idx) => (
              <ItemCard key={item.id} item={item} index={idx} className={idx >= 6 ? 'md:max-lg:hidden' : ''} />
            ))}
          </div>
        ) : (
          <EmptyState
            message={selected.length ? EMPTY_TEXT : 'Zatiaľ tu nie sú žiadne veci. Buď prvý, kto niečo pridá.'}
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {selected.length > 0 && <button type="button" className="btn btn-secondary btn-sm" onClick={() => select([])}>Zobraziť všetko</button>}
                <Link className="btn btn-primary btn-sm" to="/items/new">Pridať vec na prenájom</Link>
              </div>
            }
          />
        )}
      </section>

      <section aria-labelledby="how-heading" className="space-y-4">
        <h2 id="how-heading" className="text-xl font-extrabold tracking-tight sm:text-2xl">Ako to funguje</h2>
        <ol className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {HOW_STEPS.map(({ icon: Icon, title }, i) => (
            <li key={title} className="card flex items-center gap-3 p-3 sm:p-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-elevated text-neon-blue" aria-hidden>
                <Icon className="h-5 w-5" />
              </span>
              <span className="text-sm font-semibold sm:text-base"><span className="text-ink-3">{i + 1}.</span> {title}</span>
            </li>
          ))}
        </ol>
        <p className="text-sm text-ink-2">
          Bez kaucie – každý prenájom kryje Ochrana prenájmu.{' '}
          <Link to="/protection" className="inline-flex items-center gap-1 font-semibold text-neon-blue hover:underline">Viac<ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>
        </p>
      </section>

      <section className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-center gap-4">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-elevated text-neon-blue">
            <PackagePlus className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h2 className="text-lg font-extrabold">Máš niečo, čo nepoužívaš?</h2>
            <p className="text-sm text-ink-2">Požičaj to a zarob.</p>
          </div>
        </div>
        <Link to="/items/new" className="btn btn-primary shrink-0 self-start sm:self-auto">Pridať vec</Link>
      </section>
    </div>
  );
}
