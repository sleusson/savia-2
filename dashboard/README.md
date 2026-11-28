# Tablero FitoLens | Código fuente

Esta carpeta contiene la aplicación React y Vite publicada como [FitoLens](https://sleusson.github.io/savia-2/), antes Savia IoT. Se mantienen URL, tópicos MQTT e identificadores de almacenamiento para preservar los datos existentes. El sitio compilado se encuentra en la raíz del repositorio (`index.html`, `assets/`, `brand/`, `models/`). La demo original recibe telemetría mediante MQTT en el navegador; una tarjeta separada consulta la API de solo lectura de AWS IoT Core → DynamoDB cuando se configura su URL.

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

El 27 de noviembre de 2026 la comprobación de tipos, 25 pruebas y la compilación de producción pasaron. Las imágenes de `public/brand/` también forman parte de la fuente. El encabezado y el logo FitoLens usan ilustraciones SVG originales; la planta del encabezado no es una captura ni un resultado de inferencia.

## Alcance

El historial del tablero original se conserva por navegador; no es una consulta a PostgreSQL. La tarjeta AWS consulta las últimas lecturas persistidas de ambos nodos, muestra mediciones y predicciones disponibles y no habilita controles remotos del nuevo dispositivo. Sin modelos o datos muestra su ausencia. Open-Meteo aporta estimaciones **exteriores** y pronósticos; nunca sustituye lecturas del DHT22. No se incluyen credenciales ni datos de un cultivo real.

La sección **Captura local** puede activar la cámara del dispositivo, con permiso explícito del navegador. Las capturas etiquetadas como **Se ve sana** o **Con síntomas visibles** y la última lectura de sensores se guardan en IndexedDB, localmente en ese navegador. Se pueden descargar, borrar y exportar juntas en un ZIP con CSV. No se envían al servidor ni se clasifican automáticamente; estas etiquetas visuales no son un diagnóstico. El acceso a cámara requiere `localhost` o HTTPS.

## Inferencia local

- **Imágenes:** pulsa **Analizar hoja** en una foto guardada. Se carga bajo demanda un Swin preentrenado de [gianlab](https://huggingface.co/gianlab/swin-tiny-patch4-window7-224-finetuned-plantdisease), revisión `40c6d98b4c29bb08f61776895ee0488d039988b0`, licencia Apache-2.0. Los pesos ONNX (aproximadamente 30 MiB), metadatos y licencia están en [public/models/plant-swin-40c6d98](public/models/plant-swin-40c6d98/). ONNX Runtime Web ejecuta el modelo en un Worker WASM local; solo descarga recursos del mismo sitio, no transmite fotos ni píxeles.
- **Salida:** tres clases y puntuaciones relativas entre 15 clases (10 de tomate, 3 de papa y 2 de pimiento). Una puntuación máxima menor de 0,7 se marca incierta; una clase principal distinta de tomate se señala explícitamente. Esto no detecta con fiabilidad imágenes fuera de distribución ni verifica enfermedades. La predicción, revisión y duración se conservan en IndexedDB y en columnas separadas del CSV, sin reemplazar la etiqueta humana.
- **Grad-CAM:** el archivo `plant-gradcam-int8.onnx` entrega logits y mapas de las 15 clases. La capa objetivo es `swin.layernorm`: sus 49 vectores normalizados pasan por promedio espacial y un clasificador lineal, por lo que el gradiente del logit respecto a cada vector es exactamente `W/49`. El exportador calcula `ReLU(sum_k(A_k * W_k/49))`; no usa un mapa decorativo ni atención como sustituto del gradiente. La cuantización aproxima numéricamente esta operación. El navegador selecciona el mapa de la clase principal, normaliza por su máximo e interpola la cuadrícula 7×7 sobre la foto original. Una salida nula se indica como no informativa. No localiza lesiones ni demuestra causalidad. Los resultados anteriores siguen siendo legibles y requieren reanálisis para obtener Grad-CAM; sus 49 valores y metadatos se exportan en `gradcam_json`.
- **Preprocesamiento:** RGB 224×224, normalización ImageNet y disposición CHW. El canvas usa escalado de alta calidad como aproximación al bicúbico original; puede producir diferencias. La exportación usa opset 17 y cuantización dinámica uint8 de MatMul/Gemm.
- **Sensores:** la tarjeta de anomalías usa una referencia estadística local de temperatura y humedad, **no un modelo preentrenado**. Confirma condiciones normales y calibra con al menos 60 lecturas distintas durante cinco minutos, de la sesión actual y los últimos 30 minutos. Se conserva en localStorage. Calcula Mahalanobis² con covarianza regularizada y umbral teórico χ²(2), 99 %. Pausa ante lecturas antiguas o inválidas; no controla actuadores ni infiere movimiento.

Se verificó Grad-CAM con una imagen de ejemplo del autor: la fórmula analítica y el gradiente real de PyTorch difirieron como máximo `1.64e-7`; el mapa ONNX cuantizado difirió como máximo `0.0282` en valores sin normalizar. El clasificador original conservó sus logits antes de cuantizar. El navegador de producción ejecutó el modelo en 232 ms, mostró 49 valores no uniformes, preservó la etiqueta humana y recuperó el mapa tras recargar. Se verificó el ZIP de la interfaz con `gradcam_json`. Con 61 lecturas sintéticas se comprobaron calibración ambiental, persistencia, detección de una lectura atípica y pausa sin datos recientes. Son comprobaciones de ejecución/conversión, **no métricas de precisión en FitoLens**. No hay matriz de confusión, evaluación del cultivo ni inferencia integrada a AWS o al ESP32.

### Ventilación experimental por visión

Después de **un análisis nuevo** y guardado correctamente, una clase principal de tomate distinta de `Tomato_healthy`, con puntuación ≥0,7, puede solicitar `ON` al simulador por tres minutos. Se reutilizan la orden con ID, `boot`, referencia de uptime, confirmación ACK y expiración del firmware; el panel no declara el ventilador encendido hasta recibir telemetría. Una clase saludable no envía `OFF` ni `AUTO`: deja intactos el estado y los controles ambientales.

Se bloquea la solicitud sin MQTT reciente (menos de 16 segundos), sin `simulation=true`, con sensores inválidos o con una orden pendiente. Si el ventilador ya está encendido, no se renueva el temporizador. No se reintenta al recargar, al recuperar la conexión ni al leer resultados guardados. La interfaz explica los bloqueos y el panel registra las solicitudes/ACK.

Usa [v4-sensors](../wokwi/v4-sensors/) en Wokwi, que declara `simulation=true`. La simulación pública antigua no incluye esa marca y **no habilita esta automatización**; sus controles manuales continúan funcionando. No se modifica el firmware ni se habilita AWS/hardware físico. El broker es público: la marca de simulación no autentica un dispositivo, por lo que no debe conectarse a equipos reales. Ventilar es una regla didáctica, no un tratamiento probado de enfermedades.

El recorrido imagen → orden → ACK se probó con **clasificaciones y MQTT simulados en el navegador**, sin publicar órdenes al broker real. Se comprobaron clase saludable, incertidumbre, dispositivo no simulado, orden pendiente, desconexión y ausencia de órdenes al recargar. La prueba en vivo con Wokwi v4 sigue pendiente.

Para reproducir la exportación, en un entorno Python separado:

```bash
pip install -r tools/model-requirements.txt
HF_HUB_DISABLE_IMPLICIT_TOKEN=1 python tools/export_vision_model.py \
  --output public/models/plant-swin-40c6d98 --scratch /ruta/temporal/vision-export
```

Conserva la licencia junto a los pesos al publicar. La conversión descarga únicamente la revisión indicada, sin código remoto del modelo. No es necesario instalar Python para usar la página.
