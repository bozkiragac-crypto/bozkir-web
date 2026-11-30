#!/usr/bin/env bash
# Bozkır Ağaç — WAL arşivi budama.
# Yerel yedek politikası backup-cron.sh içinde 14 gün olduğu için ondan eski
# WAL segmentlerinin geri yükleme değeri yoktur; hacim gereksiz büyür.
# Cron: deploy/crontab.example (gece yedeğinin hemen sonrası).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RETENTION_DAYS="${WAL_RETENTION_DAYS:-14}"
DB_CONTAINER="${DB_CONTAINER:-bozkir-next-db-1}"
WAL_DIR="${WAL_DIR:-/wal-archive}"
POSTGRES_USER="${POSTGRES_USER:-bozkir}"
POSTGRES_DB="${POSTGRES_DB:-bozkir}"

if (( RETENTION_DAYS < 14 )); then
  echo "HATA: WAL retention 14 günden kısa olamaz (PITR güvenliği)." >&2
  exit 1
fi

if ! docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null | grep -q true; then
  echo "HATA: $DB_CONTAINER çalışmıyor; WAL budaması atlandı." >&2
  exit 1
fi

# Aktif segmenti arşive yazdır; böylece "son 14 gün" kesintisiz kalır.
docker exec "$DB_CONTAINER" \
  psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc 'select pg_switch_wal()' >/dev/null

removed="$(docker exec "$DB_CONTAINER" sh -c \
  "find '$WAL_DIR' -maxdepth 1 -type f -mtime +'$RETENTION_DAYS' -delete -print | wc -l")"

echo "=== $(date -Iseconds) WAL budama: ${removed//[[:space:]]/} dosya silindi (>$RETENTION_DAYS gün) ==="
