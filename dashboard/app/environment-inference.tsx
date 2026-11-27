import { useEffect, useState } from 'react';
import { ANOMALY_THRESHOLD, EnvironmentModelSchema, inferEnvironment, trainEnvironmentModel, type EnvironmentModel } from '../lib/environment-model';
import type { Reading } from '../lib/protocol';

const STORAGE_KEY = 'savia-environment-model-v1';

export default function EnvironmentInference({ reading, readings, fresh }: { reading: Reading | null; readings: Reading[]; fresh: boolean }) {
  const [model, setModel] = useState<EnvironmentModel | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) setModel(EnvironmentModelSchema.parse(JSON.parse(stored)));
    } catch (reason) {
      setError(`No se pudo recuperar la calibración local: ${reason instanceof Error ? reason.message : 'error de almacenamiento'}`);
    }
  }, []);

  const samples = readings.filter(sample => sample.boot === reading?.boot && sample.ts >= (reading?.ts ?? 0) - 30 * 60000
    && sample.ts <= (reading?.ts ?? 0) && sample.temperature !== null && sample.humidity !== null);
  const prediction = model && reading && fresh && reading.temperature !== null && reading.humidity !== null ? inferEnvironment(model, reading) : null;

  function calibrate() {
    setError('');
    try {
      if (!confirmed || !fresh) throw new Error('Confirma las lecturas normales y espera una conexión activa para calibrar.');
      const next = trainEnvironmentModel(samples, Date.now());
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setModel(next);
      setConfirmed(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo guardar la calibración local.');
    }
  }

  function clearModel() {
    try {
      localStorage.removeItem(STORAGE_KEY);
      setModel(null);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo eliminar la calibración.');
    }
  }

  return <section className="environment-inference" aria-labelledby="environment-model-title">
    <div className="eyebrow">MODELO ESTADÍSTICO LOCAL</div>
    <h3 id="environment-model-title">Anomalías de temperatura y humedad</h3>
    <p>No es un modelo preentrenado: aprende una referencia de lecturas que confirmas como normales. No controla la ventilación ni diagnostica el cultivo.</p>
    <div className={`environment-result ${prediction?.anomalous ? 'atypical' : ''}`} role="status">
      {!model ? 'Sin calibración: aún no se realizan inferencias.' : !fresh ? 'Sin lectura reciente: inferencia pausada.' : !prediction ? 'Sensor sin datos válidos: no se realiza inferencia.' : prediction.anomalous ? 'Lectura atípica respecto a la referencia aprendida.' : 'Lectura compatible con la referencia aprendida.'}
      {prediction && <small>Distancia de Mahalanobis²: {prediction.score.toFixed(2)} · referencia teórica χ²(2), 99 %: {ANOMALY_THRESHOLD.toFixed(2)}. No es una probabilidad de enfermedad.</small>}
    </div>
    {model && <p className="environment-baseline">Referencia: {model.sampleCount} lecturas · {model.temperatureMean.toFixed(1)} °C / {model.humidityMean.toFixed(1)} % HR · calibrada {new Date(model.trainedAt).toLocaleString('es-CO')}</p>}
    <label className="environment-confirm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}/>He revisado las {samples.length} lecturas válidas de los últimos 30 minutos de esta sesión y confirmo que representan condiciones normales.</label>
    <div className="camera-actions">
      <button className="button secondary" onClick={calibrate} disabled={!confirmed || !fresh || samples.length < 60}>{model ? 'Recalibrar referencia' : 'Calibrar referencia'}</button>
      {model && <button className="button secondary" onClick={clearModel}>Eliminar calibración</button>}
    </div>
    <small className="dataset-disclaimer">Requiere al menos 60 lecturas y cinco minutos. La referencia permanece en este navegador. La hipótesis gaussiana y el umbral deben evaluarse con datos independientes; no se han medido precisión ni falsos positivos para este invernadero.</small>
    {error && <p className="camera-error" role="alert">{error}</p>}
  </section>;
}
