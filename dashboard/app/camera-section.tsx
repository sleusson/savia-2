'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Download, ShieldCheck, Trash2 } from 'lucide-react';
import { deletePhoto, readPhotos, savePhoto, savePhotoPrediction } from '../lib/browser-records';
import { createPhotoDatasetArchive, PHOTO_LABELS, type PhotoLabel, type PhotoRecord } from '../lib/photo-dataset';
import type { Reading } from '../lib/protocol';
import { LocalVisionClassifier } from '../lib/local-vision';
import { visionLabelName, VISION_SOURCE, VISION_SCORE_THRESHOLD, type VisionResult } from '../lib/vision-result';
import VisionHeatmap from './vision-heatmap';

const labelNames: Record<PhotoLabel, string> = {
  sana: 'Se ve sana',
  'sintomas-visibles': 'Con síntomas visibles',
};

function cameraErrorMessage(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      return 'No se concedió permiso para usar la cámara. Revisa los permisos del navegador y vuelve a intentarlo.';
    }
    if (error.name === 'NotFoundError' || error.name === 'OverconstrainedError') {
      return 'No se encontró una cámara disponible en este dispositivo.';
    }
    if (error.name === 'NotReadableError') {
      return 'La cámara está ocupada por otra aplicación. Ciérrala e inténtalo de nuevo.';
    }
  }
  return 'No se pudo iniciar la cámara. Comprueba los permisos y vuelve a intentarlo.';
}

function localStorageError(error: unknown) {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'El almacenamiento del navegador está lleno. Exporta o elimina capturas para liberar espacio.';
  }
  return error instanceof Error ? error.message : 'No se pudo completar la operación local.';
}

export default function CameraSection({ reading, onPrediction }: { reading: Reading | null; onPrediction: (result: VisionResult) => string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const photoUrlRef = useRef('');
  const mountedRef = useRef(true);
  const classifierRef = useRef<LocalVisionClassifier | null>(null);
  const [starting, setStarting] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [photoUrl, setPhotoUrl] = useState('');
  const [capturedAt, setCapturedAt] = useState('');
  const [error, setError] = useState('');
  const [datasetError, setDatasetError] = useState('');
  const [photos, setPhotos] = useState<PhotoRecord[]>([]);
  const [datasetReady, setDatasetReady] = useState(false);
  const [selectedLabel, setSelectedLabel] = useState<PhotoLabel>('sana');
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [analysisNotice, setAnalysisNotice] = useState('');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      streamRef.current?.getTracks().forEach(track => track.stop());
      classifierRef.current?.dispose();
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    readPhotos()
      .then(items => { if (active) { setPhotos(items); setDatasetReady(true); } })
      .catch(loadError => { if (active) { setDatasetError(localStorageError(loadError)); setDatasetReady(true); } });
    return () => { active = false; };
  }, []);

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Este navegador no permite acceder a la cámara. Abre el dashboard en localhost o mediante HTTPS.');
      return;
    }
    setStarting(true);
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false,
      });
      if (!mountedRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      if (!videoRef.current) throw new Error('El reproductor de cámara no está disponible.');
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setStreaming(true);
    } catch (cameraError) {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      setStreaming(false);
      setError(cameraErrorMessage(cameraError));
    } finally {
      if (mountedRef.current) setStarting(false);
    }
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStreaming(false);
  }

  async function capturePhoto() {
    if (!datasetReady) {
      setDatasetError('Espera a que termine de cargar el almacenamiento local.');
      return;
    }
    if (photos.length >= 100) {
      setDatasetError('Se alcanzó el límite local de 100 fotos. Exporta y elimina capturas para continuar.');
      return;
    }
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setError('La vista previa aún no está lista. Espera un momento e inténtalo de nuevo.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) {
      setError('No se pudo preparar la imagen para la captura.');
      return;
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const photo = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    if (!photo) {
      setError('No se pudo generar la fotografía. Vuelve a intentarlo.');
      return;
    }
    const record: PhotoRecord = {
      id: crypto.randomUUID(),
      label: selectedLabel,
      capturedAt: Date.now(),
      image: photo,
      reading,
    };
    setSaving(true);
    setDatasetError('');
    try {
      await savePhoto(record);
      if (!mountedRef.current) return;
      setPhotos(current => [record, ...current]);
    } catch (saveError) {
      setDatasetError(localStorageError(saveError));
      return;
    } finally {
      if (mountedRef.current) setSaving(false);
    }
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    const url = URL.createObjectURL(photo);
    photoUrlRef.current = url;
    setPhotoUrl(url);
    setCapturedAt(new Date(record.capturedAt).toLocaleString('es-CO'));
    setError('');
  }

  async function exportDataset() {
    setExporting(true);
    setDatasetError('');
    try {
      const archive = await createPhotoDatasetArchive(photos);
      const buffer = new ArrayBuffer(archive.byteLength);
      new Uint8Array(buffer).set(archive);
      const url = URL.createObjectURL(new Blob([buffer], { type: 'application/zip' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'fitolens-dataset-etiquetado.zip';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (exportError) {
      setDatasetError(localStorageError(exportError));
    } finally {
      setExporting(false);
    }
  }

  function downloadPhoto(photo: PhotoRecord) {
    const url = URL.createObjectURL(photo.image);
    const link = document.createElement('a');
    link.href = url;
    link.download = `fitolens-${photo.label}-${new Date(photo.capturedAt).toISOString().slice(0, 10)}.jpg`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function removePhoto(photo: PhotoRecord) {
    setDatasetError('');
    try {
      await deletePhoto(photo.id);
      setPhotos(current => current.filter(item => item.id !== photo.id));
    } catch (deleteError) {
      setDatasetError(localStorageError(deleteError));
    }
  }

  async function analyzePhoto(photo: PhotoRecord) {
    setAnalyzingId(photo.id);
    setDatasetError('');
    setAnalysisNotice('');
    try {
      classifierRef.current ??= new LocalVisionClassifier();
      const vision = await classifierRef.current.analyze(photo.image);
      await savePhotoPrediction(photo.id, vision);
      if (mountedRef.current) {
        setPhotos(current => current.map(item => item.id === photo.id ? { ...item, vision } : item));
        setAnalysisNotice(onPrediction(vision));
      }
    } catch (analysisError) {
      if (mountedRef.current) setDatasetError(localStorageError(analysisError));
    } finally {
      if (mountedRef.current) setAnalyzingId(null);
    }
  }

  return (
    <section className="camera-section" aria-labelledby="camera-title">
      <div className="camera-heading">
        <div>
          <div className="eyebrow">CAPTURA LOCAL</div>
          <h2 id="camera-title">Observa desde tu portátil<span>.</span></h2>
          <p>Las fotos se guardan en este navegador junto con su etiqueta visual y la última lectura disponible.</p>
        </div>
        <span className="camera-privacy"><ShieldCheck size={14}/>Solo en este navegador</span>
      </div>
      <div className="camera-layout">
        <div className="camera-preview">
          <video ref={videoRef} autoPlay muted playsInline aria-label="Vista previa de la cámara del portátil"/>
          {!streaming && <div className="camera-placeholder"><CameraOff size={28}/><span>La cámara está apagada</span></div>}
        </div>
        <div className="camera-controls">
          <fieldset className="camera-labels" disabled={saving}>
            <legend>Etiqueta visual de esta captura</legend>
            {PHOTO_LABELS.map(label => (
              <label key={label}>
                <input type="radio" name="camera-label" value={label} checked={selectedLabel === label} onChange={() => setSelectedLabel(label)}/>
                {labelNames[label]}
              </label>
            ))}
          </fieldset>
          <div className="camera-actions">
            {!streaming
              ? <button className="button lime" onClick={startCamera} disabled={starting}>
                  <Camera size={17}/>{starting ? 'Solicitando permiso…' : 'Activar cámara'}
                </button>
              : <>
                  <button className="button lime" onClick={capturePhoto} disabled={!datasetReady || saving || photos.length >= 100}><Camera size={17}/>{saving ? 'Guardando…' : 'Capturar y guardar'}</button>
                  <button className="button secondary" onClick={stopCamera}><CameraOff size={16}/>Apagar</button>
                </>}
            {photoUrl && <a className="button secondary" href={photoUrl} download="fitolens-captura.jpg"><Download size={16}/>Descargar foto</a>}
          </div>
          {error && <p className="camera-error" role="alert">{error}</p>}
          {photoUrl
            ? <div className="camera-captured"><img src={photoUrl} alt={`Captura tomada el ${capturedAt}`}/><span>Capturada {capturedAt}</span></div>
            : <p className="camera-note">Al activarla, tu navegador pedirá permiso. La imagen no se sube ni se clasifica automáticamente.</p>}
        </div>
      </div>
      <div className="photo-dataset">
        <div className="photo-dataset-heading">
          <div><h3>Dataset local</h3><p>{photos.length} de 100 fotos guardadas en este navegador.</p></div>
          <button className="button secondary" onClick={exportDataset} disabled={!photos.length || exporting}>
            <Download size={16}/>{exporting ? 'Preparando…' : 'Exportar fotos y CSV'}
          </button>
        </div>
        {datasetError && <p className="camera-error" role="alert">{datasetError}</p>}
        {analysisNotice && <p className="camera-note vision-action" role="status">{analysisNotice}</p>}
        {analyzingId && <p className="camera-note" role="status">Analizando localmente. La primera vez se carga el modelo preentrenado; puede tardar hasta dos minutos. La foto no sale del navegador.</p>}
        {photos.length > 0
          ? <ul className="photo-list">{photos.map(photo => (
              <li key={photo.id}>
                <div><strong>{labelNames[photo.label]}</strong><span>{new Date(photo.capturedAt).toLocaleString('es-CO')}</span>
                  <small>{photo.reading
                    ? `Lectura #${photo.reading.seq} · ${photo.reading.temperature?.toFixed(1) ?? '—'} °C · ${photo.reading.humidity?.toFixed(1) ?? '—'} % HR`
                    : 'Sin lectura ambiental asociada'}</small>
                  {photo.vision && <div className="vision-result">
                    <strong>{photo.vision.predictions[0].score < VISION_SCORE_THRESHOLD ? 'Resultado incierto' : !photo.vision.predictions[0].label.startsWith('Tomato') ? 'Clase ajena al tomate' : 'Sugerencia del modelo'}</strong>
                    {photo.vision.predictions.map(prediction => <span key={prediction.label}>{visionLabelName(prediction.label)} · {(prediction.score * 100).toFixed(1)} %</span>)}
                    <small>Inferencia: {Math.round(photo.vision.inferenceMs)} ms · no cambia tu etiqueta manual</small>
                    <VisionHeatmap photo={photo}/>
                  </div>}
                </div>
                <button className="button secondary analyze-photo" disabled={analyzingId !== null} onClick={() => analyzePhoto(photo)}>{analyzingId === photo.id ? 'Analizando…' : 'Analizar hoja'}</button>
                <button className="icon-button" aria-label={`Descargar foto ${labelNames[photo.label]}`} onClick={() => downloadPhoto(photo)}><Download size={15}/></button>
                <button className="icon-button" disabled={analyzingId === photo.id} aria-label={`Eliminar foto ${labelNames[photo.label]}`} onClick={() => removePhoto(photo)}><Trash2 size={15}/></button>
              </li>
            ))}</ul>
          : <p className="camera-note">Aún no hay fotos. Cada captura requiere una etiqueta elegida por ti; no se envía al servidor.</p>}
        <small className="dataset-disclaimer">“Sana” y “síntomas visibles” son etiquetas visuales, no un diagnóstico. Revisa las fotos antes de usarlas para entrenar un modelo.</small>
        <small className="dataset-disclaimer">Regla experimental Wokwi: una nueva clase de tomate no saludable con puntuación ≥70 % solicita encender durante 3 minutos, solo con telemetría reciente y simulation=true. Una clase saludable, incierta o ajena al tomate no envía órdenes. No se reintenta al recargar ni se controla hardware físico. Ventilar no constituye un tratamiento de la enfermedad.</small>
        <small className="dataset-disclaimer">Visión: <a href={`https://huggingface.co/${VISION_SOURCE}`} target="_blank" rel="noreferrer">Swin preentrenado · Apache-2.0</a>. Muestra tres puntuaciones relativas del modelo, no probabilidades verificadas de enfermedad. Usa una hoja de tomate centrada y con buena luz; no detecta automáticamente imágenes ajenas a sus clases. No está validado para este cultivo ni sustituye una evaluación experta.</small>
      </div>
    </section>
  );
}
