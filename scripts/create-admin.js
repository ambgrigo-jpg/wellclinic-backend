import 'dotenv/config';
import bcrypt from 'bcryptjs';
import readline from 'readline';
import { pool } from '../src/lib/db.js';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise((r) => rl.question(q, r));

(async () => {
  const email = (await ask('Email: ')).trim();
  const password = await ask('Password (min 8): ');
  const displayName = (await ask('Display name (optional): ')).trim();
  rl.close();

  if (!email || password.length < 8) {
    console.error('Invalid input');
    process.exit(1);
  }

  const hash = await bcrypt.hash(password, 12);
  const u = await pool.query(
    `INSERT INTO users (email, password_hash, display_name) VALUES ($1,$2,$3)
     ON CONFLICT (email) DO UPDATE SET password_hash=EXCLUDED.password_hash, display_name=EXCLUDED.display_name
     RETURNING id`,
    [email, hash, displayName || null]
  );
  const userId = u.rows[0].id;
  await pool.query(
    `INSERT INTO user_roles (user_id, role) VALUES ($1,'admin') ON CONFLICT DO NOTHING`,
    [userId]
  );
  await pool.query(
    `INSERT INTO profiles (user_id, display_name) VALUES ($1,$2)
     ON CONFLICT (user_id) DO UPDATE SET display_name=EXCLUDED.display_name`,
    [userId, displayName || null]
  );
  console.log(`✓ Admin создан: ${email} (id=${userId})`);
  await pool.end();
})();
