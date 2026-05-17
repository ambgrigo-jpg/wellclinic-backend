import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../lib/db.js';
import { requireAdmin } from '../middleware/auth.js';
import { sendEmail } from '../services/notify.js';
import { sendPushToAll } from '../services/push.js';

const router = Router();

// Rate limit для публичной отправки заявки
const createLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  message: { error: 'too_many_requests' },
});

const CreateSchema = z.object({
  name: z.string().min(1).max(100),
  phone: z.string().min(10).max(30),
  service: z.string().max(200).optional().nullable(),
  doctor: z.string().max(100).optional().nullable(),
  appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  appointment_time: z.string().regex(/^\d{1,2}:\d{2}$/),
});

// PUBLIC: создать заявку
router.post('/', createLimiter, async (req, res) => {
  const parsed = CreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'invalid_input', details: parsed.error.flatten().fieldErrors });
  }
  const d = parsed.data;
  try {
    const r = await query(
      `INSERT INTO appointments (name, phone, service, doctor, appointment_date, appointment_time)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [d.name, d.phone, d.service || null, d.doctor || null, d.appointment_date, d.appointment_time]
    );
    const appt = r.rows[0];

    // Уведомления (не блокируем ответ)
    Promise.all([
      sendEmail(appt),
      sendPushToAll({
        title: '🔔 Новая запись!',
        body: `${appt.name} — ${appt.appointment_date} в ${appt.appointment_time}`,
        appointmentId: appt.id,
      }),
    ]).catch((e) => console.error('notify error', e));

    // Realtime
    req.app.get('io')?.to('admin').emit('appointment:new', appt);

    res.json({ success: true, appointment: appt });
  } catch (e) {
    console.error(e);
    res.status(400).json({ error: e.message || 'create_failed' });
  }
});

// ADMIN: список
router.get('/', requireAdmin, async (req, res) => {
  const r = await query(
    `SELECT * FROM appointments ORDER BY appointment_date DESC, appointment_time DESC LIMIT 1000`
  );
  res.json(r.rows);
});

// ADMIN: обновить
const UpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  phone: z.string().min(10).max(30).optional(),
  service: z.string().max(200).nullable().optional(),
  doctor: z.string().max(100).nullable().optional(),
  appointment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  appointment_time: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
  status: z.enum(['pending', 'confirmed', 'completed', 'cancelled']).optional(),
});

router.patch('/:id', requireAdmin, async (req, res) => {
  const parsed = UpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_input' });

  const fields = Object.entries(parsed.data).filter(([, v]) => v !== undefined);
  if (fields.length === 0) return res.json({ ok: true });

  const sets = fields.map(([k], i) => `${k} = $${i + 1}`).join(', ');
  const values = fields.map(([, v]) => v);
  values.push(req.params.id);

  const r = await query(
    `UPDATE appointments SET ${sets} WHERE id = $${values.length} RETURNING *`,
    values
  );
  if (r.rowCount === 0) return res.status(404).json({ error: 'not_found' });

  req.app.get('io')?.to('admin').emit('appointment:update', r.rows[0]);
  res.json(r.rows[0]);
});

// ADMIN: удалить
router.delete('/:id', requireAdmin, async (req, res) => {
  const r = await query(`DELETE FROM appointments WHERE id = $1 RETURNING id`, [req.params.id]);
  if (r.rowCount === 0) return res.status(404).json({ error: 'not_found' });
  req.app.get('io')?.to('admin').emit('appointment:delete', { id: req.params.id });
  res.json({ ok: true });
});

// ADMIN: создать вручную (без rate-limit, без даты-в-прошлом-проверки временно ослабляем — триггер всё равно валидирует только на >= CURRENT_DATE)
router.post('/admin', requireAdmin, async (req, res) => {
  const parsed = CreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_input' });
  const d = parsed.data;
  try {
    const r = await query(
      `INSERT INTO appointments (name, phone, service, doctor, appointment_date, appointment_time, status)
       VALUES ($1,$2,$3,$4,$5,$6,'confirmed') RETURNING *`,
      [d.name, d.phone, d.service || null, d.doctor || null, d.appointment_date, d.appointment_time]
    );
    req.app.get('io')?.to('admin').emit('appointment:new', r.rows[0]);
    res.json(r.rows[0]);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

export default router;
