import { beforeEach, describe, expect, it } from 'vitest';
import { api, createItem, createUser, resetDb } from './helpers.js';

describe('public profile & nickname', () => {
  beforeEach(resetDb);

  it('shows the nickname, never the full name, e-mail or phone', async () => {
    const { user, auth } = await createUser({ name: 'Martin Kováč' });
    await api().patch('/api/users/me').set(auth).send({ nickname: 'martin_k' }).expect(200);
    const item = await createItem(user.id);
    const res = await api().get(`/api/users/${user.id}`).expect(200);
    expect(res.body.user.name).toBe('martin_k');
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('Kováč');
    expect(text).not.toContain(user.email);
    expect(text).not.toContain('900 123');
    const detail = await api().get(`/api/items/${item.id}`).expect(200);
    expect(detail.body.item.owner.name).toBe('martin_k');
  });

  it('falls back to first name + initial without a nickname', async () => {
    const { user } = await createUser({ name: 'Jana Nová' });
    const res = await api().get(`/api/users/${user.id}`).expect(200);
    expect(res.body.user.name).toBe('Jana N.');
  });

  it('keeps nicknames unique (case-insensitive) and validated', async () => {
    const a = await createUser();
    const b = await createUser();
    await api().patch('/api/users/me').set(a.auth).send({ nickname: 'Susedko' }).expect(200);
    await api().patch('/api/users/me').set(b.auth).send({ nickname: 'susedko' }).expect(400);
    await api().patch('/api/users/me').set(b.auth).send({ nickname: 'ab' }).expect(400);
    await api().patch('/api/users/me').set(b.auth).send({ nickname: 'žltý kôň' }).expect(400);
    const me = await api().patch('/api/users/me').set(a.auth).send({ nickname: 'Susedko' }).expect(200);
    expect(me.body.user.nickname).toBe('Susedko');
  });
});
