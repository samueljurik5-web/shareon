import { Router } from 'express';
import { param } from '../lib/params.js';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { parseBody } from '../middleware/validate.js';
import { currentUser, requireAuth } from '../middleware/auth.js';
import { dateOnly, euroAmount, rentalPeriodFields, timeOfDayString, uploadedImageUrl } from '../lib/validation.js';
import { toCents } from '../lib/money.js';
import { badRequest } from '../lib/errors.js';
import { storage } from '../services/storage/index.js';
import {
  availableActions,
  changeRentalStatus,
  confirmHandover,
  confirmReturn,
  CONTACT_VISIBLE_STATUSES,
  createRentalRequest,
  loadRentalForParty,
  partyRole,
} from '../services/rentals.js';
import { createReport } from '../services/reports.js';
import { brief, publicUser, publicUserSelect } from '../lib/serialize.js';
import { PAYMENTS_SIMULATED_SK, PROTECTION_NOTICE_SK } from '../services/protection/index.js';
import { trackEvent } from '../services/events.js';
import { toDateOnlyString } from '../lib/dates.js';
import { latitude, longitude } from '../lib/geo.js';
import { listMessages, respondToOffer, sendMessage } from '../services/messages.js';

const router = Router();
router.use(requireAuth);

const handoverMethod = z.enum(['PERSONAL_PICKUP', 'OWNER_DELIVERY', 'MEET_ELSEWHERE'], {
  errorMap: () => ({ message: 'Vyber spôsob odovzdania.' }),
});

const createSchema = z
  .object({
    itemId: z.string({ required_error: 'Chýba predmet.' }).min(1).max(64),
    ...rentalPeriodFields,
    message: z.string().trim().max(1000, 'Správa je príliš dlhá.').optional().nullable(),
    handoverMethod,
    deliveryAddress: z.string().trim().max(200, 'Adresa je príliš dlhá.').optional().nullable(),
    deliveryLatitude: latitude.optional().nullable(),
    deliveryLongitude: longitude.optional().nullable(),
    offerPrice: euroAmount('Navrhovaná cena', 10000).optional().nullable(),
    acceptRules: z.literal(true, { errorMap: () => ({ message: 'Musíš súhlasiť s pravidlami ShareOn.' }) }),
    acceptProtectionDisclaimer: z.boolean().optional(),
  })
  // Any client-sent prices/fees/ids of other users are ignored by design (strip unknown keys).
  .strip();

router.post('/', async (req, res) => {
  const user = currentUser(req);
  const data = parseBody(createSchema, req);
  const rental = await createRentalRequest(user, data);
  await trackEvent('rental_request');
  res.status(201).json({ rentalRequest: { id: rental.id, status: rental.status, totalCents: rental.totalCents } });
});

const listInclude = {
  item: { select: { id: true, title: true, category: true, images: { take: 1, orderBy: { position: 'asc' as const } } } },
  renter: { select: publicUserSelect },
  owner: { select: publicUserSelect },
  reviews: { select: { id: true, type: true, authorId: true } },
  itemReview: { select: { id: true } },
};

router.get('/sent', async (req, res) => {
  const user = currentUser(req);
  const rentals = await prisma.rentalRequest.findMany({
    where: { renterId: user.id },
    include: listInclude,
    orderBy: { createdAt: 'desc' },
  });
  res.json({ rentalRequests: rentals.map((r) => ({ ...r, renter: brief(r.renter), owner: brief(r.owner) })) });
});

router.get('/received', async (req, res) => {
  const user = currentUser(req);
  const rentals = await prisma.rentalRequest.findMany({
    where: { ownerId: user.id },
    include: listInclude,
    orderBy: { createdAt: 'desc' },
  });
  res.json({ rentalRequests: rentals.map((r) => ({ ...r, renter: brief(r.renter), owner: brief(r.owner) })) });
});

router.get('/:id', async (req, res) => {
  const user = currentUser(req);
  const { rental } = await loadRentalForParty(param(req, 'id'), user);
  const role = partyRole(rental, user.id);
  const full = await prisma.rentalRequest.findUniqueOrThrow({
    where: { id: rental.id },
    include: {
      item: { include: { images: { orderBy: { position: 'asc' } } } },
      renter: true,
      owner: true,
      handoverRecords: { include: { photos: true, user: { select: publicUserSelect } }, orderBy: { confirmedAt: 'asc' } },
      protection: true,
      reports: { select: { id: true, type: true, status: true, createdAt: true, reporterId: true } },
      reviews: { where: { isHidden: false } },
      itemReview: true,
    },
  });
  const showContact = CONTACT_VISIBLE_STATUSES.includes(full.status) || user.role === 'ADMIN';
  const party = (u: typeof full.renter) => ({
    ...publicUser(u),
    // Contact details only after acceptance (privacy).
    phone: showContact ? u.phone : null,
    email: showContact ? u.email : null,
  });
  res.json({
    rentalRequest: {
      id: full.id,
      status: full.status,
      startDate: toDateOnlyString(full.startDate),
      endDate: toDateOnlyString(full.endDate),
      proposedStartDate: full.proposedStartDate ? toDateOnlyString(full.proposedStartDate) : null,
      proposedEndDate: full.proposedEndDate ? toDateOnlyString(full.proposedEndDate) : null,
      rentalMode: full.rentalMode,
      startTime: full.startTime,
      endTime: full.endTime,
      startAt: full.startAt,
      endAt: full.endAt,
      durationMinutes: full.durationMinutes,
      durationDays: full.durationDays,
      proposedStartTime: full.proposedStartTime,
      proposedEndTime: full.proposedEndTime,
      // Hourly/daily rental past its end and not yet returned → late return can be reported.
      isOverdue: ['ACTIVE', 'RETURN_PENDING'].includes(full.status) && full.endAt.getTime() < Date.now(),
      message: full.message,
      ownerNote: full.ownerNote,
      handoverMethod: full.handoverMethod,
      delivery: {
        // Exact places are shared only after acceptance (like phone and e-mail).
        pickupAddress: showContact ? full.item.address : null,
        pickupPoint: showContact && full.item.latitude != null ? { lat: full.item.latitude, lng: full.item.longitude } : null,
        deliveryAddress: full.deliveryAddress,
        distanceKm: full.deliveryDistanceKm,
        feeCents: full.deliveryFeeCents,
      },
      price: {
        pricePerUnitCents: full.pricePerUnitCents,
        rentalPriceCents: full.rentalPriceCents,
        protectionFeeCents: full.protectionFeeCents,
        platformFeeCents: full.platformFeeCents,
        deliveryFeeCents: full.deliveryFeeCents,
        /** Price before an accepted offer (null = list price applies) */
        listRentalPriceCents: full.listRentalPriceCents,
        // No deposit in ShareOn – legacy rentals that stored one are shown without it.
        totalCents: full.rentalPriceCents + full.protectionFeeCents + full.platformFeeCents + full.deliveryFeeCents,
        currency: full.currency,
      },
      protectionMode: full.protectionMode,
      createdAt: full.createdAt,
      acceptedAt: full.acceptedAt,
      activeAt: full.activeAt,
      returnedAt: full.returnedAt,
      completedAt: full.completedAt,
      cancelledAt: full.cancelledAt,
      item: {
        id: full.item.id,
        title: full.item.title,
        category: full.item.category,
        images: full.item.images.map((i) => ({ id: i.id, url: i.url })),
        replacementValueCents: full.item.replacementValueCents,
      },
      renter: party(full.renter),
      owner: party(full.owner),
      contactVisible: showContact,
      handoverRecords: full.handoverRecords.map((h) => ({ ...h, user: brief(h.user) })),
      protection: full.protection
        ? {
            ...full.protection,
            notice: PROTECTION_NOTICE_SK,
          }
        : null,
      paymentNotice: PAYMENTS_SIMULATED_SK,
      reports: full.reports,
      reviews: full.reviews,
      itemReview: full.itemReview,
      viewerRole: role,
      availableActions: availableActions(full, role),
    },
  });
});

const statusSchema = z.discriminatedUnion(
  'action',
  [
    z.object({ action: z.literal('ACCEPT'), note: z.string().trim().max(500).optional() }),
    z.object({ action: z.literal('REJECT'), note: z.string().trim().max(500).optional() }),
    z.object({
      action: z.literal('PROPOSE_DATES'),
      startDate: dateOnly,
      endDate: dateOnly.optional(),
      startTime: timeOfDayString.optional(),
      endTime: timeOfDayString.optional(),
      note: z.string().trim().max(500).optional(),
    }),
    z.object({ action: z.literal('ACCEPT_PROPOSAL') }),
    z.object({ action: z.literal('DECLINE_PROPOSAL') }),
    z.object({ action: z.literal('CANCEL'), note: z.string().trim().max(500).optional() }),
    z.object({ action: z.literal('COMPLETE') }),
  ],
  { errorMap: () => ({ message: 'Neplatná akcia.' }) },
);

router.patch('/:id/status', async (req, res) => {
  const user = currentUser(req);
  const data = parseBody(statusSchema, req);
  const updated = await changeRentalStatus(user, param(req, 'id'), data);
  res.json({ rentalRequest: { id: updated.id, status: updated.status } });
});

const photosSchema = z.array(uploadedImageUrl).max(5, 'Najviac 5 fotografií.').default([]);

const checklistSchema = z.object({
  note: z.string().trim().max(1000, 'Poznámka je príliš dlhá.').optional().nullable(),
  photos: photosSchema,
  itemOk: z.boolean().optional(),
});

const assertPhotos = async (urls: string[]) => {
  for (const url of urls) if (!(await storage.exists(url))) throw badRequest('Niektorá z fotografií neexistuje.');
};

router.post('/:id/handover', async (req, res) => {
  const user = currentUser(req);
  const data = parseBody(checklistSchema, req);
  await assertPhotos(data.photos);
  const updated = await confirmHandover(user, param(req, 'id'), data);
  res.json({ rentalRequest: { id: updated.id, status: updated.status } });
});

router.post('/:id/return', async (req, res) => {
  const user = currentUser(req);
  const data = parseBody(checklistSchema, req);
  await assertPhotos(data.photos);
  const updated = await confirmReturn(user, param(req, 'id'), data);
  res.json({ rentalRequest: { id: updated.id, status: updated.status } });
});

export const reportSchema = z.object({
  type: z.enum(
    ['ITEM_DAMAGED', 'ITEM_NOT_RETURNED', 'LATE_RETURN', 'ITEM_DIFFERENT_THAN_DESCRIPTION', 'USER_BEHAVIOR', 'PAYMENT_PROBLEM', 'OTHER'],
    { errorMap: () => ({ message: 'Vyber typ problému.' }) },
  ),
  description: z.string({ required_error: 'Popíš problém.' }).trim().min(20, 'Popíš problém aspoň 20 znakmi.').max(3000),
  requestedAmount: euroAmount('Požadovaná suma', 20000).default(0),
  photos: photosSchema,
  contactNote: z.string().trim().max(500, 'Poznámka je príliš dlhá.').optional().nullable(),
});

router.post('/:id/dispute', async (req, res) => {
  const user = currentUser(req);
  const data = parseBody(reportSchema, req);
  await assertPhotos(data.photos);
  const report = await createReport(user, {
    rentalRequestId: param(req, 'id'),
    type: data.type,
    description: data.description,
    requestedAmountCents: toCents(data.requestedAmount),
    photos: data.photos,
    contactNote: data.contactNote,
  });
  res.status(201).json({ report: { id: report.id, status: report.status } });
});

// Chat + price offers
const messageSchema = z
  .object({
    body: z.string().trim().max(1000, 'Správa je príliš dlhá.').optional().nullable(),
    offerPrice: euroAmount('Navrhovaná cena', 10000).optional().nullable(),
  })
  .strict();

router.get('/:id/messages', async (req, res) => {
  res.json(await listMessages(currentUser(req), param(req, 'id')));
});

router.post('/:id/messages', async (req, res) => {
  const data = parseBody(messageSchema, req);
  const message = await sendMessage(currentUser(req), param(req, 'id'), {
    body: data.body,
    offerCents: data.offerPrice != null ? toCents(data.offerPrice) : null,
  });
  res.status(201).json({ message });
});

router.post('/:id/messages/:messageId/offer', async (req, res) => {
  const { action } = parseBody(z.object({ action: z.enum(['ACCEPT', 'DECLINE', 'WITHDRAW']) }), req);
  const rental = await respondToOffer(currentUser(req), param(req, 'id'), param(req, 'messageId'), action);
  res.json({ rentalRequest: { id: rental.id, rentalPriceCents: rental.rentalPriceCents, totalCents: rental.totalCents } });
});

export default router;
