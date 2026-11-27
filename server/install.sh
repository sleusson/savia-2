#!/usr/bin/env bash
# Ejecutar como root en Ubuntu 24.04, con /etc/savia-iot.env ya configurado.
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo 'Ejecutar con sudo bash server/install.sh' >&2
  exit 1
fi
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
. /etc/os-release
if [[ $ID != ubuntu || $VERSION_ID != 24.04 ]]; then
  echo 'Esta instalacion requiere Ubuntu 24.04.' >&2
  exit 1
fi

# Leer como datos, sin ejecutar el contenido del archivo privado.
python3 - <<'PY'
from pathlib import Path
from urllib.parse import parse_qs, urlparse

values = {}
for line in Path('/etc/savia-iot.env').read_text().splitlines():
    if line.strip() and not line.lstrip().startswith('#'):
        key, value = line.split('=', 1)
        values[key] = value
expected = {'SAVIA_HOST': '127.0.0.1', 'SAVIA_PORT': '8000',
            'SAVIA_DB_KIND': 'postgres', 'SAVIA_DATA_DIR': '/var/lib/savia-iot'}
if any(values.get(key) != value for key, value in expected.items()):
    raise SystemExit('Revisar host, puerto, motor y directorio en /etc/savia-iot.env')
url = urlparse(values.get('SAVIA_DATABASE_URL', ''))
if (url.scheme != 'postgresql' or not url.hostname or not url.password
        or parse_qs(url.query).get('sslmode') != ['require']):
    raise SystemExit('Se requiere una URL PostgreSQL con sslmode=require en una sola linea')
if len(values.get('SAVIA_DEVICE_TOKEN', '')) < 32 or 'REEMPLAZAR' in str(values):
    raise SystemExit('Configurar un token privado de al menos 32 caracteres y reemplazar los marcadores')
PY
chown root:root /etc/savia-iot.env
chmod 600 /etc/savia-iot.env

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y python3 python3-venv nginx postgresql-client curl ca-certificates
if ! id savia >/dev/null 2>&1; then
  useradd --system --home /var/lib/savia-iot --shell /usr/sbin/nologin savia
fi
install -d -o root -g root -m 755 /opt/savia-iot /opt/savia-iot/server
install -d -o savia -g savia -m 750 /var/lib/savia-iot
for filename in app.py mqtt_bridge.py verify_deployment.py requirements.txt savia-iot.service savia-mqtt.service nginx.conf; do
  install -o root -g root -m 644 "$source_dir/$filename" "/opt/savia-iot/server/$filename"
done
python3 -m venv /opt/savia-iot/.venv
/opt/savia-iot/.venv/bin/pip install --disable-pip-version-check -r /opt/savia-iot/server/requirements.txt
install -o root -g root -m 644 "$source_dir/savia-iot.service" /etc/systemd/system/savia-iot.service
install -o root -g root -m 644 "$source_dir/savia-mqtt.service" /etc/systemd/system/savia-mqtt.service
install -o root -g root -m 644 "$source_dir/nginx.conf" /etc/nginx/sites-available/savia-iot
ln -sf /etc/nginx/sites-available/savia-iot /etc/nginx/sites-enabled/savia-iot
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl daemon-reload
systemctl enable savia-iot savia-mqtt nginx
systemctl restart savia-iot savia-mqtt nginx

for attempt in {1..30}; do
  if curl --fail --silent http://127.0.0.1/health >/dev/null; then
    /opt/savia-iot/.venv/bin/python /opt/savia-iot/server/verify_deployment.py --env-file /etc/savia-iot.env
    exit 0
  fi
  sleep 2
done
echo 'El servidor no respondio. Revisar journalctl -u savia-iot y journalctl -u savia-mqtt.' >&2
exit 1
