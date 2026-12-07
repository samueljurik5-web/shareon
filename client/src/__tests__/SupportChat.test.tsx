import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SupportChat } from '../components/SupportChat';

const mockPost = vi.fn();
vi.mock('../api/client', async (orig) => ({ ...(await orig<typeof import('../api/client')>()), post: (...a: unknown[]) => mockPost(...a) }));

describe('SupportChat', () => {
  it('opens, sends the question without the greeting and shows the reply', async () => {
    mockPost.mockResolvedValue({ reply: 'Klikni na Pridať.' });
    render(<SupportChat />);
    fireEvent.click(screen.getByRole('button', { name: 'Otvoriť pomocníka' }));
    fireEvent.change(screen.getByLabelText('Tvoja otázka'), { target: { value: 'Ako pridám vec?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Odoslať' }));
    expect(await screen.findByText('Klikni na Pridať.')).toBeInTheDocument();
    expect(mockPost).toHaveBeenCalledWith('/api/support/chat', { messages: [{ role: 'user', text: 'Ako pridám vec?' }] });
  });

  it('shows the server message when the assistant is unavailable', async () => {
    const { ApiError } = await import('../api/client');
    mockPost.mockRejectedValue(new ApiError(503, 'Pomocník je teraz nedostupný.'));
    render(<SupportChat />);
    fireEvent.click(screen.getByRole('button', { name: 'Otvoriť pomocníka' }));
    fireEvent.click(screen.getByRole('button', { name: 'Čo je Ochrana prenájmu?' }));
    await waitFor(() => expect(screen.getByText('Pomocník je teraz nedostupný.')).toBeInTheDocument());
  });
});
