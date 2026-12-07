import { Router } from 'express';
import { z } from 'zod';
import { parseBody } from '../middleware/validate.js';
import { supportLimiter } from '../middleware/rateLimit.js';
import { askSupport, supportConfigured } from '../services/support.js';

/** AI help chat ("Pomoc"). Anonymous; nothing is stored. */
const router = Router();

const chatSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().trim().min(1).max(1000, 'Správa je príliš dlhá.') }))
    .min(1)
    .max(12)
    .refine((m) => m.at(-1)?.role === 'user', 'Posledná správa musí byť otázka.'),
});

router.get('/status', (_req, res) => {
  res.json({ available: supportConfigured() });
});

router.post('/chat', supportLimiter, async (req, res) => {
  const { messages } = parseBody(chatSchema, req);
  res.json({ reply: await askSupport(messages) });
});

export default router;
