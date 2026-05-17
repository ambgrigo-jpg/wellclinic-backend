import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { getVapidPublicKey, saveSubscription, removeSubscription } from '../services/push.js';

const router = Router();

router.get('/vapid-key', (req, res) => {
  const key = getVapidPublicKey();
  if (!key) return res.status(503).json({ error: 'vapid_not_configured' });
  res.json({ vapidPublicKey: key });
});

const SubSchema = z.object({
  subscription: z.object({
    endpoint: z.string().url(),
    keys: z.object({ p256dh: z.string(), auth: z.string() }),
  }),
});

router.post('/subscribe', requireAuth, async (req, res) => {
  const parsed = SubSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_input' });
  await saveSubscription({ userId: req.user.sub, subscription: parsed.data.subscription });
  res.json({ ok: true });
});

router.post('/unsubscribe', requireAuth, async (req, res) => {
  const { endpoint } = req.body || {};
  if (!endpoint) return res.status(400).json({ error: 'endpoint_required' });
  await removeSubscription(endpoint);
  res.json({ ok: true });
});

export default router;
