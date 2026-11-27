'use client';
import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Download, ShieldCheck } from 'lucide-react';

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

export default function CameraSection() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const photoUrlRef = useRef('');
  const mountedRef = useRef(true);
  const [starting, setStarting] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const [photoUrl, setPhotoUrl] = useState('');
  const [capturedAt, setCapturedAt] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      streamRef.current?.getTracks().forEach(track => track.stop());
      if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    };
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
    if (photoUrlRef.current) URL.revokeObjectURL(photoUrlRef.current);
    const url = URL.createObjectURL(photo);
    photoUrlRef.current = url;
    setPhotoUrl(url);
    setCapturedAt(new Date().toLocaleString('es-CO'));
    setError('');
  }

  return (
    <section className="camera-section" aria-labelledby="camera-title">
      <div className="camera-heading">
        <div>
          <div className="eyebrow">CAPTURA LOCAL</div>
          <h2 id="camera-title">Observa desde tu portátil<span>.</span></h2>
          <p>Usa la cámara de este dispositivo para tomar una foto del cultivo.</p>
        </div>
        <span className="camera-privacy"><ShieldCheck size={14}/>Solo en este navegador</span>
      </div>
      <div className="camera-layout">
        <div className="camera-preview">
          <video ref={videoRef} autoPlay muted playsInline aria-label="Vista previa de la cámara del portátil"/>
          {!streaming && <div className="camera-placeholder"><CameraOff size={28}/><span>La cámara está apagada</span></div>}
        </div>
        <div className="camera-controls">
          <div className="camera-actions">
            {!streaming
              ? <button className="button lime" onClick={startCamera} disabled={starting}>
                  <Camera size={17}/>{starting ? 'Solicitando permiso…' : 'Activar cámara'}
                </button>
              : <>
                  <button className="button lime" onClick={capturePhoto}><Camera size={17}/>Tomar foto</button>
                  <button className="button secondary" onClick={stopCamera}><CameraOff size={16}/>Apagar</button>
                </>}
            {photoUrl && <a className="button secondary" href={photoUrl} download="savia-captura.jpg"><Download size={16}/>Descargar foto</a>}
          </div>
          {error && <p className="camera-error" role="alert">{error}</p>}
          {photoUrl
            ? <div className="camera-captured"><img src={photoUrl} alt={`Captura tomada el ${capturedAt}`}/><span>Capturada {capturedAt}</span></div>
            : <p className="camera-note">Al activarla, tu navegador pedirá permiso. La imagen no se sube ni se analiza.</p>}
        </div>
      </div>
    </section>
  );
}
