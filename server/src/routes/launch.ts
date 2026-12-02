import { Router } from 'express';
import { z } from 'zod';
import { parseBody } from '../middleware/validate.js';
import { eventsLimiter } from '../middleware/rateLimit.js';
import { CLIENT_EVENTS, trackEvent } from '../services/events.js';

/** Anonymous funnel events (page views / clicks). */
const router = Router();

const eventSchema = z.object({ name: z.enum(CLIENT_EVENTS) });

/** Anonymous page-view / click counter (no cookies, no identifiers). */
router.post('/events', eventsLimiter, async (req, res) => {
  const { name } = parseBody(eventSchema, req);
  await trackEvent(name);
  res.status(204).end();
});

export default router;
