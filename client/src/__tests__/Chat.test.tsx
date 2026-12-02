import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Chat } from '../components/Chat';
import { UiProvider } from '../context/UiContext';
import { get, post } from '../api/client';

vi.mock('../api/client', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api/client')>()), get: vi.fn(), post: vi.fn() }));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'renter' } }) }));
const mockGet = vi.mocked(get);
const mockPost = vi.mocked(post);

const chat = (status: 'PENDING' | 'ACCEPTED') => ({
  messages: [
    { id: 'm1', authorId: 'renter', body: 'Dám 18 €?', offerCents: 1800, offerStatus: 'WITHDRAWN', createdAt: '2026-12-01T10:00:00Z', readAt: null },
    { id: 'm2', authorId: 'owner', body: 'Za 21 € môžem.', offerCents: 2100, offerStatus: status, createdAt: '2026-12-01T10:05:00Z', readAt: null },
  ],
  offerBounds: { min: 720, max: 2400 },
  canOffer: status === 'PENDING',
  canWrite: true,
});

describe('Chat with price offers', () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockPost.mockReset();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('shows offers and lets the other party accept a pending offer', async () => {
    mockGet.mockResolvedValueOnce(chat('PENDING')).mockResolvedValue(chat('ACCEPTED'));
    mockPost.mockResolvedValue({});
    const onPriceChange = vi.fn();
    render(<MemoryRouter><UiProvider><Chat rentalId="r1" otherName="Jana" onPriceChange={onPriceChange} /></UiProvider></MemoryRouter>);

    expect(await screen.findByText('Za 21 € môžem.')).toBeInTheDocument();
    expect(screen.getByText('Neplatná')).toBeInTheDocument(); // first offer superseded
    fireEvent.click(screen.getByRole('button', { name: 'Prijať' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/api/rental-requests/r1/messages/m2/offer', { action: 'ACCEPT' }));
    expect(onPriceChange).toHaveBeenCalled();
    expect(await screen.findByText('Prijatá')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Navrhnúť inú cenu' })).not.toBeInTheDocument(); // no more offers
  });

  it('sends a counter-offer with a note', async () => {
    mockGet.mockResolvedValue(chat('PENDING'));
    mockPost.mockResolvedValue({});
    render(<MemoryRouter><UiProvider><Chat rentalId="r1" otherName="Jana" onPriceChange={vi.fn()} /></UiProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Navrhnúť inú cenu' }));
    fireEvent.change(screen.getByLabelText('Cena za celý prenájom'), { target: { value: '19,50' } });
    fireEvent.change(screen.getByLabelText('Správa'), { target: { value: 'Stretneme sa v strede?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Odoslať' }));
    await waitFor(() => expect(mockPost).toHaveBeenCalledWith('/api/rental-requests/r1/messages', { body: 'Stretneme sa v strede?', offerPrice: 19.5 }));
  });
});
