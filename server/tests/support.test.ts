import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './helpers.js';
import { env } from '../src/config/env.js';

const mutableEnv = env as { GEMINI_API_KEY?: string };

describe('AI help chat', () => {
  afterEach(() => {
    mutableEnv.GEMINI_API_KEY = undefined;
    vi.restoreAllMocks();
  });

  it('without an API key it reports unavailable and points to e-mail', async () => {
    expect((await api().get('/api/support/status').expect(200)).body).toEqual({ available: false });
    const res = await api().post('/api/support/chat').send({ messages: [{ role: 'user', text: 'Ako pridám vec?' }] }).expect(503);
    expect(res.body.error.message).toContain('shareon.samo@gmail.com');
  });

  it('sends the conversation with ShareOn rules to Gemini and returns the reply', async () => {
    mutableEnv.GEMINI_API_KEY = 'test-key';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Klikni na Pridať vec.' }] } }] }), { status: 200 }),
    );
    const res = await api()
      .post('/api/support/chat')
      .send({ messages: [{ role: 'user', text: 'Ahoj' }, { role: 'assistant', text: 'Ahoj, ako pomôžem?' }, { role: 'user', text: 'Ako pridám vec?' }] })
      .expect(200);
    expect(res.body.reply).toBe('Klikni na Pridať vec.');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('generativelanguage.googleapis.com');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');
    const body = JSON.parse(String(init.body));
    expect(body.systemInstruction.parts[0].text).toContain('Ochrana prenájmu');
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(['user', 'model', 'user']);
  });

  it('validates input and maps provider errors to a friendly message', async () => {
    mutableEnv.GEMINI_API_KEY = 'test-key';
    await api().post('/api/support/chat').send({ messages: [] }).expect(400);
    await api().post('/api/support/chat').send({ messages: [{ role: 'user', text: 'x'.repeat(1001) }] }).expect(400);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('quota', { status: 429 }));
    const res = await api().post('/api/support/chat').send({ messages: [{ role: 'user', text: 'Ahoj' }] }).expect(503);
    expect(res.body.error.message).toContain('veľa otázok');
  });

  it('trims the key, falls back to another model on 404 and shows the error code otherwise', async () => {
    mutableEnv.GEMINI_API_KEY = ' test-key\n';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('no model', { status: 404 }))
      .mockResolvedValueOnce(new Response('overloaded', { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), { status: 200 }));
    const ok = await api().post('/api/support/chat').send({ messages: [{ role: 'user', text: 'Ahoj' }] }).expect(200);
    expect(ok.body.reply).toBe('OK');
    expect(fetchMock.mock.calls[1][0]).toContain('gemini-2.5-flash:');
    expect(fetchMock.mock.calls[2][0]).toContain('gemini-2.5-flash-lite');
    expect(((fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');

    fetchMock.mockReset().mockResolvedValue(new Response('denied', { status: 403 }));
    const bad = await api().post('/api/support/chat').send({ messages: [{ role: 'user', text: 'Ahoj' }] }).expect(503);
    expect(bad.body.error.message).toContain('kód 403');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
