import { useEffect, useMemo, useState } from 'react';
import type { PhotoRecord } from '../lib/photo-dataset';
import { evaluatePlantHealth, REFERENCE_CLASSES, REFERENCE_LABELS } from '../lib/plant-health-evaluation';
import { healthNames } from '../lib/plant-health';

function percent(value: number | null) {
  return value === null ? 'No disponible' : `${(value * 100).toFixed(1)} %`;
}

export function HealthReferenceReview({ photo, disabled, onReview }: {
  photo: PhotoRecord; disabled: boolean; onReview: (value: string) => void;
}) {
  const [imageUrl, setImageUrl] = useState('');
  const [imageError, setImageError] = useState('');
  useEffect(() => {
    setImageError('');
    try {
      const url = URL.createObjectURL(photo.image);
      setImageUrl(url);
      return () => URL.revokeObjectURL(url);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : 'No se pudo preparar la fotografía original.');
    }
  }, [photo.image]);
  return <details className="photo-reference-review">
    <summary>Revisar referencia de evaluación{photo.healthReference ? ' · revisada' : ' · pendiente'}</summary>
    <p>Examina la fotografía original sin copiar la sugerencia del modelo. Preferiblemente etiqueta antes de analizar. Es una referencia visual manual, no un diagnóstico.</p>
    {imageUrl && <img src={imageUrl} loading="lazy" alt="Fotografía original para revisión visual manual"
      onError={() => setImageError('No se pudo mostrar la fotografía original. No asignes una referencia sin revisarla.')}/>}
    <label className="photo-review">Referencia visual manual
      <select value={photo.healthReference?.label ?? ''} disabled={disabled || !!imageError} onChange={event => onReview(event.target.value)}>
        <option value="">Sin referencia (excluir)</option>
        {REFERENCE_LABELS.map(label => <option key={label} value={label}>{label === 'no-concluyente'
          ? 'Mixto o no concluyente (excluir)' : healthNames[label]}</option>)}
      </select>
    </label>
    {photo.healthReference && <small>Revisada {new Date(photo.healthReference.reviewedAt).toLocaleString('es-CO')}. La etiqueta del dataset y la predicción no se modifican.</small>}
    {imageError && <p className="camera-error" role="alert">{imageError}</p>}
  </details>;
}

export default function PlantHealthMetrics({ photos }: { photos: PhotoRecord[] }) {
  const evaluation = useMemo(() => {
    try { return { report: evaluatePlantHealth(photos), error: '' }; }
    catch (error) { return { report: null, error: error instanceof Error ? error.message : 'No se pudieron calcular las métricas.' }; }
  }, [photos]);
  const { report } = evaluation;
  if (!report) return <p className="camera-error" role="alert">No se pudieron calcular las métricas: {evaluation.error}</p>;
  const predictedLabels = [...REFERENCE_CLASSES, 'incierto'] as const;
  return <section className="health-evaluation" aria-labelledby="health-evaluation-title">
    <div className="eyebrow">EVALUACIÓN CON REFERENCIA MANUAL</div>
    <h3 id="health-evaluation-title">Métricas y matriz de confusión de CLIP</h3>
    <p>Concordancia con tu revisión visual independiente, no precisión agronómica validada. Las etiquetas «Se ve sana» y «Con síntomas visibles» del dataset no se usan como referencia automática.</p>
    <dl className="evaluation-values">
      <div><dt>Fotos evaluadas</dt><dd>{report.sampleCount}</dd></div>
      <div><dt>Exactitud total</dt><dd>{percent(report.accuracy)}</dd></div>
      <div><dt>Cobertura sin abstención</dt><dd>{percent(report.coverage)}</dd></div>
      <div><dt>Exactitud sin abstenciones</dt><dd>{percent(report.selectiveAccuracy)}</dd></div>
      <div><dt>Recall macro</dt><dd>{percent(report.balancedAccuracy)}</dd></div>
      <div><dt>F1 macro</dt><dd>{percent(report.macroF1)}</dd></div>
      <div><dt>F1 ponderado</dt><dd>{percent(report.weightedF1)}</dd></div>
      <div><dt>Resultados inciertos</dt><dd>{report.uncertainCount}</dd></div>
      <div><dt>Inferencia media de CLIP</dt><dd>{report.meanInferenceMs === null ? 'No disponible' : `${report.meanInferenceMs.toFixed(1)} ms`}</dd></div>
    </dl>
    <p>Excluidas: {report.excluded.unreviewed} sin referencia, {report.excluded.inconclusive} mixtas/no concluyentes y {report.excluded.withoutPrediction} con referencia pero sin análisis CLIP.</p>
    {!report.sampleCount ? <p role="status">Aún no hay pares evaluables. Revisa una referencia y analiza su fotografía para calcular métricas.</p> : <>
      <div className="evaluation-table-wrap" tabIndex={0} role="region" aria-label="Matriz de confusión CLIP">
        <table>
          <caption>Matriz de confusión: referencia manual en filas; predicción CLIP en columnas</caption>
          <thead><tr><th scope="col">Referencia / predicción</th>{predictedLabels.map(label => <th key={label} scope="col">{healthNames[label]}</th>)}</tr></thead>
          <tbody>{REFERENCE_CLASSES.map(actual => <tr key={actual}>
            <th scope="row">{healthNames[actual]}</th>
            {predictedLabels.map(predicted => <td key={predicted} className={actual === predicted ? 'evaluation-correct' : undefined}>{report.confusion[actual][predicted]}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <div className="evaluation-table-wrap" tabIndex={0} role="region" aria-label="Métricas por clase CLIP">
        <table>
          <caption>Métricas por clase respecto a la referencia visual manual</caption>
          <thead><tr><th scope="col">Clase</th><th scope="col">Precisión</th><th scope="col">Recall</th><th scope="col">F1</th><th scope="col">Soporte</th></tr></thead>
          <tbody>{report.perClass.map(row => <tr key={row.label}><th scope="row">{healthNames[row.label]}</th>
            <td>{percent(row.precision)}</td><td>{percent(row.recall)}</td><td>{percent(row.f1)}</td><td>{row.support}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </>}
    <small className="dataset-disclaimer">Clases representadas: {report.representedClasses}/3. Los promedios macro usan solo clases con referencias. Un denominador cero se muestra como «No disponible». «Incierto» cuenta como error en la exactitud total y como falso negativo de la clase de referencia; la exactitud sin abstenciones excluye esos casos y debe leerse junto a la cobertura. La cobertura usa las fotos evaluadas, no las excluidas. El tiempo no incluye descarga ni preprocesamiento.</small>
    <small className="dataset-disclaimer">Una muestra pequeña, fotos repetidas o etiquetas copiadas de la predicción sesgan los resultados. Enfermedad y deterioro pueden coexistir: usa «Mixto o no concluyente» si no puedes distinguirlos. No es una evaluación con diagnóstico experto ni un conjunto de prueba independiente. El ZIP incluye referencias y el informe evaluacion-modelo.json. Estas métricas no cambian el ventilador.</small>
  </section>;
}
