# Tablero Savia IoT | Código fuente

Esta carpeta contiene la aplicación React y Vite publicada como [Savia IoT](https://sleusson.github.io/savia-2/). El sitio compilado se encuentra en la raíz del repositorio (`index.html`, `assets/`, `brand/`). La demo original recibe telemetría mediante MQTT en el navegador; una tarjeta separada consulta la API de solo lectura de AWS IoT Core → DynamoDB cuando se configura su URL.

## Ejecutar y comprobar

Se requiere Node.js 22.13 o posterior. Desde esta carpeta:

```bash
npm ci
npm run check
npm test
npm run dev
```

La dirección local aparece en la terminal. Para compilar la publicación: `npm run build`. Los archivos quedan en `dashboard/dist/`, que no se sube a GitHub. Para actualizar GitHub Pages, copiar **el contenido** de `dashboard/dist/` a la raíz del repositorio y revisar los cambios antes de publicarlos.

Después de desplegar AWS, copia `dashboard/.env.example` a `dashboard/.env.local`, asigna la URL `QueryUrl` devuelta por `aws/deploy_v4.py` a `VITE_SAVIA_V4_API_URL` y vuelve a compilar. La API es pública: CORS solo limita el acceso desde navegadores, no desde otros clientes. Está destinada a telemetría simulada, no a datos sensibles.

El 27 de noviembre de 2026 la comprobación de tipos, 17 pruebas y la compilación de producción pasaron. Las imágenes de `public/brand/` también forman parte de la fuente.

## Alcance

El historial del tablero original se conserva por navegador; no es una consulta a PostgreSQL. La tarjeta AWS consulta las últimas lecturas persistidas de ambos nodos, muestra mediciones y predicciones disponibles y no habilita controles remotos del nuevo dispositivo. Sin modelos o datos muestra su ausencia. Open-Meteo aporta estimaciones **exteriores** y pronósticos; nunca sustituye lecturas del DHT22. No se incluyen credenciales ni datos de un cultivo real.

La sección **Captura local** puede activar la cámara del dispositivo, con permiso explícito del navegador. Las capturas etiquetadas como **Se ve sana** o **Con síntomas visibles** y la última lectura de sensores se guardan en IndexedDB, localmente en ese navegador. Se pueden descargar, borrar y exportar juntas en un ZIP con CSV. No se envían al servidor ni se clasifican automáticamente; estas etiquetas visuales no son un diagnóstico. El acceso a cámara requiere `localhost` o HTTPS.
