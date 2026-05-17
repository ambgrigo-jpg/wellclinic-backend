#!/usr/bin/env bash
# /usr/local/bin/wellclinic-backup.sh
# Ежедневный бэкап БД, хранение 14 дней
set -euo pipefail

BACKUP_DIR=/var/backups/wellclinic
mkdir -p "$BACKUP_DIR"
DATE=$(date +%F-%H%M)
FILE="$BACKUP_DIR/wellclinic_$DATE.sql.gz"

PGPASSWORD="${PGPASSWORD:-}" pg_dump -h 127.0.0.1 -U wellclinic wellclinic | gzip > "$FILE"
chmod 600 "$FILE"

# чистим старше 14 дней
find "$BACKUP_DIR" -name 'wellclinic_*.sql.gz' -mtime +14 -delete

echo "Backup OK: $FILE"
