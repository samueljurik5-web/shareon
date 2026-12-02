import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma.js';
import { removeDemoData } from '../prisma/seed-if-empty.js';
import { createItem, createUser, resetDb, setupCompletedRental } from './helpers.js';

describe('startup: removing sample data', () => {
  beforeEach(resetDb);

  it('removes sample listings and demo accounts with everything tied to them, keeps real users', async () => {
    const real = await setupCompletedRental();
    const demo = await setupCompletedRental();
    // turn the second pair into demo data; the first pair stays real
    await prisma.user.update({ where: { id: demo.owner.user.id }, data: { isDemo: true } });
    await prisma.item.update({ where: { id: demo.item.id }, data: { isDemo: true } });
    await prisma.user.update({ where: { id: demo.renter.user.id }, data: { email: 'eva@example.sk' } });
    for (const u of [real.owner, real.renter]) await prisma.user.update({ where: { id: u.user.id }, data: { email: `${u.user.id}@gmail.com` } });
    const admin = await createUser({ role: 'ADMIN' }); // admins are never removed, even with a placeholder e-mail
    const realItem = await createItem(real.owner.user.id);

    expect(await removeDemoData(prisma)).toEqual({ users: 2, items: 1 });
    expect((await prisma.user.findMany({ select: { id: true } })).map((u) => u.id).sort()).toEqual([real.owner.user.id, real.renter.user.id, admin.user.id].sort());
    expect((await prisma.item.findMany({ select: { id: true } })).map((i) => i.id).sort()).toEqual([real.item.id, realItem.id].sort());
    expect(await prisma.rentalRequest.findMany({ select: { id: true } })).toEqual([{ id: real.rentalId }]);
    expect(await removeDemoData(prisma)).toEqual({ users: 0, items: 0 }); // idempotent
  });
});
