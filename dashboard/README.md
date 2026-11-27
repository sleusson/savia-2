# Tablero Savia IoT | Código fuente

Esta carpeta contiene la aplicación React y Vite publicada como [Savia IoT](https://sleusson.github.io/savia-2/). El sitio compilado se encuentra en la raíz del repositorio (`index.html`, `assets/`, `brand/`, `models/`). La demo original recibe telemetría mediante MQTT en el navegador; una tarjeta separada consulta la API de solo lectura de AWS IoT Core → DynamoDB cuando se configura su URL.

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

El 27 de noviembre de 2026 la comprobación de tipos, 22 pruebas y la compilación de producción pasaron. Las imágenes de `public/brand/` también forman parte de la fuente.

## Alcance

El historial del tablero original se conserva por navegador; no es una consulta a PostgreSQL. La tarjeta AWS consulta las últimas lecturas persistidas de ambos nodos, muestra mediciones y predicciones disponibles y no habilita controles remotos del nuevo dispositivo. Sin modelos o datos muestra su ausencia. Open-Meteo aporta estimaciones **exteriores** y pronósticos; nunca sustituye lecturas del DHT22. No se incluyen credenciales ni datos de un cultivo real.

La sección **Captura local** puede activar la cámara del dispositivo, con permiso explícito del navegador. Las capturas etiquetadas como **Se ve sana** o **Con síntomas visibles** y la última lectura de sensores se guardan en IndexedDB, localmente en ese navegador. Se pueden descargar, borrar y exportar juntas en un ZIP con CSV. No se envían al servidor ni se clasifican automáticamente; estas etiquetas visuales no son un diagnóstico. El acceso a cámara requiere `localhost` o HTTPS.

## Inferencia local

- **Imágenes:** pulsa **Analizar hoja** en una foto guardada. Se carga bajo demanda un Swin preentrenado de [gianlab](https://huggingface.co/gianlab/swin-tiny-patch4-window7-224-finetuned-plantdisease), revisión `40c6d98b4c29bb08f61776895ee0488d039988b0`, licencia Apache-2.0. Los pesos ONNX (aproximadamente 30 MiB), metadatos y licencia están en [public/models/plant-swin-40c6d98](public/models/plant-swin-40c6d98/). ONNX Runtime Web ejecuta el modelo en un Worker WASM local; solo descarga recursos del mismo sitio, no transmite fotos ni píxeles.
- **Salida:** tres clases y puntuaciones relativas entre 15 clases (10 de tomate, 3 de papa y 2 de pimiento). Una puntuación máxima menor de 0,7 se marca incierta; una clase principal distinta de tomate se señala explícitamente. Esto no detecta con fiabilidad imágenes fuera de distribución ni verifica enfermedades. La predicción, revisión y duración se conservan en IndexedDB y en columnas separadas del CSV, sin reemplazar la etiqueta humana.
- **Preprocesamiento:** RGB 224×224, normalización ImageNet y disposición CHW. El canvas usa escalado de alta calidad como aproximación al bicúbico original; puede producir diferencias. La exportación usa opset 17 y cuantización dinámica uint8 de MatMul/Gemm.
- **Sensores:** la tarjeta de anomalías usa una referencia estadística local de temperatura y humedad, **no un modelo preentrenado**. Confirma condiciones normales y calibra con al menos 60 lecturas distintas durante cinco minutos, de la sesión actual y los últimos 30 minutos. Se conserva en localStorage. Calcula Mahalanobis² con covarianza regularizada y umbral teórico χ²(2), 99 %. Pausa ante lecturas antiguas o inválidas; no controla actuadores ni infiere movimiento.

Se verificó una inferencia real en el navegador de producción y su persistencia tras recargar: 236 ms de ejecución, sin contar descarga/inicialización. Se comprobó también el ZIP generado desde la interfaz, con etiqueta manual y las tres predicciones separadas. Con 61 lecturas sintéticas se verificaron calibración, persistencia, detección de una lectura atípica y pausa sin datos recientes. En una imagen de ejemplo del autor, el modelo original y el ONNX conservaron las tres primeras clases; la diferencia máxima de logits fue 0,320. Son comprobaciones de ejecución/conversión, **no métricas de precisión en Savia**. No hay matriz de confusión, evaluación del cultivo ni inferencia integrada a AWS o al ESP32.

Para reproducir la exportación, en un entorno Python separado:

```bash
pip install -r tools/model-requirements.txt
HF_HUB_DISABLE_IMPLICIT_TOKEN=1 python tools/export_vision_model.py \
  --output public/models/plant-swin-40c6d98 --scratch /ruta/temporal/vision-export
```

Conserva la licencia junto a los pesos al publicar. La conversión descarga únicamente la revisión indicada, sin código remoto del modelo. No es necesario instalar Python para usar la página.
