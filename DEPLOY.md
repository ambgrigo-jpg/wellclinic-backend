# WellClinic — деплой бэкенда на VPS (Ubuntu 22.04+)

Полностью автономный бэкенд на Node.js + PostgreSQL + PM2 + Nginx + Let's Encrypt.
Уведомления: **Email (Resend)** + **Push (браузерные)**. Без Telegram.

---

## 1. Подготовка сервера

```bash
ssh root@YOUR_SERVER_IP
apt update && apt upgrade -y
apt install -y curl git ufw nginx certbot python3-certbot-nginx build-essential
ufw allow OpenSSH && ufw allow 'Nginx Full' && ufw --force enable
```

## 2. PostgreSQL 15

```bash
apt install -y postgresql postgresql-contrib
sudo -u postgres psql <<SQL
CREATE USER wellclinic WITH PASSWORD 'СГЕНЕРИРОВАННЫЙ_ПАРОЛЬ';
CREATE DATABASE wellclinic OWNER wellclinic;
SQL
```

Сгенерировать пароль: `openssl rand -base64 24`

## 3. Node.js 20 LTS + PM2

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs
npm i -g pm2
pm2 startup systemd -u root --hp /root
```

## 4. Загрузка кода

Распакуйте `wellclinic-backend.zip` в `/opt/wellclinic-backend`:

```bash
mkdir -p /opt/wellclinic-backend
cd /opt/wellclinic-backend
# scp wellclinic-backend.zip root@YOUR_SERVER_IP:/opt/
unzip /opt/wellclinic-backend.zip -d /opt/
cd /opt/wellclinic-backend
npm install
```

## 5. Генерация VAPID ключей для Push

```bash
npx web-push generate-vapid-keys
```

Скопируйте `Public Key` и `Private Key` в `.env`.

## 6. Файл `.env`

```bash
cp .env.example .env
nano .env
```

Заполните **все** поля:

```env
NODE_ENV=production
PORT=3000
CORS_ORIGIN=https://stomwellclinic.ru
DATABASE_URL=postgresql://wellclinic:ПАРОЛЬ_ИЗ_П.2@127.0.0.1:5432/wellclinic

JWT_SECRET=...                # openssl rand -base64 48
JWT_EXPIRES_IN=8h

RESEND_API_KEY=re_xxx         # с resend.com
CLINIC_EMAIL=stom.step@mail.ru
EMAIL_FROM="WellClinic <noreply@stomwellclinic.ru>"

VAPID_PUBLIC_KEY=...          # из шага 5
VAPID_PRIVATE_KEY=...         # из шага 5
VAPID_SUBJECT=mailto:stom.step@mail.ru

ADMIN_SETUP_SECRET=...        # openssl rand -base64 32
```

## 7. Миграция схемы и импорт данных

```bash
npm run migrate         # создаст таблицы и триггеры
npm run import-data     # загрузит данные из db/*.jsonl
```

## 8. Создание администратора

```bash
npm run create-admin
# введите email и пароль интерактивно
```

## 9. Запуск через PM2

```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 status
pm2 logs wellclinic-backend --lines 50
```

Бэкенд слушает `127.0.0.1:3000`.

## 10. Nginx + SSL

Создайте `/etc/nginx/sites-available/stomwellclinic.ru`:

```nginx
server {
    listen 80;
    server_name stomwellclinic.ru www.stomwellclinic.ru api.stomwellclinic.ru;

    # Фронтенд (статика)
    root /var/www/stomwellclinic;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    # API + WebSocket
    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /socket.io/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
    }
}
```

Активируйте и получите SSL:

```bash
ln -s /etc/nginx/sites-available/stomwellclinic.ru /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
certbot --nginx -d stomwellclinic.ru -d www.stomwellclinic.ru
```

## 11. Деплой фронтенда

Соберите фронт локально (`npm run build`) и загрузите `dist/`:

```bash
scp -r dist/* root@YOUR_SERVER_IP:/var/www/stomwellclinic/
```

Перед сборкой замените все вызовы Supabase на новый API:
- `VITE_API_URL=https://stomwellclinic.ru/api`

## 12. Проверка

- Открыть https://stomwellclinic.ru — сайт работает
- Отправить тестовую заявку — должно прийти на email + push в админку
- `/admin/login` — войти администратором
- `pm2 logs` — без ошибок

## Обновление кода

```bash
cd /opt/wellclinic-backend
git pull          # или scp нового архива
npm install
pm2 restart wellclinic-backend
```

## Бэкап БД (cron)

```bash
crontab -e
# раз в сутки в 3:00
0 3 * * * pg_dump -U wellclinic wellclinic | gzip > /root/backup/wellclinic-$(date +\%F).sql.gz
```

---

**Готово!** Email и push уведомления настроены, Telegram удалён.
