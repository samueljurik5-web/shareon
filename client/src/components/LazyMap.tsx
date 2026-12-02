import { lazy, Suspense, type ComponentProps } from 'react';

/** Leaflet is loaded only when a map is actually shown (keeps the first page load small). */
const load = () => import('./MapView');
const ItemsMapL = lazy(() => load().then((m) => ({ default: m.ItemsMap })));
const AreaMapL = lazy(() => load().then((m) => ({ default: m.AreaMap })));
const PointMapL = lazy(() => load().then((m) => ({ default: m.PointMap })));
const LocationPickerL = lazy(() => load().then((m) => ({ default: m.LocationPicker })));
const PlaceSearchL = lazy(() => load().then((m) => ({ default: m.PlaceSearch })));

type P<T extends keyof typeof import('./MapView')> = ComponentProps<(typeof import('./MapView'))[T]>;

const Placeholder = ({ className = 'h-44' }: { className?: string }) => (
  <div className={`animate-pulse rounded-2xl border border-line bg-night-2 ${className}`} aria-hidden />
);

export const ItemsMap = (p: P<'ItemsMap'>) => <Suspense fallback={<Placeholder className={p.className ?? 'h-80'} />}><ItemsMapL {...p} /></Suspense>;
export const AreaMap = (p: P<'AreaMap'>) => <Suspense fallback={<Placeholder className={p.className} />}><AreaMapL {...p} /></Suspense>;
export const PointMap = (p: P<'PointMap'>) => <Suspense fallback={<Placeholder className={p.className} />}><PointMapL {...p} /></Suspense>;
export const LocationPicker = (p: P<'LocationPicker'>) => <Suspense fallback={<Placeholder className="h-72" />}><LocationPickerL {...p} /></Suspense>;
export const PlaceSearch = (p: P<'PlaceSearch'>) => <Suspense fallback={<Placeholder className="h-12" />}><PlaceSearchL {...p} /></Suspense>;
