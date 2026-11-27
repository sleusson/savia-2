import { Activity, CircleAlert } from 'lucide-react';
import type { Reading } from '../lib/protocol';

function vectorText(vector: Reading['acceleration']) {
  if (!vector) return '—';
  return `${vector.x.toFixed(2)} · ${vector.y.toFixed(2)} · ${vector.z.toFixed(2)}`;
}

export default function MotionTelemetry({ reading }: { reading: Reading | null }) {
  const available = reading?.mpuAvailable === true;
  const hasVectors = Boolean(reading?.acceleration && reading.gyroscope);

  return (
    <article className="motion-card" aria-live="polite">
      <div className="motion-heading">
        <span className="motion-icon"><Activity size={19}/></span>
        <div>
          <div className="eyebrow">MOVIMIENTO</div>
          <h3>Sensor MPU6050</h3>
        </div>
        <span className={`motion-status ${hasVectors ? 'available' : ''}`}>
          {hasVectors ? 'Recibiendo datos' : 'Sin datos de movimiento'}
        </span>
      </div>
      {hasVectors
        ? <dl className="motion-values">
            <div><dt>Aceleración · X / Y / Z</dt><dd>{vectorText(reading?.acceleration)} <small>m/s²</small></dd></div>
            <div><dt>Giroscopio · X / Y / Z</dt><dd>{vectorText(reading?.gyroscope)} <small>rad/s</small></dd></div>
          </dl>
        : <p className="motion-message">
            <CircleAlert size={15}/>
            {available
              ? 'El MPU6050 está conectado; esperando su primera muestra.'
              : reading
                ? 'Este nodo no reporta MPU6050. Ejecuta la simulación v4-sensors de Wokwi.'
                : 'Inicia la simulación v4-sensors de Wokwi para ver aceleración y giro.'}
          </p>}
      {reading && <small className="motion-sequence">Lectura #{reading.seq} · sesión {reading.boot}</small>}
    </article>
  );
}
