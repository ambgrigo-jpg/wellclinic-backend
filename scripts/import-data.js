import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool } from '../src/lib/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_DIR = path.join(__dirname, '..', 'db');

function readJsonl(file) {
  const p = path.join(DB_DIR, file);
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

async function importAppointments() {
  const rows = readJsonl('data_appointments.jsonl');
  // Отключаем валидационный триггер на время импорта (можем грузить прошлые даты)
  await pool.query(`ALTER TABLE appointments DISABLE TRIGGER appointments_validate`);
  for (const r of rows) {
    await pool.query(
      `INSERT INTO appointments (id, name, phone, service, doctor, appointment_date, appointment_time, status, reminder_sent, push_endpoint, push_p256dh, push_auth, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (id) DO NOTHING`,
      [r.id, r.name, r.phone, r.service, r.doctor, r.appointment_date, r.appointment_time,
       r.status, r.reminder_sent ?? false, r.push_endpoint, r.push_p256dh, r.push_auth,
       r.created_at, r.updated_at]
    );
  }
  await pool.query(`ALTER TABLE appointments ENABLE TRIGGER appointments_validate`);
  console.log(`✓ appointments: ${rows.length}`);
}

async function importVisitors() {
  const rows = readJsonl('data_visitors.jsonl');
  for (const r of rows) {
    await pool.query(
      `INSERT INTO visitors (id, visitor_hash, visit_count, first_visit, last_visit)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (visitor_hash) DO NOTHING`,
      [r.id, r.visitor_hash, r.visit_count, r.first_visit, r.last_visit]
    );
  }
  console.log(`✓ visitors: ${rows.length}`);
}

async function importSiteStats() {
  const rows = readJsonl('data_site_stats.jsonl');
  for (const r of rows) {
    await pool.query(
      `INSERT INTO site_stats (stat_key, stat_value, updated_at)
       VALUES ($1,$2,$3) ON CONFLICT (stat_key) DO UPDATE SET stat_value=EXCLUDED.stat_value`,
      [r.stat_key, r.stat_value, r.updated_at]
    );
  }
  console.log(`✓ site_stats: ${rows.length}`);
}

(async () => {
  await importAppointments();
  await importVisitors();
  await importSiteStats();
  console.log('✓ Импорт завершён. Пользователей переносим отдельно через npm run create-admin');
  await pool.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
