import { useEffect, useRef, useState } from 'react';
import type { PhotoRecord } from '../lib/photo-dataset';
import { visionLabelName } from '../lib/vision-result';
import { loadPhotoImage } from '../lib/photo-image';

export default function VisionHeatmap({ photo }: { photo: PhotoRecord }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  const heatmap = photo.vision?.heatmap;
  const crop = photo.vision?.crop;
  useEffect(() => {
    let active = true;
    setError('');
    if (!heatmap || !crop) return;
    loadPhotoImage(photo.image).then(bitmap => {
      try {
        if (!active) return;
        const canvas = canvasRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) throw new Error('No se pudo dibujar el mapa Grad-CAM.');
        if (bitmap.width !== crop.sourceWidth || bitmap.height !== crop.sourceHeight) throw new Error('La fotografía no coincide con las dimensiones del recorte analizado.');
        canvas.width = Math.min(crop.width, 640);
        canvas.height = Math.max(1, Math.round(crop.height * canvas.width / crop.width));
        context.drawImage(bitmap.source, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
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
  }, [photo.image, heatmap, crop]);
  if (!heatmap) return <small>Resultado anterior sin Grad-CAM. Analiza de nuevo para generar el mapa.</small>;
  if (!crop) return <small>Mapa anterior sin recorte de planta. Analiza de nuevo para generar Grad-CAM solo sobre la planta detectada.</small>;
  return <figure className="vision-heatmap">
    <canvas ref={canvasRef} role="img" aria-label={`Planta recortada con Grad-CAM de ${visionLabelName(heatmap.classLabel)}`}/>
    <figcaption>Grad-CAM sobre la planta detectada · {visionLabelName(heatmap.classLabel)} · cuadrícula 7×7 interpolada</figcaption>
    <small>Recorte {crop.width}×{crop.height} px en ({crop.x}, {crop.y}); detección {(crop.score * 100).toFixed(1)} %. Se usa la planta de mayor puntuación. El cuadro puede incluir fondo o maceta; no es una segmentación por píxel.</small>
    <div className="heatmap-legend"><span>Baja contribución</span><i/><span>Alta contribución</span></div>
    {!heatmap.values.some(value => value > 0) && <small>Sin activación positiva para esta clase; el mapa no es informativo.</small>}
    <small>Explica la clasificación, no localiza lesiones ni confirma un diagnóstico.</small>
    {error && <p className="camera-error" role="alert">{error}</p>}
  </figure>;
}
