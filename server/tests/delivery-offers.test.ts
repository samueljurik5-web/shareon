import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import { api, createItem, createUser, requestBody, resetDb } from './helpers.js';

// Pick-up point: Hlavná, Košice. Delivery point ~2.2 km north (straight line).
const HOME = { latitude: 48.7206, longitude: 21.2581 };
const NORTH = { deliveryLatitude: 48.7406, deliveryLongitude: 21.2581, deliveryAddress: 'Watsonova 1, Košice' };

describe('handover options and delivery fee', () => {
  beforeEach(resetDb);

  it('charges delivery by distance, respects the owner choice and the max distance', async () => {
    const owner = await createUser();
    const renter = await createUser();
    const item = await createItem(owner.user.id);
    await prisma.item.update({ where: { id: item.id }, data: { ...HOME, pickupEnabled: false, deliveryEnabled: true, deliveryFeePerKmCents: 100, deliveryMinFeeCents: 200, deliveryMaxKm: 5 } });

    // pick-up not offered
    const noPickup = await api().post('/api/rental-requests').set(renter.auth).send(requestBody(item.id)).expect(400);
    expect(noPickup.body.error.message).toContain('len doručuje');
    // delivery without an address
    await api().post('/api/rental-requests').set(renter.auth).send({ ...requestBody(item.id), handoverMethod: 'OWNER_DELIVERY' }).expect(400);
    // too far (≈ 13 km)
    const far = await api().post('/api/rental-requests').set(renter.auth)
      .send({ ...requestBody(item.id), handoverMethod: 'OWNER_DELIVERY', deliveryLatitude: 48.8206, deliveryLongitude: 21.2581 }).expect(400);
    expect(far.body.error.message).toContain('najviac 5 km');

    // estimate without an address → minimum fee
    const est = await api().post('/api/pricing/quote').send({ ...requestBody(item.id), handoverMethod: 'OWNER_DELIVERY' }).expect(200);
    expect(est.body.quote.price.deliveryFeeCents).toBe(200);

    const res = await api().post('/api/rental-requests').set(renter.auth).send({ ...requestBody(item.id), handoverMethod: 'OWNER_DELIVERY', ...NORTH }).expect(201);
    const r = await prisma.rentalRequest.findUniqueOrThrow({ where: { id: res.body.rentalRequest.id } });
    expect(r.deliveryDistanceKm).toBeCloseTo(2.9, 1); // 2.22 km × 1.3
    expect(r.deliveryFeeCents).toBe(290);
    expect(r.totalCents).toBe(r.rentalPriceCents + r.protectionFeeCents + r.platformFeeCents + 290);

    // exact pick-up address is hidden until the owner accepts
    const before = await api().get(`/api/rental-requests/${r.id}`).set(renter.auth).expect(200);
    expect(before.body.rentalRequest.delivery).toMatchObject({ pickupPoint: null, deliveryAddress: 'Watsonova 1, Košice', feeCents: 290 });
    await api().patch(`/api/rental-requests/${r.id}/status`).set(owner.auth).send({ action: 'ACCEPT' }).expect(200);
    const after = await api().get(`/api/rental-requests/${r.id}`).set(renter.auth).expect(200);
    expect(after.body.rentalRequest.delivery.pickupPoint).toEqual({ lat: HOME.latitude, lng: HOME.longitude });
  });

  it('lists items nearest first when the viewer location is known', async () => {
    const owner = await createUser();
    const near = await createItem(owner.user.id);
    const far = await createItem(owner.user.id);
    await prisma.item.update({ where: { id: near.id }, data: { latitude: 48.74, longitude: 21.25 } });
    await prisma.item.update({ where: { id: far.id }, data: { latitude: 48.69, longitude: 21.25 } });
    const list = await api().get('/api/items?lat=48.75&lng=21.25').expect(200);
    expect(list.body.sort).toBe('distance');
    expect(list.body.items.map((i: { id: string }) => i.id)).toEqual([near.id, far.id]);
    expect(list.body.items[0].distanceFrom).toBe('YOU');
    expect(list.body.items[0].distanceKm).toBeLessThan(1.5);
  });
});

describe('chat and price offers', () => {
  beforeEach(resetDb);

  it('renter offers a price, owner counters, renter accepts → price and total are recalculated', async () => {
    const owner = await createUser();
    const renter = await createUser();
    const stranger = await createUser();
    const item = await createItem(owner.user.id); // 8 €/day, 3 days = 24 €
    // first offer together with the request
    const created = await api().post('/api/rental-requests').set(renter.auth).send({ ...requestBody(item.id), offerPrice: 18 }).expect(201);
    const id = created.body.rentalRequest.id;

    await api().get(`/api/rental-requests/${id}/messages`).set(stranger.auth).expect(403);
    let chat = await api().get(`/api/rental-requests/${id}/messages`).set(owner.auth).expect(200);
    expect(chat.body.messages).toHaveLength(1);
    expect(chat.body.messages[0]).toMatchObject({ offerCents: 1800, offerStatus: 'PENDING' });
    expect(chat.body.offerBounds).toEqual({ min: 720, max: 2400 });

    // too low, too high
    await api().post(`/api/rental-requests/${id}/messages`).set(owner.auth).send({ offerPrice: 5 }).expect(400);
    await api().post(`/api/rental-requests/${id}/messages`).set(owner.auth).send({ offerPrice: 30 }).expect(400);
    // renter cannot accept own offer
    await api().post(`/api/rental-requests/${id}/messages/${chat.body.messages[0].id}/offer`).set(renter.auth).send({ action: 'ACCEPT' }).expect(403);

    // owner counters with 21 € + a text → the first offer is withdrawn
    await api().post(`/api/rental-requests/${id}/messages`).set(owner.auth).send({ offerPrice: 21, body: 'Za 21 € môžem.' }).expect(201);
    await api().post(`/api/rental-requests/${id}/messages`).set(renter.auth).send({ body: 'Dobre, beriem.' }).expect(201);
    chat = await api().get(`/api/rental-requests/${id}/messages`).set(renter.auth).expect(200);
    expect(chat.body.messages.map((m: { offerStatus: string | null }) => m.offerStatus)).toEqual(['WITHDRAWN', 'PENDING', null]);

    const counter = chat.body.messages[1];
    const res = await api().post(`/api/rental-requests/${id}/messages/${counter.id}/offer`).set(renter.auth).send({ action: 'ACCEPT' }).expect(200);
    expect(res.body.rentalRequest.rentalPriceCents).toBe(2100);
    const detail = await api().get(`/api/rental-requests/${id}`).set(owner.auth).expect(200);
    expect(detail.body.rentalRequest.price).toMatchObject({ rentalPriceCents: 2100, listRentalPriceCents: 2400, protectionFeeCents: 210, totalCents: 2310 });
    // offer no longer actionable
    await api().post(`/api/rental-requests/${id}/messages/${counter.id}/offer`).set(renter.auth).send({ action: 'ACCEPT' }).expect(409);

    // owner accepts the request → offers closed, chat still open
    await api().patch(`/api/rental-requests/${id}/status`).set(owner.auth).send({ action: 'ACCEPT' }).expect(200);
    await api().post(`/api/rental-requests/${id}/messages`).set(renter.auth).send({ offerPrice: 15 }).expect(409);
    await api().post(`/api/rental-requests/${id}/messages`).set(renter.auth).send({ body: 'Kedy si to môžem prevziať?' }).expect(201);
    expect(await prisma.notification.count({ where: { userId: owner.user.id, type: { in: ['MESSAGE', 'PRICE_OFFER'] } } })).toBe(2); // the first offer arrives with the request itself
  });
});
