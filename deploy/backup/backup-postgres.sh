#!/bin/sh
# Daily PostgreSQL backup for Linux. Keeps the last 30 days.
# Schedule it (crontab -e as the backup user):   0 1 * * *  /opt/poms/backup-postgres.sh
# The password comes from ~/.pgpass (chmod 600), one line:  localhost:5432:poms:poms:THE-DB-PASSWORD
set -eu
BACKUP_DIR="${BACKUP_DIR:-/var/backups/poms}"
KEEP_DAYS="${KEEP_DAYS:-30}"
mkdir -p "$BACKUP_DIR"
FILE="$BACKUP_DIR/poms-$(date +%Y%m%d-%H%M).dump"
pg_dump --host localhost --username poms --format custom --file "$FILE" poms
find "$BACKUP_DIR" -name 'poms-*.dump' -mtime +"$KEEP_DAYS" -delete
echo "Backup written: $FILE"
