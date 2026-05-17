import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../lib/db.js';
import { signToken, requireAuth } from '../middleware/auth.js';

const router = Router();

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6).max(128),
});

router.post('/login', async (req, res) => {
  const parsed = LoginSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_input' });

  const { email, password } = parsed.data;
  const r = await query(
    `SELECT id, email, password_hash, display_name FROM users WHERE email = $1 LIMIT 1`,
    [email]
  );
  if (r.rowCount === 0) return res.status(401).json({ error: 'invalid_credentials' });

  const user = r.rows[0];
  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: 'invalid_credentials' });

  await query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [user.id]);

  const roles = await query(`SELECT role FROM user_roles WHERE user_id = $1`, [user.id]);
  const isAdmin = roles.rows.some((x) => x.role === 'admin');

  const token = signToken({ sub: user.id, email: user.email, isAdmin });
  res.json({
    token,
    user: { id: user.id, email: user.email, displayName: user.display_name, isAdmin },
  });
});

router.get('/me', requireAuth, async (req, res) => {
  const r = await query(
    `SELECT u.id, u.email, u.display_name,
            EXISTS(SELECT 1 FROM user_roles WHERE user_id=u.id AND role='admin') AS is_admin
     FROM users u WHERE u.id = $1`,
    [req.user.sub]
  );
  if (r.rowCount === 0) return res.status(404).json({ error: 'not_found' });
  const u = r.rows[0];
  res.json({ id: u.id, email: u.email, displayName: u.display_name, isAdmin: u.is_admin });
});

// /admin/setup - первичная установка администратора
const SetupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  displayName: z.string().min(1).max(100).optional(),
  setupSecret: z.string().min(1),
});

router.post('/setup-admin', async (req, res) => {
  const parsed = SetupSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_input' });
  const { email, password, displayName, setupSecret } = parsed.data;

  if (!process.env.ADMIN_SETUP_SECRET || setupSecret !== process.env.ADMIN_SETUP_SECRET) {
    return res.status(403).json({ error: 'invalid_setup_secret' });
  }

  const admins = await query(
    `SELECT count(*)::int AS c FROM user_roles WHERE role='admin'`
  );
  if (admins.rows[0].c > 0) {
    return res.status(409).json({ error: 'admin_already_exists' });
  }

  const hash = await bcrypt.hash(password, 12);
  const u = await query(
    `INSERT INTO users (email, password_hash, display_name) VALUES ($1,$2,$3)
     ON CONFLICT (email) DO UPDATE SET password_hash=EXCLUDED.password_hash
     RETURNING id, email`,
    [email, hash, displayName || null]
  );
  const userId = u.rows[0].id;
  await query(
    `INSERT INTO user_roles (user_id, role) VALUES ($1,'admin') ON CONFLICT DO NOTHING`,
    [userId]
  );
  await query(
    `INSERT INTO profiles (user_id, display_name) VALUES ($1,$2)
     ON CONFLICT (user_id) DO UPDATE SET display_name=EXCLUDED.display_name`,
    [userId, displayName || null]
  );
  res.json({ ok: true });
});

export default router;
