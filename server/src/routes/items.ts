import { Router } from 'express';
import { param } from '../lib/params.js';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { parseBody, parseQuery } from '../middleware/validate.js';
import { currentUser, optionalAuth, requireAuth } from '../middleware/auth.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { dateOnly, euroAmount, itemImageUrl, PLACEHOLDER_IMAGE } from '../lib/validation.js';
import { parseDateOnly, toDateOnlyString } from '../lib/dates.js';
import { toCents } from '../lib/money.js';
import { storage } from '../services/storage/index.js';
import { BLOCKING_RENTAL_STATUSES, itemInclude, locationFields, serializeItems } from '../services/items.js';
import { itemRatingSummary, userRatingSummary } from '../services/stats.js';
import { ACTIVE_CATEGORIES, getSettings } from '../services/settings.js';
import { calculatePriceForDays, calculateRentalPrice } from '../services/pricing.js';
import { addDaysToDate, zonedToUtc } from '../lib/time.js';
import { brief, publicUser, publicUserSelect } from '../lib/serialize.js';
import { notifyAdmins } from '../services/notifications.js';
import { DISTRICT_NAMES } from '../lib/districts.js';
import { latitude, longitude, pointOf, type Point } from '../lib/geo.js';
import { logSearch, trackEvent } from '../services/events.js';

const router = Router();

/** Rentals that actually happened (or are happening) – used for the "popular" sort. */
const RENTED_STATUSES = ['ACCEPTED', 'ACTIVE', 'RETURN_PENDING', 'RETURNED', 'DISPUTED', 'COMPLETED'] as const;

const categoryEnum = z.enum(ACTIVE_CATEGORIES, {
  errorMap: () => ({ message: 'Vyber kategóriu: náradie, záhradné náradie alebo šport a kemping.' }),
});
const conditionEnum = z.enum(['NEW', 'VERY_GOOD', 'GOOD', 'USED', 'WORN'], {
  errorMap: () => ({ message: 'Vyber stav predmetu.' }),
});

const intRange = (label: string, min: number, max: number) =>
  z.coerce
    .number({ invalid_type_error: `${label} musí byť číslo.` })
    .int(`${label} musí byť celé číslo.`)
    .min(min, `${label} musí byť aspoň ${min}.`)
    .max(max, `${label} môže byť najviac ${max}.`);

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Zadaj čas vo formáte HH:MM.');

interface RentalSettings {
  dailyRentalEnabled: boolean;
  hourlyRentalEnabled: boolean;
  dailyPriceCents: number | null;
  hourlyPriceCents: number | null;
  minRentalHours: number;
  maxRentalHours: number;
  minRentalDays: number;
  maxRentalDays: number;
  availableFromTime: string;
  availableToTime: string;
}

/** Cross-field rules for rental modes (also enforced by DB CHECK constraints). */
const assertRentalSettings = (r: RentalSettings) => {
  const errors: { path: string; message: string }[] = [];
  if (!r.dailyRentalEnabled && !r.hourlyRentalEnabled) {
    errors.push({ path: 'rentalModes', message: 'Povoľ aspoň jeden spôsob prenájmu – na dni alebo na hodiny.' });
  }
  if (r.dailyRentalEnabled && !(r.dailyPriceCents && r.dailyPriceCents >= 50)) {
    errors.push({ path: 'dailyPrice', message: 'Pri prenájme na dni je cena za deň povinná (aspoň 0,50 €).' });
  }
  if (r.hourlyRentalEnabled && !(r.hourlyPriceCents && r.hourlyPriceCents >= 10)) {
    errors.push({ path: 'hourlyPrice', message: 'Pri prenájme na hodiny je cena za hodinu povinná (aspoň 0,10 €).' });
  }
  if (r.maxRentalHours < r.minRentalHours) {
    errors.push({ path: 'maxRentalHours', message: 'Maximálny počet hodín musí byť aspoň taký ako minimálny.' });
  }
  if (r.maxRentalDays < r.minRentalDays) {
    errors.push({ path: 'maxRentalDays', message: 'Maximálny počet dní musí byť aspoň taký ako minimálny.' });
  }
  if (r.availableToTime <= r.availableFromTime) {
    errors.push({ path: 'availableToTime', message: 'Čas „dostupné do“ musí byť neskôr ako čas „dostupné od“.' });
  }
  if (r.hourlyRentalEnabled) {
    const window = Number(r.availableToTime.slice(0, 2)) * 60 + Number(r.availableToTime.slice(3)) -
      (Number(r.availableFromTime.slice(0, 2)) * 60 + Number(r.availableFromTime.slice(3)));
    if (window < r.minRentalHours * 60) {
      errors.push({ path: 'minRentalHours', message: 'Minimálna dĺžka prenájmu sa nezmestí do denného časového okna.' });
    }
  }
  if (errors.length) throw badRequest('Skontroluj nastavenia prenájmu.', errors);
};

const centsOrNull = (v: number | null | undefined) => (v == null ? null : toCents(v));

interface HandoverSettings {
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  deliveryFeePerKmCents: number;
  deliveryMinFeeCents: number;
  deliveryMaxKm: number;
}

const assertHandoverSettings = (h: HandoverSettings) => {
  if (!h.pickupEnabled && !h.deliveryEnabled) {
    throw badRequest('Vyber aspoň jeden spôsob odovzdania.', [{ path: 'handover', message: 'Vyber osobné vyzdvihnutie, doručenie alebo oboje.' }]);
  }
};

const mustBeTrue = (message: string) => z.literal(true, { errorMap: () => ({ message }) });

const itemBase = z.object({
  title: z.string({ required_error: 'Názov je povinný.' }).trim().min(3, 'Názov musí mať aspoň 3 znaky.').max(100, 'Názov je príliš dlhý.'),
  category: categoryEnum,
  description: z
    .string({ required_error: 'Popis je povinný.' })
    .trim()
    .min(20, 'Popis musí mať aspoň 20 znakov.')
    .max(3000, 'Popis je príliš dlhý.'),
  // Rental modes – the owner chooses daily only, hourly only, or both.
  dailyRentalEnabled: z.boolean().optional(),
  hourlyRentalEnabled: z.boolean().optional(),
  dailyPrice: euroAmount('Cena za deň', 500).nullable().optional(),
  hourlyPrice: euroAmount('Cena za hodinu', 200).nullable().optional(),
  minRentalHours: intRange('Minimálny počet hodín', 1, 24).optional(),
  maxRentalHours: intRange('Maximálny počet hodín', 1, 24).optional(),
  minRentalDays: intRange('Minimálny počet dní', 1, 90).optional(),
  maxRentalDays: intRange('Maximálny počet dní', 1, 90).optional(),
  availableFromTime: timeOfDay.optional(),
  availableToTime: timeOfDay.optional(),
  bufferHours: intRange('Rezerva medzi prenájmami', 0, 72).optional(),
  city: z.string({ required_error: 'Mesto je povinné.' }).trim().min(2, 'Zadaj mesto.').max(80),
  district: z.enum(DISTRICT_NAMES, { errorMap: () => ({ message: 'Vyber mestskú časť zo zoznamu.' }) }).nullable().optional(),
  condition: conditionEnum,
  availableFrom: dateOnly,
  availableTo: dateOnly,
  replacementValue: euroAmount('Hodnota predmetu', 20000).refine((v) => v >= 1, 'Zadaj odhadovanú hodnotu predmetu.'),
  serialNote: z.string().trim().max(200, 'Poznámka je príliš dlhá.').optional().nullable(),
  // Pick-up location: exact point (private) + optional address text shown to the renter after acceptance.
  address: z.string().trim().max(200, 'Adresa je príliš dlhá.').nullable().optional(),
  latitude: latitude.nullable().optional(),
  longitude: longitude.nullable().optional(),
  pickupEnabled: z.boolean().optional(),
  deliveryEnabled: z.boolean().optional(),
  deliveryFeePerKm: euroAmount('Cena doručenia za km', 10).optional(),
  deliveryMinFee: euroAmount('Minimálna cena doručenia', 100).optional(),
  deliveryMaxKm: intRange('Maximálna vzdialenosť doručenia', 1, 100).optional(),
  protectionEligible: z.boolean().optional(),
  images: z
    .array(itemImageUrl, { required_error: 'Pridaj aspoň 1 fotografiu.' })
    .min(1, 'Pridaj aspoň 1 fotografiu.')
    .max(5, 'Môžeš pridať najviac 5 fotografií.'),
});

const createSchema = itemBase
  .extend({
    declarations: z.object(
      {
        rightToOffer: mustBeTrue('Potvrď, že máš právo predmet ponúkať.'),
        accurateDescription: mustBeTrue('Potvrď, že popis je pravdivý.'),
        damageDisclosed: mustBeTrue('Potvrď, že si uviedol existujúce poškodenia.'),
        photosCurrent: mustBeTrue('Potvrď, že fotografie zobrazujú aktuálny stav.'),
      },
      { required_error: 'Potvrď všetky vyhlásenia pred zverejnením.' },
    ),
  })
  .refine((d) => (d.latitude != null && d.longitude != null) || d.district, {
    message: 'Označ na mape, kde si vec vyzdvihnúť.',
    path: ['location'],
  })
  .refine((d) => d.availableTo >= d.availableFrom, {
    message: 'Dátum „dostupné do“ musí byť po dátume „dostupné od“.',
    path: ['availableTo'],
  });

const updateSchema = itemBase.partial().extend({ isActive: z.boolean().optional() }).strict();

const assertImagesExist = async (urls: string[]) => {
  for (const url of urls) {
    if (PLACEHOLDER_IMAGE.test(url)) continue;
    if (!(await storage.exists(url))) throw badRequest('Niektorá z fotografií neexistuje. Nahraj ju znova.');
  }
};

const listQuery = z.object({
  q: z.string().trim().max(100).optional(),
  // One category or a comma-separated group (home page quick filters, e.g. "WORKSHOP,GARDEN").
  category: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',') : undefined))
    .pipe(z.array(categoryEnum).max(ACTIVE_CATEGORIES.length).optional()),
  city: z.string().trim().max(80).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  condition: z
    .string()
    .optional()
    .transform((v) => (v ? v.split(',') : undefined))
    .pipe(z.array(conditionEnum).optional()),
  from: dateOnly.optional(),
  to: dateOnly.optional(),
  mode: z.enum(['DAILY', 'HOURLY']).optional(),
  ownerId: z.string().max(64).optional(),
  favorites: z.enum(['true', 'false']).optional(),
  sort: z.enum(['newest', 'distance', 'price_asc', 'price_desc', 'rating', 'popular']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(24),
  // Viewer location (browser or entered address) – distances and "nearest first".
  lat: latitude.optional(),
  lng: longitude.optional(),
  page: z.coerce.number().int().min(1).default(1),
});

router.get('/', optionalAuth, async (req, res) => {
  const q = parseQuery(listQuery, req);
  const where: Prisma.ItemWhereInput = { isActive: true, owner: { isActive: true } };
  if (q.q) {
    where.OR = [
      { title: { contains: q.q, mode: 'insensitive' } },
      { description: { contains: q.q, mode: 'insensitive' } },
    ];
  }
  where.category = { in: q.category?.length ? q.category : [...ACTIVE_CATEGORIES] };
  if (q.city) where.city = { contains: q.city, mode: 'insensitive' };
  if (q.mode === 'DAILY') where.dailyRentalEnabled = true;
  if (q.mode === 'HOURLY') where.hourlyRentalEnabled = true;
  if (q.condition?.length) where.condition = { in: q.condition };
  if (q.ownerId) where.ownerId = q.ownerId;
  if (q.favorites === 'true' && req.user) where.favorites = { some: { userId: req.user.id } };
  if (q.from || q.to) {
    const from = parseDateOnly(q.from ?? q.to!);
    const to = parseDateOnly(q.to ?? q.from!);
    where.availableFrom = { lte: from };
    where.availableTo = { gte: to };
    where.rentals = {
      none: {
        status: { in: [...BLOCKING_RENTAL_STATUSES] },
        startAt: { lt: zonedToUtc(addDaysToDate(q.to ?? q.from!, 1)) },
        endAt: { gt: zonedToUtc(q.from ?? q.to!) },
      },
    };
  }

  // MVP: filter & sort in memory on a bounded candidate set (sufficient for one city launch).
  const candidates = await prisma.item.findMany({
    where,
    include: itemInclude,
    orderBy: { createdAt: 'desc' },
    take: 300,
  });
  const viewer: Point | null =
    q.lat != null && q.lng != null
      ? { lat: q.lat, lng: q.lng }
      : req.user
        ? pointOf((await prisma.user.findUnique({ where: { id: req.user.id }, select: { latitude: true, longitude: true } })) ?? { latitude: null, longitude: null })
        : null;
  const sort = q.sort ?? (viewer ? 'distance' : 'newest');
  let items = await serializeItems(candidates, req.user?.id, viewer);
  // Price filters/sorting: daily price when offered (or the price in the chosen mode).
  const priceOf = (i: (typeof items)[number]) =>
    q.mode === 'HOURLY' ? (i.hourlyPriceCents ?? 0) : (i.dailyPriceCents ?? i.hourlyPriceCents ?? 0);
  if (q.minPrice != null) items = items.filter((i) => priceOf(i) >= toCents(q.minPrice!));
  if (q.maxPrice != null) items = items.filter((i) => priceOf(i) <= toCents(q.maxPrice!));
  if (sort === 'distance') items.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  if (sort === 'price_asc') items.sort((a, b) => priceOf(a) - priceOf(b));
  if (sort === 'price_desc') items.sort((a, b) => priceOf(b) - priceOf(a));
  if (sort === 'rating')
    items.sort(
      (a, b) =>
        (b.rating.average ?? b.owner.rating.average ?? 0) - (a.rating.average ?? a.owner.rating.average ?? 0),
    );
  if (sort === 'popular') {
    // Most rented first (accepted or later), newest as tie-break – candidates are already newest-first.
    const counts = await prisma.rentalRequest.groupBy({
      by: ['itemId'],
      where: { itemId: { in: items.map((i) => i.id) }, status: { in: [...RENTED_STATUSES] } },
      _count: { _all: true },
    });
    const rented = new Map(counts.map((c) => [c.itemId, c._count._all]));
    items.sort((a, b) => (rented.get(b.id) ?? 0) - (rented.get(a.id) ?? 0));
  }
  // Real listings before sample ("Ukážka") listings; Array.sort is stable, so the chosen order is kept.
  items.sort((a, b) => Number(a.isDemo) - Number(b.isDemo));
  const total = items.length;
  if (q.q && q.page === 1) await logSearch(q.q, q.category, total);
  const start = (q.page - 1) * q.limit;
  res.json({ items: items.slice(start, start + q.limit), total, page: q.page, limit: q.limit, sort, viewerLocated: Boolean(viewer) });
});

router.get('/:id', optionalAuth, async (req, res) => {
  const item = await prisma.item.findUnique({
    where: { id: param(req, 'id') },
    include: { images: { orderBy: { position: 'asc' } }, owner: true },
  });
  const isOwner = req.user?.id === item?.ownerId;
  const isAdmin = req.user?.role === 'ADMIN';
  if (!item || ((!item.isActive || !item.owner.isActive) && !isOwner && !isAdmin)) throw notFound('Predmet sa nenašiel.');

  const [settings, ownerRating, rating, blocked, favorite] = await Promise.all([
    getSettings(),
    userRatingSummary(item.ownerId),
    itemRatingSummary(item.id),
    prisma.rentalRequest.findMany({
      where: { itemId: item.id, status: { in: [...BLOCKING_RENTAL_STATUSES] }, endAt: { gte: new Date() } },
      select: { rentalMode: true, startDate: true, endDate: true, startTime: true, endTime: true },
      orderBy: { startAt: 'asc' },
    }),
    req.user ? prisma.favorite.findUnique({ where: { userId_itemId: { userId: req.user.id, itemId: item.id } } }) : null,
  ]);
  // Example estimates shown before the renter picks a period.
  const estimateDaily = item.dailyRentalEnabled && item.dailyPriceCents ? await calculatePriceForDays(item, 3, settings) : null;
  const estimateHourly =
    item.hourlyRentalEnabled && item.hourlyPriceCents
      ? await calculateRentalPrice(item, { mode: 'HOURLY', minutes: Math.max(item.minRentalHours, 2) * 60 }, settings)
      : null;

  res.json({
    item: {
      id: item.id,
      title: item.title,
      category: item.category,
      description: item.description,
      dailyRentalEnabled: item.dailyRentalEnabled,
      hourlyRentalEnabled: item.hourlyRentalEnabled,
      dailyPriceCents: item.dailyRentalEnabled ? item.dailyPriceCents : null,
      hourlyPriceCents: item.hourlyRentalEnabled ? item.hourlyPriceCents : null,
      minRentalHours: item.minRentalHours,
      maxRentalHours: item.maxRentalHours,
      minRentalDays: item.minRentalDays,
      maxRentalDays: item.maxRentalDays,
      availableFromTime: item.availableFromTime,
      availableToTime: item.availableToTime,
      bufferHours: item.bufferHours,
      city: item.city,
      district: item.district,
      ...locationFields(item, req.user ? pointOf((await prisma.user.findUnique({ where: { id: req.user.id }, select: { latitude: true, longitude: true } }))!) : null),
      delivery: item.deliveryEnabled
        ? { feePerKmCents: item.deliveryFeePerKmCents, minFeeCents: item.deliveryMinFeeCents, maxKm: item.deliveryMaxKm }
        : null,
      // Exact pick-up point only for the owner/admin; renters get the address after acceptance.
      ownerLocation: isOwner || isAdmin
        ? { address: item.address, latitude: item.latitude, longitude: item.longitude, deliveryFeePerKmCents: item.deliveryFeePerKmCents, deliveryMinFeeCents: item.deliveryMinFeeCents, deliveryMaxKm: item.deliveryMaxKm }
        : undefined,
      isDemo: item.isDemo,
      condition: item.condition,
      availableFrom: toDateOnlyString(item.availableFrom),
      availableTo: toDateOnlyString(item.availableTo),
      replacementValueCents: item.replacementValueCents,
      // Identifying note is only for the owner/admin (helps with disputes, not public).
      serialNote: isOwner || isAdmin ? item.serialNote : undefined,
      isActive: item.isActive,
      deactivatedByAdmin: item.deactivatedByAdmin,
      createdAt: item.createdAt,
      images: item.images.map((i) => ({ id: i.id, url: i.url })),
      owner: { ...publicUser(item.owner), rating: ownerRating },
      rating,
      isFavorite: Boolean(favorite),
      isOwner,
      blockedRanges: blocked.map((b) => ({
        mode: b.rentalMode,
        start: toDateOnlyString(b.startDate),
        end: toDateOnlyString(b.endDate),
        startTime: b.startTime,
        endTime: b.endTime,
      })),
      estimateDaily,
      estimateHourly,
    },
  });
});

router.post('/', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const data = parseBody(createSchema, req);
  const rental = {
    dailyRentalEnabled: data.dailyRentalEnabled ?? true,
    hourlyRentalEnabled: data.hourlyRentalEnabled ?? false,
    dailyPriceCents: centsOrNull(data.dailyPrice),
    hourlyPriceCents: centsOrNull(data.hourlyPrice),
    minRentalHours: data.minRentalHours ?? 1,
    maxRentalHours: data.maxRentalHours ?? 12,
    minRentalDays: data.minRentalDays ?? 1,
    maxRentalDays: data.maxRentalDays ?? 30,
    availableFromTime: data.availableFromTime ?? '08:00',
    availableToTime: data.availableToTime ?? '20:00',
    bufferHours: data.bufferHours ?? 0,
  };
  assertRentalSettings(rental);
  const handover = {
    pickupEnabled: data.pickupEnabled ?? true,
    deliveryEnabled: data.deliveryEnabled ?? false,
    deliveryFeePerKmCents: data.deliveryFeePerKm != null ? toCents(data.deliveryFeePerKm) : 50,
    deliveryMinFeeCents: data.deliveryMinFee != null ? toCents(data.deliveryMinFee) : 200,
    deliveryMaxKm: data.deliveryMaxKm ?? 10,
  };
  assertHandoverSettings(handover);
  await assertImagesExist(data.images);
  const item = await prisma.item.create({
    data: {
      ownerId: user.id,
      title: data.title,
      category: data.category,
      description: data.description,
      ...rental,
      city: data.city,
      district: data.district ?? null,
      address: data.address ?? null,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      ...handover,
      condition: data.condition,
      availableFrom: parseDateOnly(data.availableFrom),
      availableTo: parseDateOnly(data.availableTo),
      replacementValueCents: toCents(data.replacementValue),
      serialNote: data.serialNote ?? null,
      protectionEligible: data.protectionEligible ?? true,
      declarationsAcceptedAt: new Date(),
      images: { create: data.images.map((url, position) => ({ url, position })) },
    },
  });
  await trackEvent('item_created');
  res.status(201).json({ item: { id: item.id } });
});

const loadOwnedItem = async (id: string, userId: string) => {
  const item = await prisma.item.findUnique({ where: { id } });
  if (!item) throw notFound('Predmet sa nenašiel.');
  if (item.ownerId !== userId) throw forbidden('Tento predmet môže upravovať len jeho vlastník.');
  return item;
};

router.patch('/:id', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const item = await loadOwnedItem(param(req, 'id'), user.id);
  const data = parseBody(updateSchema, req);
  if (data.isActive === true && item.deactivatedByAdmin) {
    throw forbidden('Predmet deaktivoval administrátor. Kontaktuj podporu.');
  }
  const from = data.availableFrom ? parseDateOnly(data.availableFrom) : item.availableFrom;
  const to = data.availableTo ? parseDateOnly(data.availableTo) : item.availableTo;
  if (to < from) throw badRequest('Dátum „dostupné do“ musí byť po dátume „dostupné od“.');
  if (data.images) await assertImagesExist(data.images);
  const rentalSettings = {
    dailyRentalEnabled: data.dailyRentalEnabled ?? item.dailyRentalEnabled,
    hourlyRentalEnabled: data.hourlyRentalEnabled ?? item.hourlyRentalEnabled,
    dailyPriceCents: data.dailyPrice !== undefined ? centsOrNull(data.dailyPrice) : item.dailyPriceCents,
    hourlyPriceCents: data.hourlyPrice !== undefined ? centsOrNull(data.hourlyPrice) : item.hourlyPriceCents,
    minRentalHours: data.minRentalHours ?? item.minRentalHours,
    maxRentalHours: data.maxRentalHours ?? item.maxRentalHours,
    minRentalDays: data.minRentalDays ?? item.minRentalDays,
    maxRentalDays: data.maxRentalDays ?? item.maxRentalDays,
    availableFromTime: data.availableFromTime ?? item.availableFromTime,
    availableToTime: data.availableToTime ?? item.availableToTime,
    bufferHours: data.bufferHours ?? item.bufferHours,
  };
  assertRentalSettings(rentalSettings);
  const handover = {
    pickupEnabled: data.pickupEnabled ?? item.pickupEnabled,
    deliveryEnabled: data.deliveryEnabled ?? item.deliveryEnabled,
    deliveryFeePerKmCents: data.deliveryFeePerKm != null ? toCents(data.deliveryFeePerKm) : item.deliveryFeePerKmCents,
    deliveryMinFeeCents: data.deliveryMinFee != null ? toCents(data.deliveryMinFee) : item.deliveryMinFeeCents,
    deliveryMaxKm: data.deliveryMaxKm ?? item.deliveryMaxKm,
  };
  assertHandoverSettings(handover);
  if ((data.latitude === null) !== (data.longitude === null)) throw badRequest('Neplatná poloha.');

  await prisma.$transaction(async (tx) => {
    await tx.item.update({
      where: { id: item.id },
      data: {
        title: data.title,
        category: data.category,
        description: data.description,
        ...rentalSettings,
        city: data.city,
        district: data.district,
        address: data.address,
        latitude: data.latitude,
        longitude: data.longitude,
        ...handover,
        condition: data.condition,
        availableFrom: from,
        availableTo: to,
        replacementValueCents: data.replacementValue != null ? toCents(data.replacementValue) : undefined,
        serialNote: data.serialNote,
        protectionEligible: data.protectionEligible,
        isActive: data.isActive,
      },
    });
    if (data.images) {
      await tx.itemImage.deleteMany({ where: { itemId: item.id } });
      await tx.itemImage.createMany({ data: data.images.map((url, position) => ({ itemId: item.id, url, position })) });
    }
  });
  res.json({ item: { id: item.id } });
});

router.delete('/:id', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const item = await loadOwnedItem(param(req, 'id'), user.id);
  const openRentals = await prisma.rentalRequest.count({
    where: { itemId: item.id, status: { in: ['PENDING', ...BLOCKING_RENTAL_STATUSES] } },
  });
  if (openRentals > 0) throw conflict('Predmet má otvorené žiadosti alebo prebiehajúci prenájom. Najprv ich ukonči.');
  const history = await prisma.rentalRequest.count({ where: { itemId: item.id } });
  const reports = await prisma.damageReport.count({ where: { itemId: item.id } });
  if (history > 0 || reports > 0) {
    // Keep history for reviews/disputes – soft delete.
    await prisma.item.update({ where: { id: item.id }, data: { isActive: false } });
    return res.json({ ok: true, softDeleted: true });
  }
  await prisma.item.delete({ where: { id: item.id } });
  res.json({ ok: true, softDeleted: false });
});

router.post('/:id/favorite', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const item = await prisma.item.findUnique({ where: { id: param(req, 'id') } });
  if (!item || !item.isActive) throw notFound('Predmet sa nenašiel.');
  await prisma.favorite.upsert({
    where: { userId_itemId: { userId: user.id, itemId: item.id } },
    create: { userId: user.id, itemId: item.id },
    update: {},
  });
  res.json({ isFavorite: true });
});

router.delete('/:id/favorite', requireAuth, async (req, res) => {
  const user = currentUser(req);
  await prisma.favorite.deleteMany({ where: { userId: user.id, itemId: param(req, 'id') } });
  res.json({ isFavorite: false });
});

const listingReportSchema = z.object({
  type: z.enum(['ITEM_DIFFERENT_THAN_DESCRIPTION', 'USER_BEHAVIOR', 'OTHER'], {
    errorMap: () => ({ message: 'Vyber dôvod nahlásenia.' }),
  }),
  description: z.string().trim().min(10, 'Popíš problém aspoň 10 znakmi.').max(2000),
});

/** Report a listing (not tied to a rental) – goes to admin review. */
router.post('/:id/report', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const data = parseBody(listingReportSchema, req);
  const item = await prisma.item.findUnique({ where: { id: param(req, 'id') } });
  if (!item) throw notFound('Predmet sa nenašiel.');
  if (item.ownerId === user.id) throw badRequest('Nemôžeš nahlásiť vlastný predmet.');
  const report = await prisma.damageReport.create({
    data: {
      itemId: item.id,
      reporterId: user.id,
      reportedUserId: item.ownerId,
      type: data.type,
      description: data.description,
    },
  });
  await notifyAdmins({ type: 'REPORT_CREATED', title: 'Nové nahlásenie inzerátu', link: `/admin/reports` });
  res.status(201).json({ report: { id: report.id, status: report.status } });
});

router.get('/:id/reviews', async (req, res) => {
  const [reviews, summary] = await Promise.all([
    prisma.itemReview.findMany({
      where: { itemId: param(req, 'id'), isHidden: false },
      include: { author: { select: publicUserSelect } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    itemRatingSummary(param(req, 'id')),
  ]);
  res.json({ summary, reviews: reviews.map((r) => ({ ...r, author: brief(r.author) })) });
});

export default router;
