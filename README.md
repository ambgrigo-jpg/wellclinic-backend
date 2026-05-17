# WellClinic Backend

Self-hosted Node.js API + PostgreSQL, заменяет Lovable Cloud (Supabase) edge-функции для сайта stomwellclinic.ru.

## Стек
- Node.js 20+, Express, socket.io
- PostgreSQL 15+
- JWT-аутентификация, bcryptjs
- web-push, Resend
- PM2 для процесса, Nginx как reverse proxy

## Структура
```
backend/
├── src/
│   ├── index.js              # точка входа
│   ├── lib/db.js             # PG пул
│   ├── middleware/auth.js    # JWT
│   ├── routes/               # auth, appointments, stats, push
│   └── services/             # notify (TG+email), push
├── scripts/
│   ├── migrate.js            # применяет db/schema.sql
│   ├── import-data.js        # импорт данных из Lovable
│   └── create-admin.js       # CLI создание администратора
├── db/
│   ├── schema.sql            # схема (без RLS)
│   └── data_*.jsonl          # выгруженные данные
├── deploy/
│   ├── nginx-wellclinic.conf
│   └── wellclinic-backup.sh
├── ecosystem.config.cjs      # PM2
└── .env.example
```

## Установка на VPS — см. `DEPLOY.md`
