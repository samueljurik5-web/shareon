import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItemCard } from '../api/types';
import { HomePage } from '../pages/HomePage';
import { AuthProvider } from '../context/AuthContext';
import { UiProvider } from '../context/UiContext';
import { get } from '../api/client';

vi.mock('../api/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/client')>()), get: vi.fn() }));
vi.mock('../components/LazyMap', () => ({ ItemsMap: () => <div data-testid="map" />, PlaceSearch: () => null }));
const mockGet = vi.mocked(get);

const item = (n: number, extra: Partial<ItemCard> = {}): ItemCard => ({
  id: `i${n}`, title: `Vec ${n}`, category: 'WORKSHOP', description: 'Popis', city: 'Košice',
  district: 'Sever', distanceKm: 2.1, availableToday: n === 1, isDemo: false,
  dailyPriceCents: 500, hourlyPriceCents: null, dailyRentalEnabled: true, hourlyRentalEnabled: false,
  condition: 'GOOD', isActive: true, deactivatedByAdmin: false, createdAt: '2026-10-01T00:00:00Z',
  images: [], owner: { id: 'o', name: 'Jana K', city: 'Košice', avatarUrl: null, rating: { average: 4.8, count: 3 } },
  rating: { average: null, count: 0 }, isFavorite: false,
  ...extra,
});

const renderHome = () =>
  render(
    <MemoryRouter>
      <UiProvider>
        <AuthProvider>
          <HomePage />
        </AuthProvider>
      </UiProvider>
    </MemoryRouter>,
  );

describe('HomePage', () => {
  beforeEach(() => {
    mockGet.mockReset();
  });

  it('shows a simple hero, the items (white title, price, distance, rating) and how it works', async () => {
    mockGet.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/items?limit=200')) return { items: [], total: 0 };
      if (url.startsWith('/api/items?limit=8')) {
        return { items: [item(1), item(2, { dailyPriceCents: null, hourlyPriceCents: 200, hourlyRentalEnabled: true, dailyRentalEnabled: false }), item(3, { isDemo: true })], total: 3 };
      }
      throw new Error(`unexpected ${url}`);
    });
    renderHome();

    expect(screen.getByRole('heading', { level: 1, name: 'Nekupuj. Požičaj si.' })).toBeInTheDocument();
    expect(screen.getByText('Náradie, šport a kemping od ľudí v okolí. Bez kaucie, na hodiny aj dni.')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Vŕtačka, bicykel, stan…')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Veci v okolí' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ako to funguje' })).toBeInTheDocument();
    expect(screen.getByTestId('map')).toBeInTheDocument();
    expect(screen.getByText('Zadaj svoju adresu a uvidíš veci najbližšie k tebe.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Prečo ShareOn' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Správa/ })).not.toBeInTheDocument(); // no forms

    const grid = await screen.findByTestId('rent-grid');
    const cards = within(grid).getAllByRole('article');
    expect(cards).toHaveLength(3);
    expect(within(cards[0]).getByText('od 5,00 € / deň')).toBeInTheDocument();
    expect(within(cards[0]).getByText('Dostupné dnes')).toBeInTheDocument();
    expect(within(cards[0]).getByText(/2,1 km/)).toBeInTheDocument();
    expect(within(cards[0]).getByText('4,8')).toBeInTheDocument();
    expect(within(cards[0]).getByRole('link', { name: 'Vec 1' })).toHaveAttribute('href', '/items/i1');
    expect(within(cards[1]).getByText('od 2,00 € / hodinu')).toBeInTheDocument();
    expect(within(cards[2]).getByText('Ukážka')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pridať vec' })).toHaveAttribute('href', '/items/new');
    expect(document.body.textContent).not.toMatch(/poist|insur|vratná kaucia/i);
  });

  it('category chips filter the items; no items → empty state', async () => {
    mockGet.mockImplementation(async (url: string) => {
      if (url.includes('category=')) return { items: [], total: 0 };
      return { items: [item(1)], total: 1 };
    });
    renderHome();
    await screen.findByTestId('rent-grid');

    fireEvent.click(screen.getByRole('button', { name: 'Náradie' }));
    await waitFor(() => expect(mockGet).toHaveBeenCalledWith('/api/items?limit=8&category=WORKSHOP'));
    expect(await screen.findByText('Zatiaľ tu nie sú žiadne veci. Skús inú kategóriu alebo pridaj prvú vec.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Náradie' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Šport a kemping' }));
    await waitFor(() => expect(mockGet).toHaveBeenCalledWith('/api/items?limit=8&category=SPORT'));
    expect(screen.getByRole('button', { name: 'Náradie' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Všetko' }));
    expect(await screen.findByTestId('rent-grid')).toBeInTheDocument();
  });
});
