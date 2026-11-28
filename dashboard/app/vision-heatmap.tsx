import { useEffect, useRef, useState } from 'react';
import type { PhotoRecord } from '../lib/photo-dataset';
import { visionLabelName } from '../lib/vision-result';

export default function VisionHeatmap({ photo }: { photo: PhotoRecord }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const heatmap = photo.vision?.heatmap;
  useEffect(() => {
    let active = true;
    setError('');
    if (!heatmap) return;
    createImageBitmap(photo.image).then(bitmap => {
      try {
        if (!active) return;
        const canvas = canvasRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) throw new Error('No se pudo dibujar el mapa Grad-CAM.');
        canvas.width = Math.min(bitmap.width, 640);
        canvas.height = Math.max(1, Math.round(bitmap.height * canvas.width / bitmap.width));
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        if (!heatmap.values.some(value => value > 0)) return;
        const overlay = document.createElement('canvas');
        overlay.width = overlay.height = 7;
        const overlayContext = overlay.getContext('2d');
        if (!overlayContext) throw new Error('No se pudo preparar la superposición Grad-CAM.');
        const colors = overlayContext.createImageData(7, 7);
        heatmap.values.forEach((value, index) => {
          colors.data.set([255 * value, 255 * (1 - Math.abs(2 * value - 1)), 255 * (1 - value), 145], index * 4);
        });
        overlayContext.putImageData(colors, 0, 0);
        context.imageSmoothingEnabled = true;
        context.drawImage(overlay, 0, 0, canvas.width, canvas.height);
      } finally { bitmap.close(); }
    }).catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'No se pudo mostrar Grad-CAM.'); });
    return () => { active = false; };
  }, [photo.image, heatmap]);
  if (!heatmap) return <small>Resultado anterior sin Grad-CAM. Analiza de nuevo para generar el mapa.</small>;
  return <figure className="vision-heatmap">
    <canvas ref={canvasRef} role="img" aria-label={`Foto con Grad-CAM de ${visionLabelName(heatmap.classLabel)}`}/>
    <figcaption>Grad-CAM · {visionLabelName(heatmap.classLabel)} · cuadrícula 7×7 interpolada</figcaption>
    <div className="heatmap-legend"><span>Baja contribución</span><i/><span>Alta contribución</span></div>
    {!heatmap.values.some(value => value > 0) && <small>Sin activación positiva para esta clase; el mapa no es informativo.</small>}
    <small>Explica la clasificación, no localiza lesiones ni confirma un diagnóstico.</small>
    {error && <p className="camera-error" role="alert">{error}</p>}
  </figure>;
}
