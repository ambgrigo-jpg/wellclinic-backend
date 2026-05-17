import 'dotenv/config';
import express from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import { Server as IOServer } from 'socket.io';

import { pool } from './lib/db.js';
import { initWebPush } from './services/push.js';
import { verifyToken } from './middleware/auth.js';

import authRoutes from './routes/auth.js';
import appointmentsRoutes from './routes/appointments.js';
import statsRoutes from './routes/stats.js';
import pushRoutes from './routes/push.js';

const app = express();
const server = http.createServer(app);

const io = new IOServer(server, {
  cors: { origin: process.env.CORS_ORIGIN?.split(',') || '*' },
});
app.set('io', io);

io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('unauthorized'));
    const decoded = verifyToken(token);
    if (!decoded.isAdmin) return next(new Error('forbidden'));
    socket.data.user = decoded;
    next();
  } catch (e) {
    next(new Error('invalid_token'));
  }
});

io.on('connection', (socket) => {
  socket.join('admin');
});

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors({
  origin: process.env.CORS_ORIGIN?.split(',') || true,
  credentials: true,
}));
app.use(express.json({ limit: '128kb' }));

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);
app.use('/api/appointments', appointmentsRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/push', pushRoutes);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'server_error' });
});

const port = Number(process.env.PORT) || 3000;

(async () => {
  await pool.query('SELECT 1');
  initWebPush();
  server.listen(port, '127.0.0.1', () => {
    console.log(`WellClinic API listening on http://127.0.0.1:${port}`);
  });
})().catch((e) => {
  console.error('startup error', e);
  process.exit(1);
});
