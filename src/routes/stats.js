import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../lib/db.js';
import { requireAdmin } from '../middleware/auth.js';

const router = Router();

const limiter = rateLimit({ windowMs: 60_000, max: 30 });

const VisitSchema = z.object({ visitor_hash: z.string().regex(/^[a-zA-Z0-9]{1,20}$/) });

router.post('/visit', limiter, async (req, res) => {
  const parsed = VisitSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_input' });
  try {
    const r = await query(`SELECT * FROM increment_visit($1)`, [parsed.data.visitor_hash]);
    res.json(r.rows[0]);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.get('/admin', requireAdmin, async (req, res) => {
  const stats = await query(`SELECT stat_key, stat_value FROM site_stats`);
  const visitors = await query(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE last_visit > now() - interval '24 hours')::int AS last_24h
     FROM visitors`
  );
  res.json({
    stats: Object.fromEntries(stats.rows.map((r) => [r.stat_key, Number(r.stat_value)])),
    visitors: visitors.rows[0],
  });
});

export default router;
