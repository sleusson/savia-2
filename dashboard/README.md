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

La comprobación de tipos, 53 pruebas y la compilación de producción cubren capturas condicionadas a planta, alertas ambientales, el prototipo de evaluación visual general, sus métricas con referencia manual y el recorte de planta para Swin/Grad-CAM. Las imágenes de `public/brand/` también forman parte de la fuente. El encabezado y el logo FitoLens usan ilustraciones SVG originales; la planta del encabezado no es una captura ni un resultado de inferencia.

## Alcance

El historial del tablero original se conserva por navegador; no es una consulta a PostgreSQL. La tarjeta AWS consulta las últimas lecturas persistidas de ambos nodos, muestra mediciones y predicciones disponibles y no habilita controles remotos del nuevo dispositivo. Sin modelos o datos muestra su ausencia. Open-Meteo aporta estimaciones **exteriores** y pronósticos; nunca sustituye lecturas del DHT22. No se incluyen credenciales ni datos de un cultivo real.

La sección **Captura local** puede activar la cámara del dispositivo, con permiso explícito del navegador. Las capturas y la última lectura de sensores se guardan en IndexedDB, localmente en ese navegador. Se pueden descargar, borrar, revisar su etiqueta y exportar juntas en un ZIP con CSV. Las etiquetas **Se ve sana**, **Con síntomas visibles** y **Sin revisar** no son diagnósticos. El acceso a cámara requiere `localhost` o HTTPS; no se suben fotos.

Las capturas nuevas y las copias restauradas se guardan como bytes JPEG (`ArrayBuffer`) en IndexedDB, sin referencias a archivos Blob administrados por el navegador. Al leerlas se reconstruye un Blob en memoria para mostrarlas, analizarlas y exportarlas. No se recodifica el JPEG. Se conserva la misma base de datos, los registros y sus metadatos; las fotos antiguas almacenadas como Blob siguen siendo compatibles y pasan a bytes al guardar un análisis o revisión, si sus datos aún se pueden leer. Esta conversión se prepara fuera de la transacción de escritura. Las revisiones de fotos que ya usan bytes no vuelven a leer un archivo Blob.

La transacción vuelve a leer los metadatos actuales para conservar revisiones concurrentes; si la foto se borró mientras se preparaban sus bytes, no la recrea. Una restauración concurrente conserva la imagen recién restaurada. Los errores de lectura/escritura se muestran y no borran la captura. Este cambio evita depender de referencias Blob persistidas para las nuevas escrituras; no recupera bytes de un archivo antiguo que ya sea ilegible. Después de actualizar el sitio, recarga las otras pestañas abiertas antes de editar capturas.

La [regresión nativa de almacenamiento](tests/browser-records.browser.ts) se ejecuta en un origen local de pruebas vacío servido por Vite, desde la consola del navegador:

```js
await (await import('/tests/browser-records.browser.ts')).verifyPhotoStorage();
```

Usa IndexedDB real e inyecta el rechazo de referencias Blob reutilizadas. Comprueba almacenamiento en bytes, guardado de CLIP/Swin, referencias y etiquetas concurrentes, JPEG idéntico byte a byte, errores síncronos y borrado durante una actualización. En navegadores que permitan preparar registros Blob antiguos, `verifyLegacyPhotoStorage()` comprueba además lectura y conversión del formato anterior y borrado durante la lectura de sus bytes. Restaura los métodos del navegador y elimina únicamente su fixture; no usa cámara, inferencia ni órdenes MQTT. Es adicional a las 53 pruebas Node, no una evaluación de precisión del modelo.

También se verificó **Analizar hoja** en la compilación de producción con inferencia real CLIP/Swin y el rechazo de Blob reutilizado inyectado: ambos resultados, recorte y matriz se guardaron y persistieron al recargar. El JPEG original conservó sus 21.492 bytes idénticos y el botón volvió a estar habilitado. Se retiró el fixture, sin activar webcam ni enviar órdenes.

Si `createImageBitmap` no puede leer un Blob JPEG, la aplicación intenta cargarlo con un elemento `Image` y su evento `load`, sin depender de `decode()`. Conserva la URL temporal hasta terminar de dibujarlo y la libera al cerrar la imagen. Si también falla la URL Blob, lee el archivo con [FileReader](https://developer.mozilla.org/en-US/docs/Web/API/FileReader/readAsDataURL) y carga sus mismos datos mediante una URL `data:`, sin recodificar la foto. Estas rutas se comparten entre análisis y Grad-CAM. Si ninguna puede abrir el archivo, el mensaje indica cómo restaurar el JPEG original o tomar otra captura; las causas técnicas se conservan en `error.cause`.

La prueba `await (await import('/tests/photo-image.browser.ts')).verifyPhotoImageFallback()` inyecta fallos de `createImageBitmap`, `decode()` y URL Blob, comprueba los píxeles y la liberación de recursos, y rechaza tanto imágenes corruptas como archivos ilegibles. La comprobación en la instalación de Safari afectada sigue pendiente: una simulación del fallo no demuestra que su archivo original sea recuperable.

#### Restaurar una foto desde una copia

Si una captura guardada no puede leerse y cuentas con su JPEG original exacto, abre **Restaurar foto desde una copia** en ese registro y selecciona el archivo. Confirma únicamente si corresponde a esa misma captura: se conserva la etiqueta, lectura de sensores, referencias y predicciones existentes. El sistema comprueba JPEG válido, máximo 5 MB y, si existe un recorte Swin previo, dimensiones iguales; **no puede comprobar que una copia de las mismas dimensiones sea idéntica cuando el original guardado no es legible**. Elegir otra foto asociaría resultados incorrectos. La copia se guarda localmente sin subirse y solo afecta al registro elegido. Repite el análisis tras restaurar.

Esta función permite recuperar una foto para la que ya exista copia; no recupera archivos sin respaldo ni demuestra la causa del fallo de Safari. Si falla la restauración, el registro anterior no se reemplaza. La prueba local de almacenamiento `await (await import('/tests/photo-recovery.browser.ts')).verifyPhotoRecovery()` verifica la operación, la conservación de metadatos y el rechazo de copias inválidas o con dimensiones distintas.

`verifyConcurrentLegacyRestore()` comprueba por separado una restauración concurrente con la revisión de una foto almacenada en el formato Blob anterior. Requiere un navegador que permita preparar ese registro antiguo.

La corrección se verificó localmente en Chromium y WebKit con imágenes JPEG generadas para las pruebas: rutas alternativas de carga, almacenamiento en bytes, restauración, revisiones concurrentes y persistencia después de recargar, sin alterar los bytes del JPEG. En la compilación de producción se comprobó también el dibujo de Grad-CAM con un mapa de prueba y fallos simulados de `createImageBitmap`/`decode()`, junto con la edición de etiqueta y recarga; no se ejecutó inferencia nueva ni se enviaron órdenes MQTT. Las pruebas adicionales del formato antiguo pasaron en Chromium. El WebKit de pruebas rechazó al preparar ese formato con `Error preparing Blob/File data to be stored in object store`; las escrituras en bytes y sus actualizaciones sí pasaron. Estos resultados no comprueban el estado de ninguna foto guardada en el navegador del usuario.

### Captura automática y alertas térmicas

Después de **Activar cámara**, marca **Captura automática solo con planta**. El modo no se conserva al recargar y no solicita permiso ni activa la cámara por su cuenta. Todas las fotos nuevas, manuales y automáticas, requieren una detección positiva de planta en maceta en el mismo fotograma que se guarda. Sin planta, movimiento y alertas no producen una foto; la captura manual muestra el motivo del rechazo.

- **Presencia de planta:** SSD-MobileNetV1 int8 preentrenado en COCO, revisión `c5cae0f1942c8d7727372c7b1f6b485aa39e4421` de [ONNX Model Zoo](https://github.com/onnx/models/tree/c5cae0f1942c8d7727372c7b1f6b485aa39e4421/validated/vision/object_detection_segmentation/ssd-mobilenetv1). Se descarga desde el propio sitio (~9 MiB) y se ejecuta en Worker/WASM. Selecciona la categoría COCO 64, **planta en maceta**, con puntuación ≥0,5; no reutiliza el clasificador de enfermedades para inventar presencia. Captura al aparecer una planta; no repite ante una planta inmóvil. Dos observaciones sin planta rearman la detección.
- **Entrada del detector:** RGB uint8 NHWC `[1,300,300,3]`, reescalado completo sin normalización. Los nombres reales verificados son `inputs`, `detection_boxes`, `detection_classes`, `detection_scores` y `num_detections`, diferentes de algunos ejemplos antiguos del upstream. El archivo se descarga sin reconversión; SHA-256, revisión, avisos de licencia y README originales se conservan en [public/models/plant-detector-c5cae0f/](public/models/plant-detector-c5cae0f/). El repositorio declara Apache-2.0 y el README del detector declara MIT; se conservan ambos avisos.
- **Movimiento visual:** compara fotogramas 32×24 en gris, compensando el cambio medio de brillo; dispara si al menos el 8 % cambia por 24 niveles o más, siempre con planta detectada. Es cambio de imagen, no un modelo de movimiento humano ni una lectura MPU6050. Mover la cámara, sombras o cambios de iluminación no uniformes pueden activarlo.
- **Temperatura:** el dashboard muestra una alerta y registra su entrada/recuperación en **Actividad** para lecturas **<20 °C o >60 °C**. Exactamente 20 y 60 no disparan esta regla. Solo usa telemetría en vivo, no retenida ni histórica, con timestamp válido y reciente (<16 s); ignora duplicados y secuencias anteriores. La alerta se muestra aunque la cámara esté apagada. No es una notificación del sistema operativo, Telegram ni una alerta de AWS: requiere la página abierta y conectada.
- **Humedad:** muestra una alerta y registra entrada/recuperación para humedad **<50 % o >85 %**, los límites existentes del firmware. Exactamente 50 y 85 no disparan esta regla. Usa las mismas restricciones de telemetría en vivo y frescura que temperatura; la alerta se muestra sin cámara ni planta. Una lectura ausente no se interpreta como humedad baja.
- **Foto por alerta:** con planta detectada, cámara y modo automático activos, captura una vez por episodio de temperatura o humedad baja/alta, aunque no haya movimiento. Si ambas alertas están activas, una sola foto registra las dos; temperatura tiene prioridad como disparador. Asocia la lectura y los IDs de alerta. Sin planta, el episodio queda pendiente: solo captura al detectarla si la condición sigue activa y reciente. Cancela un evento pendiente si se recupera antes de capturar. Sin cámara/permisos/modo automático se explica que no puede capturar. No se cambia la regulación existente del ventilador (>30 °C / <27 °C).
- **Límites comunes:** revisa aproximadamente cada 2 s, máximo una foto automática cada 30 s y un solo análisis a la vez. Cambiar el modo no permite saltarse el intervalo. Guarda primero como **Sin revisar**, después ejecuta CLIP y Swin con Grad-CAM sin cambiar esa etiqueta. El intervalo y el episodio solo se consumen tras guardar la foto correctamente. Se pausa con la pestaña oculta; apagar la cámara o perder su pista detiene el modo y descarta acciones tardías. Al llegar a 100 fotos o ante errores se detiene y muestra el motivo.

Revisa la etiqueta de cada foto con el selector del dataset. La exportación mantiene las fotos sin revisar en su propia carpeta y añade `disparador`, `movimiento_visual`, `deteccion_planta_json`, `evento_temperatura` y `evento_humedad`, separados de la etiqueta humana y del resultado Swin. Los datos históricos conservan su compatibilidad.

SSD-MobileNet no reconoce fiablemente hojas sueltas, cualquier vegetación, especies o enfermedad. Una planta en maceta completa puede ser inadecuada para Swin, que espera una hoja centrada: se muestran puntuaciones e incertidumbre, no se fuerza una clasificación saludable. Las fotos históricas automáticas sin planta, guardadas con la política anterior, se conservan y pueden analizarse, pero **no solicitan ventilación**; no se permite guardar nuevas fotos sin planta. Los umbrales ambientales son reglas didácticas, no condiciones óptimas de cultivo ni un sistema de seguridad.

En pruebas anteriores se verificaron el detector nativo con un ejemplo público (0,6705), detección real en navegador (0,8055), Swin con 49 valores Grad-CAM, exportación ZIP, revisión persistida, intervalo, pausa y apagado. Las capturas térmicas sin planta de aquella versión ya no están permitidas. Las pruebas actuales cubren límites exactos, frescura, deduplicación, rechazo sin planta, episodios pendientes, fallo de guardado y una foto para alertas simultáneas. Son verificaciones funcionales con fixtures, no métricas de precisión ni una prueba en vivo del simulador.

La versión actual también se verificó en navegador con una cámara canvas y MQTT interceptado: 19 °C/45 % mostraron las dos alertas sin guardar fotos en un encuadre sin planta, incluso con movimiento y captura manual. Un ejemplo público de planta obtuvo 0,7863 y produjo una foto con ambos IDs y 49 valores Grad-CAM, sin repetición tras 32 s. Un nuevo episodio de humedad a 90 % produjo su propia captura y una captura manual con planta se guardó correctamente. Los límites 20/60 °C y 50/85 %, datos retenidos, históricos, antiguos y futuros no activaron banners de alerta nuevos. No hubo desbordamiento a 390 px. Se eliminaron solo las tres fotos y registros creados por la prueba, sin activar la webcam real ni enviar órdenes al simulador.

Si no aparecen los banners, comprueba que **El pulso de tu invernadero** indique **En vivo** y que la lectura tenga una marca de tiempo reciente. Una última lectura retenida o histórica no activa alertas nuevas. Sin datos frescos, el aviso del panel explica que las alertas en vivo y los controles requieren nuevas lecturas del ESP32. Los eventos ya registrados siguen disponibles en **Actividad → Alertas**.

Se corrigió un caso en el que un paquete atrasado de la misma sesión podía reemplazar la lectura actual y borrar sus alertas. Los paquetes con secuencia igual o anterior se descartan antes de actualizar la lectura, la conexión reciente o los monitores. La regresión se comprobó en Chromium y WebKit con MQTT interceptado: banners sin cámara para 19 °C/45 % y 61 °C/90 %, límites exactos sin alerta, un evento por episodio, persistencia de entradas y recuperaciones en IndexedDB, conservación de alertas ante paquetes atrasados y retirada al caducar la lectura. Es una prueba de interfaz y almacenamiento; no se enviaron órdenes al broker ni se acredita una prueba en vivo de Wokwi.

## Inferencia local

### Evaluación visual general CLIP

**Analizar hoja** y el análisis automático ejecutan primero CLIP ViT-B/32 preentrenado para evaluar **aspecto saludable**, **posibles signos de enfermedad**, **deterioro foliar visible** o **estado incierto**. Se acepta la imagen de distintas plantas, pero esto no garantiza reconocimiento o diagnóstico en cualquier especie. La captura sigue requiriendo una planta en maceta.

Se distribuye localmente el encoder uint8 (~85 MiB) de [Xenova/clip-vit-base-patch32](https://huggingface.co/Xenova/clip-vit-base-patch32), revisión `6b7c523703ae26e39be4b03774966f8571c7f523`, MIT. Los vectores de las descripciones se calculan con su encoder de texto preentrenado. Las categorías son descripciones zero-shot, no un nuevo clasificador entrenado con plantas etiquetadas. [Pesos, licencia, hashes y preparación](public/models/plant-health-clip-6b7c523/README.md).

La similitud coseno se transforma a puntuaciones relativas. Se abstiene con similitud <0,25, puntuación <0,75, margen <0,15 o categoría fuera del alcance. Son reglas del prototipo, **no precisión ni confianza calibrada**. Enfermedad y deterioro pueden coexistir y no siempre se distinguen en una foto.

La evaluación general se guarda aparte de Swin y de la etiqueta humana. El CSV incorpora `estado_visual_general` y `evaluacion_visual_json`, con resultados, método, revisión y duración. Fotografías antiguas sin esta evaluación requieren reanálisis.

Después se ejecuta Swin y su Grad-CAM, identificados como **análisis especializado**, no como explicación del resultado CLIP. Si la evaluación general es saludable o incierta, se bloquea la ventilación por visión sin alterar el control ambiental. Las demás evaluaciones tampoco ordenan por sí solas: siguen vigentes todos los requisitos de Swin/Pimientos y Wokwi.

La ejecución real de los encoders no sustituye una evaluación con fotografías etiquetadas. Este prototipo no confirma salud, causa del deterioro o enfermedad; la validación agronómica y el modelo especializado de alcance amplio siguen pendientes.

Se verificó el navegador de producción con una cámara canvas y MQTT interceptado: una captura permitida por SSD produjo aspecto saludable (80,7 % relativo), conservó **Sin revisar** y generó también los 49 valores Grad-CAM de Swin. Ambos resultados persistieron tras recargar; el ZIP generado desde la interfaz conservó las columnas generales y especializadas, y no hubo desbordamiento a 390 px. No se activó la webcam real ni se enviaron órdenes al broker.

Pruebas directas del Worker con imágenes públicas produjeron posibles signos de enfermedad para hojas con tizón, incertidumbre para un esqueleto de hoja seca y para una imagen vacía. Una hoja con clorosis también se clasificó como posible enfermedad: esto ilustra que **no identifica la causa ni separa siempre enfermedad y deterioro**. No se modificaron umbrales para esos ejemplos ni se guardaron como nuevas capturas. [Fuentes y límites de estas comprobaciones](public/models/plant-health-clip-6b7c523/README.md#verificación-en-navegador).

### Métricas con referencia visual manual

El panel **Métricas y matriz de confusión de CLIP** calcula concordancia con referencias manuales; no utiliza las propias predicciones como etiquetas ni transforma automáticamente las etiquetas anteriores del dataset.

1. Abre **Revisar referencia de evaluación** en una foto y examina la imagen original, sin Grad-CAM.
2. Selecciona aspecto saludable, posibles signos de enfermedad o deterioro visible, preferiblemente antes de analizar y sin copiar la predicción. Usa **Mixto o no concluyente** cuando no puedas distinguirlos; **Sin referencia** elimina la anotación.
3. Analiza la foto con CLIP si aún no tiene resultado. El panel se actualiza al revisar, reanalizar o eliminar fotos; las referencias persisten en IndexedDB sin alterar la etiqueta humana, Swin o CLIP.
4. Exporta el ZIP: `manifest.csv` añade `referencia_visual` y `referencia_visual_json`; `evaluacion-modelo.json` contiene matriz, métricas, exclusiones, soporte, método, revisión del modelo y fecha de exportación.

La matriz tiene **tres filas de referencia y cuatro columnas de predicción**, incluida **incierto**. Solo se evalúan fotos con referencia concluyente y resultado CLIP válido. Se informa cuántas se excluyen por ausencia de referencia, referencia mixta/no concluyente o falta de análisis. Los resultados antiguos sin referencias permanecen compatibles, pero no generan métricas inventadas.

| Métrica | Cálculo |
|---|---|
| Exactitud total | Aciertos / fotos evaluadas; las abstenciones no son aciertos. |
| Precisión por clase | TP / (TP + FP). |
| Recall por clase | TP / (TP + FN); abstenerse cuenta como FN de la referencia. |
| F1 por clase | 2TP / (2TP + FP + FN). |
| Recall macro y F1 macro | Media entre clases con soporte mayor que cero; se muestra cuántas de las tres están representadas. |
| F1 ponderado | Media de F1 ponderada por soporte. |
| Cobertura sin abstención | Predicciones no inciertas / fotos evaluadas, no sobre las fotos excluidas. |
| Exactitud sin abstenciones | Aciertos / predicciones no inciertas; debe leerse junto a la cobertura. |
| Inferencia media | Media de duración CLIP para fotos evaluadas, sin descarga ni preprocesamiento. |

Un denominador cero se representa como **No disponible** y como `null` en JSON. Las referencias son observaciones visuales humanas, **no diagnósticos expertos ni un conjunto de prueba independiente**. Fotos repetidas, muestras pequeñas, clases ausentes, etiquetas copiadas y exclusión de casos ambiguos pueden sesgar el informe. No se atribuye precisión agronómica o generalización a cualquier especie. Las métricas no cambian la política de captura ni activan ventilación.

Se verificaron aritmética y exportación con casos controlados. En navegador se comprobaron dataset vacío, matriz con conteos conocidos, edición/borrado de referencia, exclusión de casos mixtos, persistencia tras recargar y ZIP con informe y referencias, preservando etiquetas/predicciones. La vista de 390 px mantuvo las tablas desplazables sin desbordar la página. Los registros sintéticos se eliminaron; no se activó la webcam ni se enviaron órdenes al broker. **Los valores de esas pruebas no son métricas del cultivo.**

### Clasificación especializada Swin

- **Imágenes:** pulsa **Analizar hoja** en una foto guardada. Se carga bajo demanda un Swin preentrenado de [gianlab](https://huggingface.co/gianlab/swin-tiny-patch4-window7-224-finetuned-plantdisease), revisión `40c6d98b4c29bb08f61776895ee0488d039988b0`, licencia Apache-2.0. Los pesos ONNX (aproximadamente 30 MiB), metadatos y licencia están en [public/models/plant-swin-40c6d98](public/models/plant-swin-40c6d98/). ONNX Runtime Web ejecuta el modelo en un Worker WASM local; solo descarga recursos del mismo sitio, no transmite fotos ni píxeles.
- **Salida:** tres clases y puntuaciones relativas entre 15 clases (10 de Pimientos, 3 de papa y 2 de pimiento). Una puntuación máxima menor de 0,7 se marca incierta; una clase principal distinta de Pimientos se señala explícitamente. Esto no detecta con fiabilidad imágenes fuera de distribución ni verifica enfermedades. La predicción, revisión y duración se conservan en IndexedDB y en columnas separadas del CSV, sin reemplazar la etiqueta humana.
- **Grad-CAM:** el archivo `plant-gradcam-int8.onnx` entrega logits y mapas de las 15 clases. La capa objetivo es `swin.layernorm`: sus 49 vectores normalizados pasan por promedio espacial y un clasificador lineal, por lo que el gradiente del logit respecto a cada vector es exactamente `W/49`. El exportador calcula `ReLU(sum_k(A_k * W_k/49))`; no usa un mapa decorativo ni atención como sustituto del gradiente. La cuantización aproxima numéricamente esta operación. El navegador selecciona el mapa de la clase principal, normaliza por su máximo e interpola la cuadrícula 7×7 sobre **el mismo recorte de planta analizado por Swin**, no sobre toda la foto. Una salida nula se indica como no informativa. No localiza lesiones ni demuestra causalidad. Los resultados anteriores sin recorte requieren reanálisis: su mapa de imagen completa no se muestra. Los 49 valores se exportan en `gradcam_json`.
- **Preprocesamiento:** selecciona la planta en maceta de mayor puntuación de SSD-MobileNet y recorta su caja, sin margen añadido. Las fotos antiguas sin detección registrada se vuelven a detectar sobre su JPEG; sin planta se muestra un error y no se ejecuta Swin ni se genera Grad-CAM, sin recurrir a la imagen completa. Escala solo el recorte a RGB 224×224, con normalización ImageNet y disposición CHW. El canvas usa escalado de alta calidad como aproximación al bicúbico original; puede producir diferencias. La exportación usa opset 17 y cuantización dinámica uint8 de MatMul/Gemm.
- **Trazabilidad del recorte:** `vision.crop` y `recorte_planta_json` conservan caja normalizada, coordenadas/dimensiones en píxeles, tamaño original, puntuación y revisión del detector. El JPEG original, su revisión humana, CLIP y sus métricas no cambian. CLIP conserva su recorte cuadrado central independiente. La caja puede contener maceta y fondo: **no es segmentación por píxel ni selección automática de una hoja**.
- **Sensores:** la tarjeta de anomalías usa una referencia estadística local de temperatura y humedad, **no un modelo preentrenado**. Confirma condiciones normales y calibra con al menos 60 lecturas distintas durante cinco minutos, de la sesión actual y los últimos 30 minutos. Se conserva en localStorage. Calcula Mahalanobis² con covarianza regularizada y umbral teórico χ²(2), 99 %. Pausa ante lecturas antiguas o inválidas; no controla actuadores ni infiere movimiento.

Se verificó Grad-CAM con una imagen de ejemplo del autor: la fórmula analítica y el gradiente real de PyTorch difirieron como máximo `1.64e-7`; el mapa ONNX cuantizado difirió como máximo `0.0282` en valores sin normalizar. El clasificador original conservó sus logits antes de cuantizar. El navegador de producción ejecutó el modelo en 232 ms, mostró 49 valores no uniformes, preservó la etiqueta humana y recuperó el mapa tras recargar. Se verificó el ZIP de la interfaz con `gradcam_json`. Con 61 lecturas sintéticas se comprobaron calibración ambiental, persistencia, detección de una lectura atípica y pausa sin datos recientes. Son comprobaciones de ejecución/conversión, **no métricas de precisión en FitoLens**. No hay matriz de confusión, evaluación del cultivo ni inferencia integrada a AWS o al ESP32.

El recorte se verificó con inferencia real en navegador: un JPEG de 640×426 produjo una caja de 236×266 y un mapa de esas mismas dimensiones. Cada píxel normalizado enviado a Swin coincidió con el recorte independiente (diferencia máxima `1.19e-7`). Se comprobaron persistencia, ocultación de mapas antiguos sin recorte, bloqueo de Swin ante una imagen sin planta y ausencia de desbordamiento a 390 px, sin activar webcam ni enviar órdenes.

### Ventilación experimental por visión

Después de **un análisis nuevo** y guardado correctamente, una clase principal de Pimientos distinta de `Tomato_healthy`, con puntuación ≥0,7, puede solicitar `ON` al simulador por tres minutos. Se reutilizan la orden con ID, `boot`, referencia de uptime, confirmación ACK y expiración del firmware; el panel no declara el ventilador encendido hasta recibir telemetría. Una clase saludable no envía `OFF` ni `AUTO`: deja intactos el estado y los controles ambientales.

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
