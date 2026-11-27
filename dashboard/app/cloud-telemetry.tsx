'use client';

import { useEffect, useState } from 'react';
import { parseCloudResponse, type CloudRecord } from '../lib/cloud-records';

const endpoint = import.meta.env.VITE_SAVIA_V4_API_URL?.trim() ?? '';

type CloudStatus = 'unconfigured' | 'loading' | 'ready' | 'empty' | 'error';

export default function CloudTelemetry() {
  const [status, setStatus] = useState<CloudStatus>(endpoint ? 'loading' : 'unconfigured');
  const [record, setRecord] = useState<CloudRecord | null>(null);
  const [vision, setVision] = useState<CloudRecord | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!endpoint) return;
    let active = true;
    let requesting = false;
    const controller = new AbortController();
    const refresh = async () => {
      if (requesting) return;
      requesting = true;
      try {
        const fetchDevice = async (deviceId: CloudRecord['deviceId']) => {
          const url = new URL(endpoint);
          url.searchParams.set('deviceId', deviceId);
          url.searchParams.set('limit', '1');
          const response = await fetch(url, { cache: 'no-store', signal: controller.signal });
          if (!response.ok) throw new Error(`AWS API returned HTTP ${response.status}`);
          return parseCloudResponse(await response.json(), deviceId);
        };
        const [records, images] = await Promise.all([
          fetchDevice('savia-v4-sensors'),
          fetchDevice('savia-v4-vision'),
        ]);
        if (!active) return;
        setRecord(records[0] ?? null);
        setVision(images[0] ?? null);
        setStatus(records.length || images.length ? 'ready' : 'empty');
        setError('');
      } catch (reason) {
        if (!active || controller.signal.aborted) return;
        setStatus('error');
        setError(reason instanceof Error ? reason.message : 'Unexpected AWS API error');
      } finally {
        requesting = false;
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 15000);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);

  return (
    <section className="cloud-telemetry" aria-live="polite">
      <div>
        <div className="eyebrow">PERSISTENCIA EN LA NUBE</div>
        <h2>AWS IoT Core <span>→</span> DynamoDB</h2>
        <p>Últimos registros guardados de sensores y visión; consulta cada 15 segundos.</p>
      </div>
      {status === 'unconfigured' && <p className="cloud-state">Configura VITE_SAVIA_V4_API_URL para activar esta sección.</p>}
      {status === 'loading' && <p className="cloud-state">Consultando la API de AWS…</p>}
      {status === 'empty' && <p className="cloud-state">La tabla aún no tiene lecturas del nodo.</p>}
      {status === 'error' && <p className="cloud-state error">No se pudo consultar AWS: {error}</p>}
      {record && (
        <dl className="cloud-values">
          <div><dt>Temperatura</dt><dd>{record.temperature == null ? '—' : `${record.temperature.toFixed(1)} °C`}</dd></div>
          <div><dt>Humedad</dt><dd>{record.humidity == null ? '—' : `${record.humidity.toFixed(1)} %`}</dd></div>
          <div><dt>Ventilación</dt><dd>{record.fan == null ? '—' : record.fan ? 'Encendida' : 'Apagada'}</dd></div>
          <div><dt>Aceleración (m/s²)</dt><dd>{record.mpuAvailable && record.acceleration
            ? `${record.acceleration.x.toFixed(2)}, ${record.acceleration.y.toFixed(2)}, ${record.acceleration.z.toFixed(2)}` : 'No disponible'}</dd></div>
          <div><dt>Giroscopio (rad/s)</dt><dd>{record.mpuAvailable && record.gyroscope
            ? `${record.gyroscope.x.toFixed(2)}, ${record.gyroscope.y.toFixed(2)}, ${record.gyroscope.z.toFixed(2)}` : 'No disponible'}</dd></div>
          <div><dt>Predicción ambiental</dt><dd>{formatPrediction(record.environmentPrediction)}</dd></div>
          <div><dt>Predicción de movimiento</dt><dd>{formatPrediction(record.movementPrediction)}</dd></div>
          <div><dt>Registrada</dt><dd>{new Date(record.timestamp).toLocaleString('es-CO', { timeZone: 'America/Bogota' })}</dd></div>
        </dl>
      )}
      {status === 'ready' && !record && <p className="cloud-state">Sin lecturas del nodo de sensores.</p>}
      {status === 'ready' && (
        <dl className="cloud-values">
          <div><dt>Clasificación de imagen</dt><dd>{vision?.classification ?? 'No disponible'}</dd></div>
          <div><dt>Confianza</dt><dd>{vision?.confidence == null ? '—' : `${(vision.confidence * 100).toFixed(1)} %`}</dd></div>
          <div><dt>Modelo de visión</dt><dd>{vision?.modelStatus ?? 'Sin registro'}</dd></div>
          <div><dt>Imagen registrada</dt><dd>{vision ? new Date(vision.timestamp).toLocaleString('es-CO', { timeZone: 'America/Bogota' }) : '—'}</dd></div>
        </dl>
      )}
      {status === 'ready' && <span className="cloud-badge">AWS conectado · {record?.simulation === false || vision?.simulation === false ? 'incluye datos físicos' : 'datos simulados'}</span>}
    </section>
  );
}

function formatPrediction(value: unknown): string {
  if (value == null) return 'No disponible';
  return typeof value === 'string' ? value : JSON.stringify(value);
}
