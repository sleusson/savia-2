'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Download, ShieldCheck, Trash2 } from 'lucide-react';
import { deletePhoto, readPhotos, savePhoto, savePhotoPrediction, savePhotoLabel, savePhotoHealth, savePhotoHealthReference, restorePhotoImage } from '../lib/browser-records';
import { createPhotoDatasetArchive, PHOTO_LABELS, type PhotoLabel, type PhotoRecord } from '../lib/photo-dataset';
import type { Reading } from '../lib/protocol';
import { LocalVisionClassifier } from '../lib/local-vision';
import { visionLabelName, VISION_SOURCE, VISION_SCORE_THRESHOLD, type VisionResult } from '../lib/vision-result';
import VisionHeatmap from './vision-heatmap';
import { AutomaticCaptureGate, MOTION_THRESHOLD, visualMotionScore } from '../lib/automatic-capture';
import { isRecentTemperatureReading, isRecentHumidityReading, type TemperatureAlert, type HumidityAlert } from '../lib/temperature-alert';
import { requireDetectedPlant, type PlantDetection } from '../lib/plant-detection';
import { healthNames, type PlantHealth } from '../lib/plant-health';
import { HealthReferenceSchema } from '../lib/plant-health-evaluation';
import PlantHealthMetrics, { HealthReferenceReview } from './plant-health-metrics';

const labelNames: Record<PhotoLabel, string> = {
  sana: 'Se ve sana',
  'sintomas-visibles': 'Con síntomas visibles',
  'sin-revisar': 'Sin revisar',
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
  if (error instanceof Error && error.message.includes('Error preparing Blob/File data')) {
    return 'El navegador no pudo guardar el archivo de la foto al actualizar el análisis o la revisión. La captura no se ha borrado. Exporta tus fotos antes de cambiar de navegador o borrar datos del sitio.';
  }
  return error instanceof Error ? error.message : 'No se pudo completar la operación local.';
}

export default function CameraSection({ reading, onPrediction, temperatureAlert, humidityAlert }: { reading: Reading | null; onPrediction: (result: VisionResult, health: PlantHealth) => string; temperatureAlert: TemperatureAlert | null; humidityAlert: HumidityAlert | null }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const photoUrlRef = useRef('');
  const mountedRef = useRef(true);
  const classifierRef = useRef<LocalVisionClassifier | null>(null);
  const detectorRef = useRef<LocalVisionClassifier | null>(null);
  const automaticRef = useRef(false);
  const operationRef = useRef(false);
  const autoProcessingRef = useRef(false);
  const captureGateRef = useRef(new AutomaticCaptureGate());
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
  const [metricsReady, setMetricsReady] = useState(false);
  const [reviewingReferenceId, setReviewingReferenceId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<PhotoLabel>('sana');
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [analysisNotice, setAnalysisNotice] = useState('');
  const [automatic, setAutomatic] = useState(false);
  const [observing, setObserving] = useState(false);
  const [autoNotice, setAutoNotice] = useState('');
  const latestRef = useRef({ reading, onPrediction, photos, temperatureAlert, humidityAlert });
  latestRef.current = { reading, onPrediction, photos, temperatureAlert, humidityAlert };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      automaticRef.current = false;
      streamRef.current?.getTracks().forEach(track => track.stop());
      classifierRef.current?.dispose();
      detectorRef.current?.dispose();
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    readPhotos()
      .then(items => { if (active) { setPhotos(items); setDatasetReady(true); setMetricsReady(true); } })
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
      stream.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
        if (mountedRef.current && streamRef.current === stream) {
          stopCamera();
          setError('La cámara dejó de transmitir. Vuelve a activarla para continuar.');
        }
      }, { once: true }));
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
    stopAutomatic();
    streamRef.current?.getTracks().forEach(track => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setStreaming(false);
  }

  function stopAutomatic() {
    automaticRef.current = false;
    captureGateRef.current.resetScene();
    detectorRef.current?.dispose();
    if (autoProcessingRef.current) classifierRef.current?.dispose();
    setAutomatic(false);
    setAutoNotice('Captura automática desactivada.');
  }

  function cameraFrame() {
    const video = videoRef.current;
    if (!video?.videoWidth || !video.videoHeight || video.readyState < 2) throw new Error('La vista previa aún no está lista. Espera un momento e inténtalo de nuevo.');
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('No se pudo preparar la imagen para la captura.');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
  }

  async function saveFrame(canvas: HTMLCanvasElement, details: Pick<PhotoRecord, 'label' | 'capturedAt' | 'reading' | 'capture'>, detector: PlantDetection, stream: MediaStream | null): Promise<PhotoRecord> {
    requireDetectedPlant(detector);
    if (!datasetReady) throw new Error('Espera a que termine de cargar el almacenamiento local.');
    if (latestRef.current.photos.length >= 100) throw new Error('Se alcanzó el límite local de 100 fotos. Exporta y elimina capturas para continuar.');
    setSaving(true);
    setDatasetError('');
    try {
      const photo = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      if (!photo) throw new Error('No se pudo generar la fotografía. Vuelve a intentarlo.');
      if (!mountedRef.current || !stream || streamRef.current !== stream || !stream.getVideoTracks().some(track => track.readyState === 'live') ||
          (details.capture && !automaticRef.current)) throw new Error('La captura fue interrumpida.');
      const record: PhotoRecord = { id: crypto.randomUUID(), image: photo, ...details, plantDetection: detector };
      await savePhoto(record);
      if (mountedRef.current) {
        setPhotos(current => [record, ...current]);
        if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
        const url = URL.createObjectURL(photo);
        photoUrlRef.current = url;
        setPhotoUrl(url);
        setCapturedAt(new Date(record.capturedAt).toLocaleString('es-CO'));
        setError('');
      }
      return record;
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }

  async function capturePhoto() {
    if (operationRef.current) { setDatasetError('Espera a que termine la operación de cámara actual.'); return; }
    operationRef.current = true;
    setObserving(true);
    setDatasetError('');
    try {
      const stream = streamRef.current;
      const frame = cameraFrame();
      const capturedAt = Date.now();
      const readingSnapshot = latestRef.current.reading;
      setAutoNotice('Comprobando que hay una planta en maceta antes de guardar la foto…');
      detectorRef.current ??= new LocalVisionClassifier();
      const detector = await detectorRef.current.detectPlants(frame);
      await saveFrame(frame, { label: selectedLabel, capturedAt, reading: readingSnapshot }, detector, stream);
      if (mountedRef.current) setAutoNotice('Foto manual guardada: planta en maceta detectada.');
    } catch (captureError) {
      if (mountedRef.current) {
        setDatasetError(localStorageError(captureError));
        setAutoNotice('No se guardó ninguna foto.');
      }
    } finally {
      operationRef.current = false;
      if (mountedRef.current) setObserving(false);
    }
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

  async function reviewHealthReference(photo: PhotoRecord, value: string) {
    if (operationRef.current) { setDatasetError('Espera a que termine la operación de cámara actual.'); return; }
    operationRef.current = true;
    setReviewingReferenceId(photo.id);
    setDatasetError('');
    try {
      const healthReference = value === '' ? undefined : HealthReferenceSchema.parse({
        label: value, reviewedAt: Date.now(), method: 'revision-visual-manual',
      });
      await savePhotoHealthReference(photo.id, healthReference);
      if (mountedRef.current) setPhotos(current => current.map(item => item.id === photo.id ? { ...item, healthReference } : item));
    } catch (reviewError) {
      if (mountedRef.current) setDatasetError(localStorageError(reviewError));
    } finally {
      operationRef.current = false;
      if (mountedRef.current) setReviewingReferenceId(null);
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
    if (operationRef.current) { setDatasetError('Espera a que termine la operación de cámara actual.'); return; }
    operationRef.current = true;
    try {
      await processPhoto(photo, () => mountedRef.current, !photo.capture || photo.capture.detector.plants.length > 0);
    } catch (analysisError) {
      if (mountedRef.current) setDatasetError(localStorageError(analysisError));
    } finally {
      operationRef.current = false;
    }
  }

  async function processPhoto(photo: PhotoRecord, active: () => boolean, allowVentilation: boolean) {
    setAnalyzingId(photo.id);
    setDatasetError('');
    setAnalysisNotice('');
    try {
      classifierRef.current ??= new LocalVisionClassifier();
      const health = await classifierRef.current.assessHealth(photo.image);
      if (!active()) return;
      await savePhotoHealth(photo.id, health);
      if (!active()) return;
      if (mountedRef.current) setPhotos(current => current.map(item => item.id === photo.id ? { ...item, health } : item));
      let detection = photo.plantDetection ?? photo.capture?.detector;
      if (!detection?.plants.length) {
        detectorRef.current ??= new LocalVisionClassifier();
        detection = await detectorRef.current.detectPhotoPlants(photo.image);
        if (!active()) return;
      }
      const vision = await classifierRef.current.analyze(photo.image, detection);
      if (!active()) return;
      await savePhotoPrediction(photo.id, vision);
      if (mountedRef.current) {
        setPhotos(current => current.map(item => item.id === photo.id ? { ...item, vision } : item));
        if (active()) setAnalysisNotice(!allowVentilation
          ? 'Captura histórica sin planta detectada: análisis orientativo, sin órdenes al ventilador.'
          : latestRef.current.onPrediction(vision, health));
      }
    } finally {
      if (mountedRef.current) setAnalyzingId(null);
    }
  }

  async function reviewPhoto(photo: PhotoRecord, label: PhotoLabel) {
    setDatasetError('');
    try {
      await savePhotoLabel(photo.id, label);
      if (mountedRef.current) setPhotos(current => current.map(item => item.id === photo.id ? { ...item, label } : item));
    } catch (reviewError) {
      if (mountedRef.current) setDatasetError(localStorageError(reviewError));
    }
  }

  async function restorePhoto(photo: PhotoRecord, file: File) {
    if (operationRef.current) { setDatasetError('Espera a que termine la operación de cámara actual.'); return; }
    if (!window.confirm('¿Esta copia es exactamente el JPEG original de esta foto? Se reemplazará la imagen guardada y se conservarán sus resultados, referencias y lecturas. Una foto diferente puede hacer que esos datos sean incorrectos.')) return;
    operationRef.current = true;
    setRestoringId(photo.id);
    setDatasetError('');
    setAnalysisNotice('');
    try {
      const image = await restorePhotoImage(photo.id, file);
      if (mountedRef.current) {
        setPhotos(current => current.map(item => item.id === photo.id ? { ...item, image } : item));
        setAnalysisNotice('Foto original restaurada. Puedes volver a analizarla.');
      }
    } catch (restoreError) {
      if (mountedRef.current) setDatasetError(localStorageError(restoreError));
    } finally {
      operationRef.current = false;
      if (mountedRef.current) setRestoringId(null);
    }
  }

  useEffect(() => {
    if (!automatic || !streaming) return;
    automaticRef.current = true;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previous: Uint8Array | null = null;
    const gate = captureGateRef.current;
    const sample = document.createElement('canvas');
    sample.width = 32;
    sample.height = 24;
    const sampleContext = sample.getContext('2d', { willReadFrequently: true });

    async function tick() {
      if (!active || !automaticRef.current) return;
      if (document.hidden || !videoRef.current || videoRef.current.readyState < 2 || operationRef.current) {
        previous = null;
        setAutoNotice(document.hidden ? 'Automático pausado: la pestaña está oculta.' : 'Esperando un fotograma disponible…');
        timer = setTimeout(tick, 2000);
        return;
      }
      operationRef.current = true;
      autoProcessingRef.current = true;
      setObserving(true);
      try {
        if (!sampleContext) throw new Error('No se pudo preparar la detección de movimiento.');
        const frame = cameraFrame();
        const stream = streamRef.current;
        const capturedAt = Date.now();
        const readingSnapshot = latestRef.current.reading;
        const temperatureAtFrame = latestRef.current.temperatureAlert;
        const humidityAtFrame = latestRef.current.humidityAlert;
        sampleContext.drawImage(frame, 0, 0, sample.width, sample.height);
        const rgba = sampleContext.getImageData(0, 0, sample.width, sample.height).data;
        const gray = new Uint8Array(sample.width * sample.height);
        for (let index = 0; index < gray.length; index++) {
          gray[index] = (77 * rgba[index * 4] + 150 * rgba[index * 4 + 1] + 29 * rgba[index * 4 + 2]) >> 8;
        }
        const motionScore = previous ? visualMotionScore(previous, gray) : 0;
        previous = gray;
        setAutoNotice('Detectando plantas localmente; la primera vez se descarga el detector (~9 MB).');
        detectorRef.current ??= new LocalVisionClassifier();
        const detector = await detectorRef.current.detectPlants(frame);
        const canAct = () => active && automaticRef.current && mountedRef.current && !document.hidden;
        if (!canAct()) return;
        const thermal = temperatureAtFrame && latestRef.current.temperatureAlert?.id === temperatureAtFrame.id &&
          isRecentTemperatureReading(temperatureAtFrame.reading, Date.now()) ? temperatureAtFrame : null;
        const moisture = humidityAtFrame && latestRef.current.humidityAlert?.id === humidityAtFrame.id &&
          isRecentHumidityReading(humidityAtFrame.reading, Date.now()) ? humidityAtFrame : null;
        const captureClock = performance.now();
        const trigger = gate.observe(detector.plants.length > 0, motionScore >= MOTION_THRESHOLD, captureClock, thermal, moisture);
        setAutoNotice(detector.plants.length
          ? `Planta en maceta detectada (${(detector.plants[0].score * 100).toFixed(1)} %). Máximo una foto cada 30 segundos.`
          : 'Sin planta en maceta detectada: no se toma ninguna foto, aunque haya movimiento o alerta de temperatura o humedad.');
        if (trigger) {
          setAutoNotice(`Captura automática por ${trigger}; guardando y analizando…`);
          const photo = await saveFrame(frame, {
            label: 'sin-revisar', capturedAt,
            reading: trigger.startsWith('temperatura-') && thermal ? thermal.reading
              : trigger.startsWith('humedad-') && moisture ? moisture.reading : readingSnapshot,
            capture: { trigger, motionScore, detector, ...(thermal ? { temperatureEventId: thermal.id } : {}), ...(moisture ? { humidityEventId: moisture.id } : {}) },
          }, detector, stream);
          gate.recordCapture(detector.plants.length > 0, captureClock, thermal, moisture);
          if (canAct()) await processPhoto(photo, canAct, detector.plants.length > 0);
          if (canAct()) {
            if (latestRef.current.photos.length >= 100) throw new Error('Se alcanzó el límite local de 100 fotos. Exporta y elimina capturas para continuar.');
            setAutoNotice(`Foto por ${trigger} guardada como «Sin revisar». Esperando el próximo evento; intervalo mínimo de 30 segundos.`);
          }
        }
      } catch (autoError) {
        if (active && automaticRef.current && mountedRef.current) {
          setDatasetError(localStorageError(autoError));
          stopAutomatic();
          setAutoNotice('Automático detenido por un error. Revisa el aviso antes de volver a activarlo.');
        }
      } finally {
        operationRef.current = false;
        autoProcessingRef.current = false;
        if (mountedRef.current) setObserving(false);
        if (active && automaticRef.current) timer = setTimeout(tick, 2000);
      }
    }
    void tick();
    return () => {
      active = false;
      automaticRef.current = false;
      clearTimeout(timer);
      detectorRef.current?.dispose();
      if (autoProcessingRef.current) classifierRef.current?.dispose();
    };
  }, [automatic, streaming]);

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
          <fieldset className="camera-labels" disabled={saving || automatic || observing}>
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
                  <button className="button lime" onClick={capturePhoto} disabled={automatic || observing || analyzingId !== null || restoringId !== null || !datasetReady || saving || photos.length >= 100}><Camera size={17}/>{saving ? 'Guardando…' : observing ? 'Comprobando planta…' : 'Capturar y guardar'}</button>
                  <button className="button secondary" onClick={stopCamera}><CameraOff size={16}/>Apagar</button>
                </>}
            {photoUrl && <a className="button secondary" href={photoUrl} download="fitolens-captura.jpg"><Download size={16}/>Descargar foto</a>}
          </div>
          <fieldset className="camera-labels">
            <legend>Captura y análisis automáticos</legend>
            <label>
              <input type="checkbox" checked={automatic}
                disabled={!automatic && (!streaming || !datasetReady || saving || observing || analyzingId !== null || restoringId !== null || photos.length >= 100)}
                onChange={event => {
                  if (!event.target.checked) { stopAutomatic(); return; }
                  if (operationRef.current) { setDatasetError('Espera a que termine la operación de cámara actual.'); return; }
                  setDatasetError('');
                  automaticRef.current = true;
                  setAutomatic(true);
                }}/>
              Captura automática solo con planta
            </label>
            <p className="camera-note">Todas las fotos, incluidas las manuales, requieren detectar una planta en maceta. Con planta presente, su aparición, movimiento, temperatura &lt;20 °C o &gt;60 °C, o humedad &lt;50 % o &gt;85 % pueden disparar una foto «Sin revisar» con análisis y Grad-CAM. Sin planta no se captura, pero sí se muestran las alertas. Máximo una automática cada 30 s y una por episodio de alerta; si ambas alertas coinciden, la misma foto cubre las dos. Se pausa al ocultar la pestaña y se detiene al apagar la cámara, ante un error o al llenar las 100 fotos.</p>
          </fieldset>
          {autoNotice && <p className="camera-note" role="status">{autoNotice}</p>}
          {(temperatureAlert || humidityAlert) && (!streaming || !automatic) && <p className="camera-error" role="status">Hay una alerta de temperatura o humedad. Para capturar y analizar una foto, activa la cámara, coloca una planta en maceta frente a ella y marca el modo automático. No se activa la webcam sin tu permiso.</p>}
          {error && <p className="camera-error" role="alert">{error}</p>}
          {photoUrl
            ? <div className="camera-captured"><img src={photoUrl} alt={`Captura tomada el ${capturedAt}`}/><span>Capturada {capturedAt}</span></div>
            : <p className="camera-note">Al activarla, tu navegador pedirá permiso. No se suben imágenes. El modo automático requiere marcar la casilla; no se activa al recargar.</p>}
        </div>
      </div>
      <div className="photo-dataset">
        <div className="photo-dataset-heading">
          <div><h3>Dataset local</h3><p>{photos.length} de 100 fotos guardadas en este navegador.</p></div>
          <button className="button secondary" onClick={exportDataset} disabled={!photos.length || exporting || reviewingReferenceId !== null || restoringId !== null}>
            <Download size={16}/>{exporting ? 'Preparando…' : 'Exportar fotos y CSV'}
          </button>
        </div>
        {datasetError && <p className="camera-error" role="alert">{datasetError}</p>}
        {analysisNotice && <p className="camera-note vision-action" role="status">{analysisNotice}</p>}
        {analyzingId && <p className="camera-note" role="status">Evaluando el estado visual y ejecutando Swin localmente. La primera vez se descarga CLIP (~85 MiB) además de Swin; puede tardar hasta dos minutos por modelo. La foto no sale del navegador.</p>}
        {photos.length > 0
          ? <ul className="photo-list">{photos.map(photo => (
              <li key={photo.id}>
                <div><strong>{labelNames[photo.label]}</strong><span>{new Date(photo.capturedAt).toLocaleString('es-CO')}</span>
                  {photo.capture && <small>Automática por {photo.capture.trigger} · {photo.capture.detector.plants.length ? 'planta en maceta detectada' : 'sin planta detectada'}</small>}
                  <label className="photo-review">Revisar etiqueta
                    <select value={photo.label} disabled={restoringId !== null} onChange={event => {
                      const label = PHOTO_LABELS.find(value => value === event.target.value);
                      if (label) void reviewPhoto(photo, label);
                    }}>
                      {PHOTO_LABELS.map(label => <option key={label} value={label}>{labelNames[label]}</option>)}
                    </select>
                  </label>
                  <HealthReferenceReview photo={photo}
                    disabled={automatic || observing || saving || analyzingId !== null || reviewingReferenceId !== null || restoringId !== null}
                    onReview={value => { void reviewHealthReference(photo, value); }}/>
                  <details>
                    <summary>Restaurar foto desde una copia</summary>
                    <small>Solo selecciona el JPEG original exacto de esta captura. Si eliges otra imagen, las lecturas y resultados guardados podrían no corresponder.</small>
                    <label className="photo-review">Copia JPEG original
                      <input type="file" accept="image/jpeg,.jpg,.jpeg" style={{ maxWidth: '100%' }} disabled={automatic || observing || saving || analyzingId !== null || reviewingReferenceId !== null || restoringId !== null}
                        onChange={event => {
                          const file = event.currentTarget.files?.[0];
                          event.currentTarget.value = '';
                          if (file) void restorePhoto(photo, file);
                        }}/>
                    </label>
                  </details>
                  <small>{photo.reading
                    ? `Lectura #${photo.reading.seq} · ${photo.reading.temperature?.toFixed(1) ?? '—'} °C · ${photo.reading.humidity?.toFixed(1) ?? '—'} % HR`
                    : 'Sin lectura ambiental asociada'}</small>
                  {photo.health && <div className="vision-result plant-health-result">
                    <strong>Evaluación visual general: {healthNames[photo.health.status]}</strong>
                    <small>CLIP preentrenado · prototipo experimental para imágenes de distintas plantas. No confirma salud, enfermedad ni causa del deterioro.</small>
                    {photo.health.candidates.filter(candidate => candidate.label !== 'fuera-de-alcance').map(candidate => (
                      <span key={candidate.label}>{healthNames[candidate.label]} · puntuación relativa {(candidate.score * 100).toFixed(1)} %</span>
                    ))}
                    <small>Evaluación: {Math.round(photo.health.inferenceMs)} ms. Enfermedad y deterioro pueden coexistir; si el modelo no los distingue, el resultado es incierto.</small>
                  </div>}
                  {photo.vision && <div className="vision-result">
                    <strong>Swin especializado: {photo.vision.predictions[0].score < VISION_SCORE_THRESHOLD ? 'Resultado incierto' : !photo.vision.predictions[0].label.startsWith('Tomato') ? 'Clase ajena al Pimientos' : 'Sugerencia del modelo'}</strong>
                    <small>Swin analiza el recorte de la planta detectada y conserva la foto original. Solo clases de Pimientos, papa y pimiento; no valida otras especies. Este Grad-CAM explica Swin, no la evaluación general de CLIP.</small>
                    {photo.vision.predictions.map(prediction => <span key={prediction.label}>{visionLabelName(prediction.label)} · {(prediction.score * 100).toFixed(1)} %</span>)}
                    <small>Inferencia: {Math.round(photo.vision.inferenceMs)} ms · no cambia tu etiqueta manual</small>
                    <VisionHeatmap photo={photo}/>
                  </div>}
                </div>
                <button className="button secondary analyze-photo" disabled={automatic || observing || saving || analyzingId !== null || reviewingReferenceId !== null || restoringId !== null} onClick={() => analyzePhoto(photo)}>{analyzingId === photo.id ? 'Analizando…' : 'Analizar hoja'}</button>
                <button className="icon-button" aria-label={`Descargar foto ${labelNames[photo.label]}`} onClick={() => downloadPhoto(photo)}><Download size={15}/></button>
                <button className="icon-button" disabled={analyzingId === photo.id || reviewingReferenceId === photo.id || restoringId === photo.id} aria-label={`Eliminar foto ${labelNames[photo.label]}`} onClick={() => removePhoto(photo)}><Trash2 size={15}/></button>
              </li>
            ))}</ul>
          : <p className="camera-note">Aún no hay fotos. Las automáticas quedan «Sin revisar»; puedes etiquetarlas después. No se envían al servidor.</p>}
        {metricsReady && <PlantHealthMetrics photos={photos}/>}
        <small className="dataset-disclaimer">“Sana” y “síntomas visibles” son etiquetas visuales, no un diagnóstico. Revisa las fotos antes de usarlas para entrenar un modelo.</small>
        <small className="dataset-disclaimer">Regla experimental Wokwi: solo una clase Swin de Pimientos no saludable con puntuación ≥70 % puede solicitar encender durante 3 minutos, con telemetría reciente y simulation=true. CLIP no amplía el control a otras especies: si su evaluación es saludable o incierta, no se solicita ventilación por visión. No se reintenta al recargar ni se controla hardware físico. Ventilar no constituye un tratamiento de la enfermedad.</small>
        <small className="dataset-disclaimer">Evaluación general: CLIP compara la imagen con descripciones de aspecto saludable, posibles enfermedades y deterioro. No está entrenado ni validado como diagnóstico universal de plantas. Se necesita evaluación con imágenes etiquetadas antes de atribuirle precisión.</small>
        <small className="dataset-disclaimer">Visión: <a href={`https://huggingface.co/${VISION_SOURCE}`} target="_blank" rel="noreferrer">Swin preentrenado · Apache-2.0</a>. Muestra tres puntuaciones relativas del modelo, no probabilidades verificadas de enfermedad. Usa una hoja de Pimientos centrada y con buena luz; no detecta automáticamente imágenes ajenas a sus clases. No está validado para este cultivo ni sustituye una evaluación experta.</small>
        <small className="dataset-disclaimer">Presencia: SSD-MobileNet preentrenado en COCO, categoría «planta en maceta», umbral 50 %. No identifica hojas sueltas, especies ni enfermedades de forma fiable. Movimiento significa cambio visual entre fotogramas, no lectura del MPU6050; mover la cámara también puede disparar una captura. Sin planta detectada no se guardan nuevas fotografías.</small>
      </div>
    </section>
  );
}
