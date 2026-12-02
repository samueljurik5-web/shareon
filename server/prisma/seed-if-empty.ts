/* Startup data step (runs before the server on every deploy):
 *  - removes the old sample data: sample listings ("Ukážka") and demo accounts (isDemo or @example.sk),
 *    together with everything tied to them (requests, reviews, reports, favourites, notifications);
 *  - on an empty database creates only the admin account (from SEED_ADMIN_PASSWORD), no demo data.
 * Real users, their listings and their rentals with each other are never touched.
 * Errors are logged and never stop the server from starting. */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

export const removeDemoData = async (prisma: PrismaClient) => {
  const users = await prisma.user.findMany({
    where: { OR: [{ isDemo: true }, { email: { endsWith: '@example.sk' } }], role: { not: 'ADMIN' } },
    select: { id: true },
  });
  const U = users.map((u) => u.id);
  const items = await prisma.item.findMany({ where: { OR: [{ isDemo: true }, { ownerId: { in: U } }] }, select: { id: true } });
  const I = items.map((i) => i.id);
  if (!U.length && !I.length) return { users: 0, items: 0 };

  const rentals = await prisma.rentalRequest.findMany({
    where: { OR: [{ itemId: { in: I } }, { renterId: { in: U } }, { ownerId: { in: U } }] },
    select: { id: true },
  });
  const R = rentals.map((r) => r.id);
  const reports = await prisma.damageReport.findMany({
    where: { OR: [{ rentalRequestId: { in: R } }, { itemId: { in: I } }, { reporterId: { in: U } }, { reportedUserId: { in: U } }] },
    select: { id: true },
  });
  const D = reports.map((r) => r.id);

  await prisma.$transaction([
    prisma.adminDecision.deleteMany({ where: { reportId: { in: D } } }),
    prisma.reportEvidence.deleteMany({ where: { OR: [{ reportId: { in: D } }, { authorId: { in: U } }] } }),
    prisma.damageReport.deleteMany({ where: { id: { in: D } } }),
    prisma.handoverPhoto.deleteMany({ where: { handoverRecord: { OR: [{ rentalRequestId: { in: R } }, { userId: { in: U } }] } } }),
    prisma.handoverRecord.deleteMany({ where: { OR: [{ rentalRequestId: { in: R } }, { userId: { in: U } }] } }),
    prisma.review.deleteMany({ where: { OR: [{ rentalRequestId: { in: R } }, { authorId: { in: U } }, { targetId: { in: U } }] } }),
    prisma.itemReview.deleteMany({ where: { OR: [{ rentalRequestId: { in: R } }, { itemId: { in: I } }, { authorId: { in: U } }] } }),
    prisma.protectionRecord.deleteMany({ where: { rentalRequestId: { in: R } } }),
    prisma.protectionQuote.deleteMany({ where: { OR: [{ rentalRequestId: { in: R } }, { itemId: { in: I } }, { userId: { in: U } }] } }),
    prisma.deposit.deleteMany({ where: { rentalRequestId: { in: R } } }),
    prisma.notification.deleteMany({ where: { OR: [{ userId: { in: U } }, { link: { in: R.map((id) => `/requests/${id}`) } }] } }),
    prisma.rentalRequest.deleteMany({ where: { id: { in: R } } }),
    prisma.favorite.deleteMany({ where: { OR: [{ itemId: { in: I } }, { userId: { in: U } }] } }),
    prisma.itemImage.deleteMany({ where: { itemId: { in: I } } }),
    prisma.item.deleteMany({ where: { id: { in: I } } }),
    prisma.user.deleteMany({ where: { id: { in: U } } }),
  ]);
  return { users: U.length, items: I.length };
};

const ensureAdmin = async (prisma: PrismaClient) => {
  if ((await prisma.user.count()) > 0) return;
  const password = process.env.SEED_ADMIN_PASSWORD ?? '';
  if (password.length < 12) {
    console.warn('[startup-data] empty database and no SEED_ADMIN_PASSWORD (min. 12 chars) – no admin created');
    return;
  }
  await prisma.user.create({
    data: { name: 'ShareOn Admin', email: 'admin@shareon.local', phone: '+421 900 000 000', city: 'Košice', role: 'ADMIN', passwordHash: await bcrypt.hash(password, 12) },
  });
  console.info('[startup-data] admin account created');
};

const run = async () => {
  const prisma = new PrismaClient();
  try {
    const removed = await removeDemoData(prisma);
    if (removed.users || removed.items) console.info(`[startup-data] removed ${removed.items} sample listings and ${removed.users} demo accounts`);
    await ensureAdmin(prisma);
  } catch (e) {
    console.error('[startup-data] failed (server starts anyway):', e instanceof Error ? e.message : e);
  } finally {
    await prisma.$disconnect();
  }
};

if (process.argv[1]?.includes('seed-if-empty')) void run();
