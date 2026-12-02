import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { parseBody } from '../middleware/validate.js';
import { optionalAuth } from '../middleware/auth.js';
import { notFound } from '../lib/errors.js';
import { rentalPeriodFields } from '../lib/validation.js';
import { quoteDelivery, quoteRental } from '../services/rentals.js';
import { latitude, longitude } from '../lib/geo.js';
import { describePeriod } from '../services/periodText.js';
import { PAYMENTS_SIMULATED_SK, PROTECTION_FEE_HINT_SK, PROTECTION_NOTICE_SK } from '../services/protection/index.js';

const router = Router();

const quoteSchema = z
  .object({
    itemId: z.string().min(1).max(64),
    ...rentalPeriodFields,
    handoverMethod: z.enum(['PERSONAL_PICKUP', 'OWNER_DELIVERY', 'MEET_ELSEWHERE']).optional(),
    deliveryLatitude: latitude.optional().nullable(),
    deliveryLongitude: longitude.optional().nullable(),
  })
  .strip();

/**
 * POST /api/pricing/quote – validates availability (mode, hours, min/max, overlaps incl. buffer)
 * and returns the full server-side price breakdown. Read-only: never creates a rental request.
 */
router.post('/quote', optionalAuth, async (req, res) => {
  const data = parseBody(quoteSchema, req);
  const item = await prisma.item.findUnique({ where: { id: data.itemId }, include: { owner: { select: { isActive: true } } } });
  if (!item || !item.isActive) throw notFound('Predmet sa nenašiel.');
  const { period, price } = await quoteRental(item, data, req.user?.id ?? null);
  const delivery =
    data.handoverMethod === 'OWNER_DELIVERY'
      ? quoteDelivery(
          item,
          'OWNER_DELIVERY',
          data.deliveryLatitude != null && data.deliveryLongitude != null ? { lat: data.deliveryLatitude, lng: data.deliveryLongitude } : null,
          { estimate: true },
        )
      : null;
  res.json({
    quote: {
      available: true,
      period: {
        rentalMode: period.mode,
        startDate: period.startDate,
        endDate: period.endDate,
        startTime: period.startTime,
        endTime: period.endTime,
        startAt: period.startAt,
        endAt: period.endAt,
        label: describePeriod(period),
      },
      price: delivery ? { ...price, deliveryFeeCents: delivery.feeCents, totalCents: price.totalCents + delivery.feeCents } : { ...price, deliveryFeeCents: 0 },
      delivery,
    },
    notices: { protection: PROTECTION_NOTICE_SK, protectionHint: PROTECTION_FEE_HINT_SK, payment: PAYMENTS_SIMULATED_SK },
  });
});

export default router;
