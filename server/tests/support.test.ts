import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from './helpers.js';
import { env } from '../src/config/env.js';
import { resetModelCache } from '../src/services/support.js';

const mutableEnv = env as { GEMINI_API_KEY?: string };

describe('AI help chat', () => {
  afterEach(() => {
    mutableEnv.GEMINI_API_KEY = undefined;
    vi.restoreAllMocks();
    resetModelCache();
  });

  it('without an API key it reports unavailable and points to e-mail', async () => {
    expect((await api().get('/api/support/status').expect(200)).body).toEqual({ available: false });
    const res = await api().post('/api/support/chat').send({ messages: [{ role: 'user', text: 'Ako pridám vec?' }] }).expect(503);
    expect(res.body.error.message).toContain('shareon.samo@gmail.com');
  });

  it('sends the conversation with ShareOn rules to Gemini and returns the reply', async () => {
    mutableEnv.GEMINI_API_KEY = 'test-key';
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Klikni na Pridať vec.' }] } }] }), { status: 200 }));
    const res = await api()
      .post('/api/support/chat')
      .send({ messages: [{ role: 'user', text: 'Ahoj' }, { role: 'assistant', text: 'Ahoj, ako pomôžem?' }, { role: 'user', text: 'Ako pridám vec?' }] })
      .expect(200);
    expect(res.body.reply).toBe('Klikni na Pridať vec.');
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit]; // [0] is the model list
    expect(url).toContain('generativelanguage.googleapis.com');
    expect(url).toContain(':generateContent');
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
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('quota', { status: 429 }));
    const res = await api().post('/api/support/chat').send({ messages: [{ role: 'user', text: 'Ahoj' }] }).expect(503);
    expect(res.body.error.message).toContain('veľa otázok');
  });

  it('trims the key, uses models Google lists for the key, skips unknown/overloaded ones and shows the error code', async () => {
    mutableEnv.GEMINI_API_KEY = ' test-key\n';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const list = {
      models: [
        { name: 'models/gemini-9.0-flash-preview', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-9.0-flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-9.0-flash-lite', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-9.0-flash-tts', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
      ],
    };
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify(list), { status: 200 })) // model list
      .mockResolvedValueOnce(new Response('no model', { status: 404 })) // configured alias retired
      .mockResolvedValueOnce(new Response('overloaded', { status: 503 })) // gemini-9.0-flash busy
      .mockResolvedValueOnce(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), { status: 200 }));
    const ok = await api().post('/api/support/chat').send({ messages: [{ role: 'user', text: 'Ahoj' }] }).expect(200);
    expect(ok.body.reply).toBe('OK');
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls[0]).toContain('/models?');
    expect(urls[1]).toContain('gemini-flash-latest:');
    expect(urls[2]).toContain('gemini-9.0-flash:');
    expect(urls[3]).toContain('gemini-9.0-flash-lite:');
    expect(urls.join()).not.toContain('tts');
    expect(((fetchMock.mock.calls[0][1] as RequestInit).headers as Record<string, string>)['x-goog-api-key']).toBe('test-key');

    fetchMock.mockReset().mockImplementation(async () => new Response('denied', { status: 403 }));
    const bad = await api().post('/api/support/chat').send({ messages: [{ role: 'user', text: 'Ahoj' }] }).expect(503);
    expect(bad.body.error.message).toContain('kód 403');
    expect(fetchMock).toHaveBeenCalledTimes(1); // model list is cached; a key error is not retried
  });
});
