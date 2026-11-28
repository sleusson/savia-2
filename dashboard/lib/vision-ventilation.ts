import { isFresh, type Reading } from './protocol.ts';
import { VISION_SCORE_THRESHOLD, type VisionResult } from './vision-result.ts';
import type { PlantHealth } from './plant-health.ts';

export function visionVentilationDecision(
  vision: VisionResult, reading: Reading | null,
  connection: { connected: boolean; lastLive: number; now: number; pending: boolean },
  health?: PlantHealth,
): { action: 'none' | 'blocked' | 'on'; message: string } {
  if (health?.status === 'aspecto-saludable' || health?.status === 'incierto') {
    return { action: 'none', message: 'Evaluación general saludable o incierta: no se solicita ventilación por visión. El control ambiental sigue intacto.' };
  }
  const prediction = vision.predictions[0];
  if (!prediction.label.startsWith('Tomato')) return { action: 'none', message: 'Clase ajena al Pimientos: no se envía ninguna orden.' };
  if (prediction.score < VISION_SCORE_THRESHOLD) return { action: 'none', message: 'Resultado incierto: no se envía ninguna orden.' };
  if (prediction.label === 'Tomato_healthy') return { action: 'none', message: 'Clase saludable: no se modifica la ventilación.' };
  if (connection.now < connection.lastLive || !isFresh(connection.connected, connection.lastLive, connection.now)) {
    return { action: 'blocked', message: 'Ventilación por visión bloqueada: falta una conexión reciente al simulador.' };
  }
  if (reading?.simulation !== true) return { action: 'blocked', message: 'Ventilación por visión bloqueada: se requiere telemetría Wokwi con simulation=true (v4-sensors).' };
  if (reading.temperature === null || reading.humidity === null) return { action: 'blocked', message: 'Ventilación por visión bloqueada: el sensor ambiental no tiene datos válidos.' };
  if (connection.pending) return { action: 'blocked', message: 'Ventilación por visión bloqueada: ya hay una orden pendiente. No se reintentará automáticamente.' };
  if (reading.fan) return { action: 'none', message: 'La ventilación ya está encendida: no se renueva el modo manual.' };
  return { action: 'on', message: 'Clase no saludable: ventilación solicitada por 3 minutos. Comprueba la confirmación del dispositivo en el panel.' };
}
