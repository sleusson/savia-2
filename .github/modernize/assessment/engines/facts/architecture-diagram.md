# Architecture Diagram

**FitoLens: arquitectura, lógica de la aplicación y montaje de dispositivos en Wokwi.** Este documento describe el código implementado del tablero y del nodo de sensores, separando la simulación actual de las integraciones opcionales y los desarrollos pendientes.

Fecha de elaboración y última actualización: 27 de noviembre de 2026. Base de referencia: [versión 6f248d0](https://github.com/sleusson/savia-2/commit/6f248d0f4f2e7407034096905a5fc57efd643414), ampliada con recorte de planta para Swin/Grad-CAM en [FitoLens](https://sleusson.github.io/savia-2/).

Esta revisión incorpora:

- Captura manual y automática condicionada a detectar una planta, con alertas visibles de temperatura y humedad.
- Evaluación general CLIP, análisis especializado Swin y su Grad-CAM, identificados por separado.
- Referencias visuales manuales independientes de las etiquetas del dataset y de las predicciones.
- Métricas, matriz de confusión con abstenciones y exportación del informe de evaluación.
- Persistencia local compatible con las fotos anteriores y los controles de ventilación simulada existentes.

## Application Architecture

La aplicación combina un ESP32 simulado con sensores virtuales y la cámara real del portátil. El ESP32 mide y regula el ambiente; el navegador recibe telemetría, detecta plantas, guarda fotografías y ejecuta los modelos localmente. **La cámara del portátil no está conectada al ESP32 ni es una cámara simulada en Wokwi.**

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart TD
    subgraph AWokwi["Dispositivos virtuales en Wokwi"]
        ADht["DHT22: temperatura y humedad"]
        AMpu["MPU6050: aceleracion y giro"]
        AEsp["ESP32: firmware Arduino"]
        AOutput["LCD, rele e indicadores LED"]
    end
    subgraph AWeb["Aplicacion local en el navegador"]
        AUi["React y TypeScript"]
        ARules["Reglas de alertas y captura"]
        AVision["ONNX Runtime Web en Web Worker"]
        AReview["Revision visual manual y metricas"]
        AExport["Exportacion del dataset y la evaluacion"]
        ALocalDb[("IndexedDB: lecturas, eventos y fotos")]
        ALocalConfig[("localStorage: calibracion ambiental")]
        AFiles[("ZIP local: JPEG, CSV e informe JSON")]
    end
    subgraph AServices["Servicios externos de la ruta actual"]
        APages["GitHub Pages: sitio, modelos y WASM"]
        ABroker["Broker MQTT publico de pruebas"]
        AMeteo["Open-Meteo: clima exterior"]
    end
    subgraph ACloud["AWS Actividad 4: ruta opcional pendiente"]
        AIot["AWS IoT Core"]
        AIngest["Lambda de ingesta"]
        ACloudDb[("DynamoDB")]
        AApi["Lambda y API de lectura"]
    end
    ACamera["Camara del portatil"]
    ADht -->|"Medicion del aire"| AEsp
    AMpu -->|"I2C"| AEsp
    AEsp -->|"Control local"| AOutput
    AEsp -->|"MQTT TCP"| ABroker
    ABroker -->|"Telemetria por WebSocket seguro"| AUi
    AUi -->|"Ordenes y referencia de sesion"| ABroker
    ABroker -->|"Ordenes MQTT"| AEsp
    APages -->|"HTML, JavaScript y CSS"| AUi
    APages -->|"Descarga ONNX y WASM"| AVision
    ACamera -->|"Fotogramas con permiso"| ARules
    AUi -->|"Lecturas y acciones del usuario"| ARules
    ARules -->|"Deteccion, CLIP y Swin recortado"| AVision
    AVision -->|"Resultados y Grad-CAM del recorte"| ARules
    ARules -->|"Capturas y resultados"| ALocalDb
    AUi -->|"Lecturas y eventos"| ALocalDb
    ALocalDb -->|"Historial local"| AUi
    ALocalDb -->|"Fotos y predicciones"| AReview
    AUi -->|"Referencia visual del usuario"| AReview
    AReview -->|"Guardar referencia independiente"| ALocalDb
    AReview -->|"Metricas y matriz de confusion"| AUi
    ALocalDb -->|"Fotos, resultados y referencias"| AExport
    AExport -->|"Descarga solicitada por el usuario"| AFiles
    AUi -->|"Guardar referencia"| ALocalConfig
    AMeteo -->|"Pronostico exterior"| AUi
    AEsp -.->|"Otro perfil con certificados"| AIot
    AIot -->|"Regla de telemetria"| AIngest
    AIngest -->|"Persistencia"| ACloudDb
    ACloudDb -->|"Registros consultados"| AApi
    AApi -.->|"Lectura si se configura"| AUi
```

Las flechas discontinuas representan una ruta alternativa que requiere configuración y despliegue. El perfil Wokwi actual **no envía simultáneamente al broker de pruebas y a AWS**.

Hay tres recorridos distintos: la captura guarda una foto solo con planta detectada; el análisis ejecuta CLIP y después Swin; la revisión manual compara una referencia con el resultado CLIP para calcular métricas. **Revisar referencias, recalcular métricas o exportar el dataset no ejecuta órdenes al ventilador ni envía fotografías a AWS.**

### Technology Stack Summary

Las versiones siguientes proceden de los manifiestos y de la configuración del proyecto; los rangos con `^` son rangos declarados, no una garantía sobre cualquier instalación futura.

| Capa | Tecnología | Versión/configuración | Propósito |
|---|---|---|---|
| Presentación | React y React DOM | `19.2.6` | Tablero, controles, cámara, historial, revisión y resultados. |
| Desarrollo web | TypeScript y Vite | `5.9.3` y `8.0.13` | Tipado y compilación del sitio estático. |
| Herramientas web | Node.js | `>=22.13.0` | Desarrollo, pruebas y compilación. |
| Comunicación web | MQTT.js | `^5.16.0` | MQTT sobre WebSocket seguro en el navegador. |
| Validación | Zod | `^3.25.76` | Validación de telemetría y salidas de los modelos. |
| Inferencia | ONNX Runtime Web | `1.22.0`, WASM, un hilo | Ejecución local en Web Worker. |
| Detección de presencia | SSD-MobileNet v1 | COCO, categoría planta en maceta | Autorizar capturas; no clasifica salud vegetal. |
| Evaluación visual general | CLIP ViT-B/32 | Pesos uint8 y prototipos de texto, versión 1 | Comparación zero-shot con abstención, sin diagnóstico universal validado. |
| Análisis especializado | Swin Tiny | 15 clases de Pimientos, papa y pimiento | Clasificación especializada y Grad-CAM 7×7. |
| Evaluación de resultados | TypeScript y Zod | Referencias manuales y esquema de informe 1 | Matriz 3×4, métricas, soporte y exclusiones. |
| Exportación | fflate | `^0.8.3` | Archivo ZIP con JPEG originales, manifiesto CSV e informe JSON. |
| Persistencia local | IndexedDB y localStorage | APIs del navegador | Fotografías, predicciones, referencias, lecturas, eventos y calibración. |
| Nodo virtual | ESP32 y framework Arduino | `espressif32@6.10.0`, placa `esp32dev` | Adquisición de sensores y control local. |
| Comunicación del ESP32 | PubSubClient y ArduinoJson | `^2.8` y `^7.4.2` | Publicación MQTT y mensajes JSON. |
| Sensores y pantalla | DHTesp, Adafruit MPU6050 y LiquidCrystal_I2C | Configurados en PlatformIO | DHT22, MPU6050 y LCD I2C. |
| Publicación | GitHub Pages | Sitio estático | Distribuir la aplicación y los modelos; no ejecutar un backend. |
| Nube opcional | IoT Core, Lambda y DynamoDB | Plantilla CloudFormation | Ruta de telemetría de la Actividad 4, distinta del MQTT público. |

### Data Storage & External Services

- **IndexedDB:** base `savia-iot-history-v1`, versión 2, con almacenes `readings`, `events` y `photos`. Conserva los identificadores anteriores al cambio de nombre a FitoLens. Los datos pertenecen al navegador y al origen web: `localhost` y GitHub Pages no comparten sus fotografías.
- **Referencias de evaluación:** se guardan en cada foto como `healthReference`, con etiqueta, método `revision-visual-manual` y fecha de revisión. Son opcionales: no requieren una nueva versión de IndexedDB ni se deducen de las etiquetas o predicciones anteriores.
- **Informe exportado:** `evaluacion-modelo.json` se genera al solicitar el ZIP, con revisión del modelo, fecha de exportación, matriz, métricas y conteos. Es una descarga local, no un archivo guardado en un backend ni una evaluación ejecutada por AWS.
- **localStorage:** conserva la referencia del modelo estadístico ambiental. No es una base de datos compartida entre usuarios.
- **MQTT de pruebas:** el ESP32 usa `test.mosquitto.org:1883`; el navegador usa `wss://test.mosquitto.org:8081/mqtt`. Es un servicio público sin autenticación de este prototipo. Solo deben circular datos simulados; no imágenes ni secretos.
- **Open-Meteo:** aporta clima y pronósticos exteriores de una ubicación seleccionada. No sustituye mediciones del aire dentro del invernadero.
- **AWS opcional:** la tarjeta de nube consulta una API de lectura cuando se configura `VITE_SAVIA_V4_API_URL`. No controla el actuador ni recibe automáticamente las fotografías locales.
- **Backend de prácticas anteriores:** [server/](../../../../../server/) implementa un servidor HTTP Python y un puente MQTT, con SQLite o PostgreSQL y CSV. Esa ruta y las evidencias anteriores de Ubuntu/AWS son independientes del historial local del tablero actual.

No se confirma un nuevo despliegue de la ruta AWS de la Actividad 4 en esta etapa. La existencia de plantillas o de evidencia de prácticas anteriores no demuestra que esta integración esté operando ahora.

#### Datos persistidos de una fotografía

| Campo | Contenido | Separación de responsabilidades |
|---|---|---|
| `image` y `capturedAt` | JPEG original y fecha de captura | La revisión no modifica los píxeles. |
| `reading` y `capture` | Lectura asociada, disparador, detección e IDs de alerta cuando correspondan | No son etiquetas de salud vegetal. |
| `label` | `sana`, `sintomas-visibles` o `sin-revisar` | Etiqueta anterior del dataset; no se convierte automáticamente en referencia de evaluación. |
| `health` | Resultado CLIP, cuatro candidatos, método, revisión y duración | Predicción general, no referencia manual ni diagnóstico confirmado. |
| `vision` | Clases Swin y mapa Grad-CAM cuando exista | Resultado especializado; su mapa no explica CLIP. |
| `healthReference` | Referencia visual manual y fecha de revisión | Se guarda, cambia o elimina sin sobrescribir `label`, `health` o `vision`. |

Las métricas se calculan con las fotos cargadas en el navegador; no se persiste una exactitud fija. Cambiar una referencia, reanalizar o eliminar una fotografía actualiza el informe. Las fotografías sin pares evaluables se contabilizan como excluidas, no como aciertos o errores inventados.

### Key Architectural Decisions

1. **Control en el dispositivo:** la regulación térmica sigue funcionando sin el navegador ni conexión MQTT.
2. **Visión y fotografías locales:** los modelos se descargan del mismo sitio y los píxeles se procesan en el portátil, sin subir imágenes a un servicio de inferencia.
3. **Separación de evidencias:** las predicciones, etiquetas humanas, reglas ambientales y resultados de simulación se conservan como conceptos distintos. Una predicción no reemplaza una etiqueta humana ni se presenta como diagnóstico confirmado.

## Component Relationships

El siguiente diagrama representa dependencias de los componentes implementados, no servicios externos ni métodos privados.

<!-- mermaid-checked: no \n, no em-dash/en-dash, no {} in labels, subgraphs are id["label"], arrows are -->|"label"|, all subgraphs closed by end, ids unique -->
```mermaid
flowchart LR
    subgraph CPresentation["Presentacion"]
        CDashboard["Dashboard"]
        CCamera["CameraSection"]
        CHeatmap["VisionHeatmap"]
        CEnvironment["EnvironmentInference"]
        CCloud["CloudTelemetry"]
        CMetrics["PlantHealthMetrics y HealthReferenceReview"]
    end
    subgraph CLogic["Logica de aplicacion"]
        CAlerts["TemperatureAlertMonitor y HumidityAlertMonitor"]
        CGate["AutomaticCaptureGate"]
        CClassifier["LocalVisionClassifier"]
        CVentilation["visionVentilationDecision"]
        CEnvModel["Modelo estadistico ambiental"]
        CEvaluation["plant-health-evaluation"]
    end
    subgraph CData["Acceso y exportacion de datos"]
        CRecords["browser-records"]
        CDataset["photo-dataset"]
    end
    subgraph CInfrastructure["Inferencia y validacion"]
        CWorker["vision-worker"]
        CProtocol["protocol"]
        CDetector["plant-detection"]
        CResult["vision-result"]
        CHealth["plant-health"]
    end
    CDashboard -->|"Estado de sensores y alertas"| CCamera
    CDashboard -->|"Observacion de telemetria"| CAlerts
    CDashboard -->|"Decision por vision"| CVentilation
    CDashboard -->|"Persistir historial"| CRecords
    CDashboard -->|"Validar mensajes y ordenar"| CProtocol
    CDashboard -->|"Lecturas y frescura"| CEnvironment
    CDashboard -->|"Seccion opcional de nube"| CCloud
    CCamera -->|"Control de disparadores"| CGate
    CCamera -->|"Detectar y analizar"| CClassifier
    CClassifier -->|"Solicitudes de inferencia"| CWorker
    CClassifier -->|"Seleccionar y validar recorte"| CDetector
    CWorker -->|"Seleccionar plantas"| CDetector
    CWorker -->|"Clasificar y normalizar mapa"| CResult
    CWorker -->|"Evaluar aspecto general"| CHealth
    CHealth -->|"Validar evaluacion guardada"| CRecords
    CCamera -->|"Exigir planta antes de guardar"| CDetector
    CCamera -->|"Guardar foto y prediccion"| CRecords
    CCamera -->|"Exportar ZIP y CSV"| CDataset
    CCamera -->|"Recorte y mapa"| CHeatmap
    CCamera -->|"Revision manual y metricas"| CMetrics
    CMetrics -->|"Calcular concordancia"| CEvaluation
    CDataset -->|"Crear informe de evaluacion"| CEvaluation
    CEvaluation -->|"Validar referencia manual"| CRecords
    CEnvironment -->|"Calibrar y evaluar"| CEnvModel
    CProtocol -.->|"Validacion de registros"| CRecords
```

### Component Inventory

| Componente | Capa | Tipo | Responsabilidad |
|---|---|---|---|
| [dashboard.tsx](../../../../../dashboard/app/dashboard.tsx) | Presentación/orquestación | Componente React | Conexión MQTT, telemetría, estado, alertas, historial y órdenes con ACK. |
| [camera-section.tsx](../../../../../dashboard/app/camera-section.tsx) | Presentación/orquestación | Componente React | Permiso de cámara, captura manual/automática, análisis, revisión y exportación. |
| [plant-health-metrics.tsx](../../../../../dashboard/app/plant-health-metrics.tsx) | Presentación | Componentes React | Mostrar foto original para referencia manual, métricas y matriz de confusión. |
| [vision-heatmap.tsx](../../../../../dashboard/app/vision-heatmap.tsx) | Presentación | Componente React | Superponer Grad-CAM solo al recorte de planta analizado. |
| [motion-telemetry.tsx](../../../../../dashboard/app/motion-telemetry.tsx) | Presentación | Componente React | Mostrar aceleración y velocidad angular del MPU6050. |
| [environment-inference.tsx](../../../../../dashboard/app/environment-inference.tsx) | Presentación | Componente React | Calibrar y consultar la referencia ambiental local. |
| [cloud-telemetry.tsx](../../../../../dashboard/app/cloud-telemetry.tsx) | Presentación | Componente React | Consultar las últimas lecturas de AWS, si existe configuración. |
| [temperature-alert.ts](../../../../../dashboard/lib/temperature-alert.ts) | Lógica | Monitores de episodios | Límites de temperatura/humedad, frescura, deduplicación y recuperación. |
| [automatic-capture.ts](../../../../../dashboard/lib/automatic-capture.ts) | Lógica | Máquina de estado | Aparición de planta, movimiento visual, prioridad de alertas e intervalo. |
| [vision-ventilation.ts](../../../../../dashboard/lib/vision-ventilation.ts) | Lógica | Función de decisión | Permitir o bloquear la solicitud experimental de ventilación. |
| [environment-model.ts](../../../../../dashboard/lib/environment-model.ts) | Lógica | Modelo estadístico | Calibración y distancia de Mahalanobis al cuadrado. |
| [local-vision.ts](../../../../../dashboard/lib/local-vision.ts) | Inferencia | Cliente de Worker | Preparar imágenes, enviar tensores, validar respuestas y cancelar tareas. |
| [vision-worker.ts](../../../../../dashboard/lib/vision-worker.ts) | Inferencia | Web Worker | Cargar ONNX del mismo origen y ejecutar SSD, CLIP y Swin con WASM. |
| [plant-detection.ts](../../../../../dashboard/lib/plant-detection.ts) | Validación | Esquema y selector | Seleccionar plantas en maceta y rechazar capturas sin planta. |
| [vision-result.ts](../../../../../dashboard/lib/vision-result.ts) | Validación | Esquema y transformación | Clases soportadas, top 3, puntuaciones y mapa Grad-CAM. |
| [plant-health.ts](../../../../../dashboard/lib/plant-health.ts) | Inferencia/validación | Evaluación zero-shot | Comparar vectores de imagen/texto de CLIP, abstenerse y validar el resultado general. |
| [plant-health-evaluation.ts](../../../../../dashboard/lib/plant-health-evaluation.ts) | Lógica/validación | Evaluador | Validar referencias y calcular matriz, métricas, exclusiones y soporte sin inventar etiquetas. |
| [protocol.ts](../../../../../dashboard/lib/protocol.ts) | Infraestructura | Contrato de mensajes | Esquemas, frescura, secuencias, timestamps y órdenes. |
| [browser-records.ts](../../../../../dashboard/lib/browser-records.ts) | Datos | Acceso IndexedDB | Guardar/consultar registros y actualizar etiquetas y predicciones. |
| [photo-dataset.ts](../../../../../dashboard/lib/photo-dataset.ts) | Datos | Exportador | ZIP de JPEG originales y CSV con procedencia. |
| [sketch.ino del nodo v4](../../../../../wokwi/v4-sensors/sketch.ino) | Dispositivo | Firmware Arduino | Sensores, LCD, relé, pulsadores, MQTT y regulación autónoma. |

## Lógica de la aplicación

### 1. Adquisición de sensores y comunicación

El perfil `esp32dev` de [v4-sensors](../../../../../wokwi/v4-sensors/) realiza estas operaciones:

1. Inicializa DHT22, MPU6050, LCD y pulsadores.
2. Se conecta a la red virtual `Wokwi-GUEST`, sin contraseña, y solicita hora mediante NTP.
3. Lee DHT22 aproximadamente cada **2,2 segundos** y MPU6050 cada **20 ms**, cuando está disponible.
4. Ejecuta la regulación local y actualiza pantalla e indicadores.
5. Publica telemetría aproximadamente cada **5 segundos**, si MQTT está conectado. No publica cada muestra de 20 ms del MPU6050.

La raíz de los tópicos compatibles con el tablero es:

```text
uao/invernadero/477744536654042113/v2
```

| Sufijo | Uso | Comportamiento en v4-sensors |
|---|---|---|
| `/telemetry` | Lecturas ambientales, movimiento y estado del actuador | Publicado sin retención, con `v=2` y `simulation=true`. |
| `/command` | Solicitudes `ON`, `OFF`, `AUTO`, `CUT` y compatibilidad `SYNC` | El firmware valida las órdenes antes de aplicarlas. |
| `/ack` | Resultado de una orden | Incluye ID, aceptación o motivo del rechazo. |
| `/status` | Estado de conexión | Mensaje retenido y aviso de desconexión. |
| `/history` | Compatibilidad del tablero con simulaciones anteriores | El tablero se suscribe, pero el nodo v4 actual no publica este historial. |
| `/alerts` | Eventos de umbrales emitidos por firmware | El tablero actual no se suscribe a este tópico; calcula sus alertas desde `/telemetry`. |

Una lectura incluye `boot` como identificador del arranque, `seq` como secuencia, `up` como tiempo de actividad y `ts` como timestamp. También contiene temperatura, humedad, modo, ventilador, alarma y, si existe MPU6050, los vectores de aceleración y giro.

El tablero valida el contrato antes de usar los datos. La combinación `boot:seq` permite deduplicar el historial. Los monitores de alertas rechazan secuencias duplicadas o anteriores dentro de un mismo arranque. Para una alerta nueva o captura por alerta exige telemetría en vivo, no histórica ni retenida, con timestamp no futuro y edad inferior a **16 segundos**.

No se promete reconstruir muestras del nodo v4 durante una desconexión: sin buffer publicado en `/history`, el tablero conserva lo recibido mientras estuvo abierto y conectado.

### 2. Reglas ambientales: alertar no es regular

| Función | Condición | Resultado |
|---|---|---|
| Ventilación local en `AUTO` | Temperatura `>30 °C` | Encender el indicador de ventilación. |
| Ventilación local en `AUTO` | Temperatura `<27 °C` | Apagar el indicador. |
| Histéresis local | Temperatura entre `27 y 30 °C`, incluidos extremos | Conservar el estado anterior. |
| Alerta de temperatura del tablero | Temperatura `<20 °C` o `>60 °C` | Banner visible, evento y posible captura con planta. |
| Alerta de humedad del tablero | Humedad `<50 %` o `>85 %` | Banner visible, evento y posible captura con planta. |
| LED rojo del nodo v4 | Humedad fuera de rango o lectura DHT22 inválida | Encender el indicador de alarma. |
| DHT22 inválido | Datos ausentes o fuera de límites del sensor | Apagar ventilación local; no inventar mediciones. |

Exactamente `20/60 °C` y `50/85 %` no disparan las alertas correspondientes del tablero.

**Importante:** el LED rojo no representa todas las alertas nuevas de temperatura del navegador. Con humedad normal, puede permanecer apagado mientras el tablero muestra una alerta de temperatura. Además, el firmware conserva un evento `TEMP_HIGH` por encima de **38 °C** en `/alerts`, si no hay otra alarma de humedad/sensor. Esa regla es distinta de la regla `<20/>60 °C` del tablero y no activa por sí misma su captura.

Los monitores mantienen un ID por episodio de temperatura o humedad baja/alta. Las nuevas lecturas de la misma condición actualizan su snapshot sin crear otra captura por ese episodio. Una recuperación o cambio de condición permite un nuevo episodio.

Las alertas se muestran **aunque no haya planta o la cámara esté apagada**. Son avisos dentro del tablero abierto, no notificaciones del sistema operativo ni mensajes Telegram de esta ruta.

### 3. Cámara y condición obligatoria de planta

La webcam se activa solo después de pulsar **Activar cámara** y conceder permiso al navegador. Funciona en `localhost` o HTTPS.

El detector SSD-MobileNetV1 int8, preentrenado en COCO, selecciona la categoría **64: planta en maceta**, con puntuación `>=0,5`. Su entrada es RGB uint8 de `300×300`, disposición NHWC.

**Todas las fotografías nuevas requieren detectar una planta en maceta en el mismo fotograma que se guarda.** Ni movimiento, ni temperatura, ni humedad pueden omitir esa comprobación.

- **Manual:** tomar un fotograma, ejecutar el detector y guardar solo si hay planta. Si no la hay, mostrar el rechazo y no guardar. La persona elige la etiqueta; el análisis de enfermedad se ejecuta después con **Analizar hoja**.
- **Automático:** requiere activar además **Captura automática solo con planta**. Guarda como **Sin revisar** y ejecuta Swin con Grad-CAM después del guardado.
- **Sin planta:** se conservan las alertas visibles. Un episodio pendiente puede capturarse al aparecer la planta únicamente si sigue activo y reciente.

El detector no es un clasificador de especies ni garantiza reconocer hojas aisladas, cualquier vegetación o cualquier planta. La imagen de una planta completa tampoco es necesariamente adecuada para el clasificador de enfermedades, entrenado sobre hojas.

### 4. Disparadores y límites de captura automática

El bucle observa un fotograma aproximadamente cada **2 segundos**, siempre que la pestaña esté visible, exista una cámara activa y no haya otra operación en curso.

El orden de prioridad, tras confirmar una planta, es:

1. Nuevo episodio de temperatura baja/alta pendiente.
2. Nuevo episodio de humedad baja/alta pendiente.
3. Aparición de planta.
4. Movimiento visual significativo.

Si ambas alertas coinciden, **la misma fotografía registra ambos IDs**. Temperatura queda como disparador principal. El guardado exitoso consume ambos episodios, evitando una segunda foto por la alerta simultánea.

El movimiento se calcula comparando imágenes grises de `32×24`: compensa el cambio medio de brillo y considera movimiento si al menos el **8 %** de los píxeles cambia en **24 niveles** o más. Es comparación visual, no una predicción del MPU6050 ni un modelo entrenado para movimiento humano.

Límites:

- Máximo una foto **automática** cada **30 segundos**, compartido entre todos sus disparadores.
- Una captura por episodio de cada alerta; movimiento posterior sigue siendo un disparador independiente.
- Una planta inmóvil no repite por presencia; dos observaciones sin planta rearman la aparición.
- El intervalo y el episodio se consumen solo cuando la foto se guarda correctamente.
- Un solo proceso de cámara/análisis a la vez.
- Pausa al ocultar la pestaña; apagar la cámara o perder la pista de vídeo detiene el modo.
- Máximo **100 fotos**, **5 MiB por JPEG** y **50 MiB de imágenes por exportación**.
- Un error detiene el modo automático y muestra su motivo.

La restricción de 30 segundos es del modo automático, no una cuota para capturas manuales.

### 5. Clasificación preentrenada y Grad-CAM

El análisis ejecuta primero **CLIP ViT-B/32**, de `Xenova/clip-vit-base-patch32`, revisión `6b7c523703ae26e39be4b03774966f8571c7f523`, como prototipo experimental de evaluación visual general:

1. Recortar centralmente la imagen a un cuadrado, escalar a RGB `224×224` y normalizar con los parámetros CLIP.
2. Ejecutar el encoder ONNX de imagen y normalizar su vector de 512 dimensiones.
3. Compararlo por similitud coseno con vectores reales del encoder preentrenado de texto, preparados previamente para cuatro grupos de descripciones.
4. Mostrar aspecto saludable, posibles signos de enfermedad, deterioro foliar visible o estado incierto.
5. Abstenerse si la categoría principal es fuera del alcance, la similitud es `<0,25`, la puntuación relativa `<0,75` o el margen `<0,15`.
6. Guardar la evaluación general, método, revisión y duración aparte de la etiqueta humana y del resultado Swin. Exportarla en `estado_visual_general` y `evaluacion_visual_json`.

Las categorías son **descripciones zero-shot**, no clases aprendidas mediante entrenamiento supervisado de salud vegetal. Los umbrales no son precisión ni confianza calibrada. Enfermedad y deterioro pueden coexistir; una foto no confirma salud, enfermedad ni causa del daño. El detector de captura sigue limitado a plantas en maceta, aunque CLIP pueda evaluar imágenes de distintas plantas.

Después se ejecuta el análisis especializado siguiente. **El Grad-CAM de Swin no explica la evaluación CLIP**; la interfaz los identifica por separado.

La aplicación ejecuta Swin de `gianlab/swin-tiny-patch4-window7-224-finetuned-plantdisease`, revisión `40c6d98b4c29bb08f61776895ee0488d039988b0`. Los pesos y avisos se distribuyen con el sitio; no se consulta a un servidor para clasificar la foto.

Proceso implementado:

1. Recuperar la detección guardada; si falta, ejecutar SSD-MobileNet sobre el JPEG original. Sin planta detectada, mostrar el error y no ejecutar Swin ni generar Grad-CAM.
2. Seleccionar la planta en maceta de mayor puntuación y recortar su caja sin margen añadido. Convertir solo ese recorte a RGB `224×224`.
3. Aplicar normalización ImageNet y disposición CHW.
4. Ejecutar el modelo ONNX con WASM en un Web Worker.
5. Convertir los logits a puntuaciones relativas y mostrar las tres clases principales.
6. Seleccionar Grad-CAM para la clase principal y superponerlo al mismo recorte, conservando su relación de aspecto en pantalla.
7. Guardar predicción, mapa y procedencia del recorte sin modificar JPEG original, referencia manual ni etiqueta humana.

La caja puede incluir maceta y fondo; no es segmentación por píxel ni recorte automático de una hoja. Los mapas históricos sin metadatos de recorte se ocultan y requieren reanálisis. Nunca se usa la imagen completa como alternativa si no se detecta una planta. CLIP conserva su preprocesamiento central independiente; sus resultados y métricas no se alteran por este ajuste.

El modelo tiene **15 clases: 10 de Pimientos, 3 de papa y 2 de pimiento**. Incluye hojas saludables y ciertas enfermedades/plagas. Para Pimientos cubre mancha bacteriana, tizón temprano y tardío, moho, Septoria, ácaros, mancha objetivo y dos clases de virus, además de saludable.

Una puntuación principal inferior a **0,7** se muestra como incierta. Una clase principal ajena al Pimientos se indica explícitamente y no habilita ventilación por visión. El umbral no es una precisión medida del sistema ni una probabilidad clínica calibrada.

Grad-CAM es una cuadrícula **7×7**, de **49 valores**, calculada para `swin.layernorm`. Como el clasificador aplica promedio espacial y una capa lineal, se usa el gradiente analítico `W/49`:

```text
Grad-CAM = ReLU(sum_k(A_k * W_k / 49))
```

Se normaliza por su máximo y se interpola solo sobre el recorte de planta. Un mapa sin contribuciones se marca como no informativo. **El mapa explica la clasificación; no delimita lesiones ni demuestra enfermedad o deterioro foliar.**

#### Métricas y matriz de confusión con referencia manual

Cada foto puede recibir una referencia visual independiente de CLIP y de la etiqueta anterior del dataset: aspecto saludable, posibles signos de enfermedad o deterioro visible. El control **Revisar referencia de evaluación** muestra el JPEG original sin mapa; se recomienda anotar antes del análisis y sin copiar su salida. Los casos mixtos/no concluyentes y las fotos sin referencia se excluyen, al igual que las fotos con referencia pero sin CLIP.

La matriz compara tres filas de referencia con cuatro columnas de predicción, incluida incertidumbre. Calcula exactitud total, precisión/recall/F1 por clase y soporte, recall/F1 macro sobre clases representadas, F1 ponderado, cobertura, exactitud sin abstenciones y duración media CLIP. Una abstención cuenta como fallo y falso negativo de la clase de referencia; la cobertura se calcula sobre las fotos evaluadas. Sin denominador válido muestra **No disponible**, no cero ficticio.

Las referencias persisten con método y fecha sin reemplazar etiquetas o predicciones. El ZIP añade `referencia_visual`, `referencia_visual_json` y `evaluacion-modelo.json`, con conteos, métricas, revisión del modelo y fecha de exportación. [Fórmulas y procedimiento](../../../../../dashboard/README.md#métricas-con-referencia-visual-manual).

Procedimiento para obtener resultados propios:

1. Guardar una fotografía válida o abrir una fotografía anterior del dataset.
2. Abrir **Revisar referencia de evaluación** y examinar el JPEG original, preferiblemente antes del análisis.
3. Asignar una referencia visual sin copiar la predicción. Si hay enfermedad y deterioro indistinguibles, seleccionar **Mixto o no concluyente**; **Sin referencia** elimina la anotación.
4. Ejecutar **Analizar hoja** si falta el resultado CLIP y consultar la matriz y el soporte de cada clase.
5. Exportar las fotos y el CSV para obtener también el informe JSON.

Las exclusiones son mutuamente excluyentes: primero se identifica la falta de referencia, después una referencia mixta/no concluyente y finalmente la ausencia de CLIP. La cobertura y exactitud se calculan sobre los pares evaluables, no sobre todas las fotos guardadas. El JSON usa proporciones de 0 a 1 y `null` cuando no existe denominador; el panel muestra porcentajes y **No disponible**, respectivamente.

Son métricas de concordancia con una **revisión visual manual**, no precisión agronómica medida con diagnóstico experto. Muestras pequeñas, clases ausentes, fotos repetidas, copiar predicciones o excluir imágenes ambiguas introducen sesgo. Este panel no entrena el modelo ni modifica la ventilación.

### 6. Ventilación experimental después del análisis

Solo después de un análisis nuevo y guardado correctamente puede solicitarse `ON`, si se cumplen todas estas condiciones:

- Clase principal de Pimientos distinta de `Tomato_healthy`.
- Puntuación `>=0,7`.
- Evaluación general CLIP distinta de saludable e incierta; por sí sola no habilita órdenes.
- Conexión MQTT reciente y no futura.
- Telemetría con `simulation=true`.
- Temperatura y humedad disponibles.
- Ninguna orden pendiente.
- Ventilador actualmente apagado.

Una clase saludable no envía `OFF` ni `AUTO`: deja intacta la regulación ambiental. Una predicción incierta o de otra especie no envía órdenes. Si el ventilador ya está encendido, no se renueva el temporizador.

Las órdenes llevan ID, `boot` y referencia `ref_up`. El firmware verifica sesión, antigüedad y repetición, y responde mediante ACK. El panel espera telemetría para mostrar el estado real del actuador, no asume que una orden enviada fue aplicada.

El modo manual dura **3 minutos** y después vuelve a `AUTO`. La desconexión MQTT también devuelve el nodo al control automático. La prueba `CUT` interrumpe el Wi-Fi simulado durante **20 segundos**, sin desactivar la regulación local.

**Ventilar es una regla didáctica, no un tratamiento demostrado para enfermedades. No se controla un ventilador físico en esta implementación.**

### 7. Modelo ambiental y MPU6050

El detector ambiental es **estadístico y calibrable**, no preentrenado. Requiere confirmar al menos **60 lecturas normales distintas** que abarquen **5 minutos**, de la sesión actual y de una ventana de **30 minutos**.

Calcula medias y covarianza regularizada, y evalúa distancia de Mahalanobis al cuadrado. Usa el umbral teórico `9,21034` de chi-cuadrado con dos variables al 99 %. Una anomalía significa desviación respecto a la referencia aprendida, no enfermedad de la planta.

Este detector no genera órdenes de ventilación ni sustituye las alertas de umbral.

El MPU6050 mide aceleración X/Y/Z en **m/s²** y giro X/Y/Z en **rad/s**. Sus datos se muestran, conservan y exportan. **No activa fotos, alarmas de movimiento ni el ventilador.** Tampoco está implementado un modelo de movimiento entrenado sobre sus lecturas.

### 8. Persistencia y trazabilidad

Cada foto conserva el JPEG, fecha, etiqueta y snapshot de sensores. Puede añadir:

- Disparador: planta, movimiento, temperatura baja/alta o humedad baja/alta.
- Puntuación de movimiento visual y detección de planta.
- IDs de los episodios de temperatura/humedad.
- Predicciones, fuente/revisión del modelo, duración y Grad-CAM.
- Caja normalizada de planta, detector/revisión/puntuación, coordenadas y dimensiones del recorte en píxeles y tamaño del JPEG original en `vision.crop`.

La revisión de etiqueta y el guardado de predicciones preservan el resto del registro mediante actualización transaccional. Antes de escribir, se materializan los bytes del JPEG original en un Blob nuevo fuera de la transacción para evitar el rechazo de referencias Blob reutilizadas desde IndexedDB. No se recodifica el JPEG ni cambia el esquema del historial. La escritura vuelve a leer los metadatos actuales y rechaza el guardado si la foto fue eliminada durante la preparación; los errores no borran el registro.

Una captura cuyo JPEG no se puede leer puede restaurarse desde una copia original elegida y confirmada por el usuario, con escritura transaccional de ese único registro. Se valida el JPEG y sus dimensiones cuando existe un recorte previo; las dimensiones no prueban identidad. Se preservan los metadatos asociados, por lo que elegir otra imagen daría resultados engañosos. Sin copia no se pueden reconstruir los píxeles perdidos.

El ZIP mantiene los originales por etiqueta y un `manifest.csv`. Las columnas de procedencia incluyen `disparador`, `movimiento_visual`, `deteccion_planta_json`, `evento_temperatura`, `evento_humedad`, `gradcam_json` y `recorte_planta_json`.

Las fotografías históricas no se borran al cambiar la política. Una foto automática antigua sin planta puede analizarse de nuevo, pero no solicita ventilación. Las nuevas capturas sin planta están bloqueadas.

## Montaje de dispositivos en Wokwi

### A. Elegir la simulación correcta

| Proyecto | Alcance | Uso recomendado |
|---|---|---|
| [Wokwi publicado](https://wokwi.com/projects/477744536654042113) | Circuito anterior: DHT22, LCD, relé, LEDs y pulsadores; sin MPU6050. | Prueba básica de temperatura/humedad. No habilita ventilación por visión porque no declara `simulation=true`. |
| [wokwi/v4-sensors/](../../../../../wokwi/v4-sensors/) | Circuito ampliado con MPU6050 y telemetría compatible con el tablero. | Simulación principal para FitoLens con webcam del portátil. |
| [wokwi/v4-vision/](../../../../../wokwi/v4-vision/) | Nodo preparado para un modelo Edge Impulse y una imagen embebida. | Desarrollo opcional; no sustituye la webcam y no tiene un modelo listo por defecto. |

**Detén la simulación antigua antes de arrancar v4-sensors.** Ambos usan el mismo tópico público y el tablero no separa simultáneamente sus dispositivos. Cambiar el nombre de un proyecto Wokwi no cambia los tópicos del firmware.

### B. Materiales virtuales de v4-sensors

El montaje está definido en [diagram.json](../../../../../wokwi/v4-sensors/diagram.json).

| Cantidad | Dispositivo |
|---|---|
| 1 | ESP32 DevKit C v4. |
| 1 | DHT22 para temperatura y humedad relativa del aire. |
| 1 | MPU6050 para aceleración y giro. |
| 1 | LCD 20×4 con interfaz I2C, dirección configurada `0x27`. |
| 1 | Módulo relé simulado. |
| 1 | LED verde como indicador de ventilación. |
| 1 | LED rojo como indicador de alarma de humedad/sensor. |
| 3 | Pulsadores `AUTO`, `ON` y `OFF`. |
| 1 | Resistencia de `10 kΩ` para pull-up del DHT22. |
| 2 | Resistencias de `330 Ω` para los LEDs. |

No hay motor ni cámara física dentro de este circuito.

### C. Cableado exacto

| Módulo/pin | Conexión en el ESP32 o circuito | Explicación |
|---|---|---|
| DHT22 VCC | `3V3` | Alimentación del sensor virtual. |
| DHT22 GND | `GND.1` | Tierra común. |
| DHT22 SDA/datos | `GPIO 15` | Señal de datos DHT; aunque Wokwi la llama SDA, no pertenece al bus I2C. |
| Resistencia `10 kΩ` | Entre DHT22 VCC y datos | Pull-up del DHT22. |
| MPU6050 VCC/GND | `3V3` / `GND.1` | Alimentación y tierra. |
| MPU6050 SDA/SCL | `GPIO 21` / `GPIO 22` | Bus I2C compartido con LCD; `mpu.begin()` usa su dirección predeterminada `0x68`. |
| LCD VCC/GND | `3V3` / `GND.1` | Así está definido el circuito v4; el circuito anterior alimenta LCD desde 5 V. |
| LCD SDA/SCL | `GPIO 21` / `GPIO 22` | Bus I2C; dirección `0x27`, dimensiones 20×4. |
| Relé VCC/GND | `5V` / `GND.2` | Alimentación del módulo virtual. |
| Relé IN | `GPIO 26` | Salida de control. |
| Relé COM | `3V3` | Alimentación del circuito indicador. |
| Relé NO | Resistencia `330 Ω` y ánodo del LED verde | Contacto normalmente abierto; indica ventilación. |
| LED verde cátodo | `GND.2` | Retorno del indicador. |
| LED rojo ánodo | `GPIO 27` mediante resistencia `330 Ω` | Indicador de alarma del nodo. |
| LED rojo cátodo | `GND.2` | Retorno del indicador. |
| Pulsador AUTO | Entre `GPIO 18` y `GND.1` | `INPUT_PULLUP`, pulsación activa en LOW; tecla `A`. |
| Pulsador ON | Entre `GPIO 19` y `GND.1` | Encendido manual; tecla `E`. |
| Pulsador OFF | Entre `GPIO 23` y `GND.1` | Apagado manual; tecla `P`. |
| Monitor serie | TX/RX del ESP32 al monitor de Wokwi | Velocidad `115200` baudios. |

Estos valores describen el **montaje virtual**, no una validación eléctrica para montarlo físicamente. Una placa real requiere revisar tensiones, niveles lógicos y cada módulo. No conectar cargas de red ni equipos reales a este prototipo.

### D. Preparar archivos y bibliotecas

Archivos principales:

- [sketch.ino](../../../../../wokwi/v4-sensors/sketch.ino): firmware.
- [diagram.json](../../../../../wokwi/v4-sensors/diagram.json): dispositivos y conexiones.
- [libraries.txt](../../../../../wokwi/v4-sensors/libraries.txt): bibliotecas para Wokwi.
- [platformio.ini](../../../../../wokwi/v4-sensors/platformio.ini): compilación Arduino/ESP32.
- [wokwi.toml](../../../../../wokwi/v4-sensors/wokwi.toml): binario y ELF usados por la extensión.

Bibliotecas: PubSubClient, ArduinoJson, DHT sensor library for ESPx, Adafruit MPU6050, Adafruit Unified Sensor, Adafruit BusIO y LiquidCrystal I2C.

Para la simulación no se necesita un archivo Wi-Fi privado ni certificados AWS. Seleccionar `esp32dev`, **no** el entorno `physical`. El segundo exige configuración privada y sirve para otro escenario.

### E. Ejecutar en VS Code

1. Disponer de VS Code, Wokwi para VS Code y PlatformIO Core o la extensión PlatformIO. Wokwi puede requerir una cuenta/licencia según su modalidad.
2. Desde la raíz del repositorio, compilar el entorno virtual con PlatformIO:

   ```bash
   pio run -d wokwi/v4-sensors -e esp32dev
   ```

   Si se utiliza el entorno Python local que ya contiene PlatformIO:

   ```bash
   .venv/bin/pio run -d wokwi/v4-sensors -e esp32dev
   ```

   Son dos alternativas para la misma compilación, no dos pasos obligatorios.
3. Abrir la carpeta `wokwi/v4-sensors` como proyecto en una segunda ventana de VS Code para que `wokwi.toml` esté en la raíz de esa ventana.
4. Comprobar que la compilación produjo:

   ```text
   .pio/build/esp32dev/firmware.bin
   .pio/build/esp32dev/firmware.elf
   ```

5. Ejecutar **Wokwi: Start Simulator**. Revisar el monitor serie y esperar la conexión al MQTT de pruebas.
6. En la ventana del repositorio principal, iniciar el tablero:

   ```bash
   cd dashboard
   npm ci
   npm run dev
   ```

7. Abrir la dirección que indique Vite, normalmente `http://127.0.0.1:5175/`. También puede usarse [el tablero publicado](https://sleusson.github.io/savia-2/).
8. Comprobar lecturas recientes, temperatura, humedad y vectores MPU6050 antes de activar la cámara.

No es necesario volver a ejecutar `npm ci` si las dependencias correctas ya están instaladas. Si ya existe un servidor de desarrollo, reutilizarlo.

### F. Alternativa en el editor web de Wokwi

1. Crear una simulación ESP32 propia, sin modificar el proyecto público anterior.
2. Copiar el contenido del firmware y del diagrama v4 a los archivos correspondientes del nuevo proyecto.
3. Añadir las bibliotecas indicadas, mediante el gestor de bibliotecas o el archivo de bibliotecas del proyecto.
4. Arrancar y revisar Wi-Fi/MQTT en el monitor serie.
5. Detener cualquier otra simulación que publique en el mismo tópico.

El identificador del nuevo proyecto web **no sustituye automáticamente** la raíz MQTT fija del firmware ni el enlace Wokwi del tablero. Para aislar otro equipo habría que cambiar los tópicos de ambos lados de forma coherente. No publicar credenciales en Wokwi.

### G. Conectar la webcam del portátil

1. Mantener una sola simulación de sensores activa.
2. En FitoLens pulsar **Activar cámara** y aceptar el permiso.
3. Colocar una planta en maceta en el encuadre, con iluminación suficiente.
4. Probar una captura manual; sin detección de planta, no se guardará.
5. Marcar **Captura automática solo con planta** para los disparadores automáticos.
6. Mantener visible la pestaña y esperar la descarga inicial de los modelos.

La descarga inicial aproxima **9 MiB** para detección, **85 MiB** para CLIP y **30 MiB** para Swin, además del motor WASM. CLIP y Swin se cargan al analizar; el tiempo depende de red y equipo. La descarga de modelos no significa que las fotos salgan del navegador.

### H. Prueba funcional propuesta

Esta tabla es un procedimiento de demostración, **no una afirmación de que todas estas pruebas ya se ejecutaron en Wokwi en vivo**.

| Acción | Resultado esperado |
|---|---|
| Inicio con `24 °C / 65 %`, modo AUTO | Sin alerta ambiental del tablero; ventilación apagada. |
| Cambiar DHT22 a `31 °C / 65 %` | Encendido por la regla local; no alerta de temperatura `<20/>60`. |
| Bajar a `28 °C` después del caso anterior | Ventilación permanece encendida por histéresis. |
| Bajar a `26 °C` | Apagado local. |
| Seleccionar `19 °C / 65 %` con cámara apagada | Alerta de temperatura visible; ninguna foto. LED rojo puede seguir apagado. |
| Mantener `19 °C`, activar cámara/automático y mostrar un objeto no vegetal | Alerta visible; ninguna foto. |
| Colocar una planta detectable mientras sigue la alerta | Captura y análisis, sujetos al intervalo de 30 s. |
| Seleccionar `24 °C / 45 %` | Alerta de humedad y LED rojo; foto solo con planta y modo automático. |
| Seleccionar `19 °C / 45 %` | Dos alertas; una misma foto puede registrar ambos episodios. |
| Seleccionar `24 °C / 90 %` | Alerta de humedad alta y posible captura con planta. |
| Probar exactamente `20/60 °C` y `50/85 %` | Sin alerta del tablero por esos límites exactos. |
| Cambiar valores del MPU6050 | Nuevos vectores en pantalla; no captura causada por el MPU. |
| Pulsar AUTO, ON y OFF | Cambio de modo local; el manual vuelve a AUTO tras 3 minutos. |
| Activar la prueba CUT desde el tablero | Wi-Fi simulado interrumpido 20 s; control local sigue en AUTO. |
| Ocultar la pestaña | Captura automática pausada. |

La regulación ambiental puede encender el indicador aunque el clasificador considere saludable una hoja. El resultado saludable **no anula** la regla local de temperatura.

### I. Problemas frecuentes

| Problema | Qué revisar |
|---|---|
| No aparecen lecturas | Simulador arrancado, Wi-Fi virtual, monitor serie y disponibilidad del broker público. |
| No aparecen datos MPU6050 | Usar v4-sensors, no el proyecto anterior; revisar SDA 21, SCL 22 y el mensaje de inicialización. |
| No funciona la pantalla | LCD I2C 20×4, dirección `0x27`, cableado y bibliotecas. |
| No se guarda una foto | Permiso, vídeo listo, detección de planta en maceta, almacenamiento y límite de fotos. |
| Alerta sin foto | Planta ausente, cámara/automático apagados, pestaña oculta, lectura antigua o intervalo aún pendiente. |
| No se solicita ventilación por visión | Incertidumbre, clase ajena al Pimientos, falta de `simulation=true`, datos no recientes, sensor inválido, orden pendiente o ventilador ya encendido. |
| Se mezclan lecturas | Más de un simulador publica en el mismo tópico fijo. Detener el anterior. |
| El binario no se encuentra | Compilar `esp32dev` y abrir como proyecto la carpeta que contiene el `wokwi.toml` correcto. |
| AWS aparece sin configurar | La ruta principal de MQTT/webcam no necesita AWS; la tarjeta de nube requiere despliegue y URL propios. |

## Integraciones opcionales y límites actuales

### AWS, MCP y cámara física

- [La plantilla AWS v4](../../../../../aws/v4-serverless.yaml) prepara IoT Core, DynamoDB, Lambda de ingesta/consulta/alertas y una API pública de lectura. Telegram requiere su configuración específica. No se activa por escribir este documento.
- [El gateway MCP](../../../../../mcp-gateway/savia_mcp.py) consulta por stdio información recibida de los tópicos AWS mediante certificados. No es el canal de control del tablero MQTT público.
- El perfil físico de sensores incluye un MCP HTTP de lectura en una LAN privada; no está habilitado en la simulación `esp32dev`.
- [ESP32-CAM](../../../../../hardware/esp32-cam/) contiene una ruta de adquisición JPEG física distinta de la webcam. Su preparación no demuestra inferencia en la placa.
- El [nodo v4-vision](../../../../../wokwi/v4-vision/) usa una imagen embebida y requiere `plant_health_inferencing.h` y `plant_image.h`. Sin esos elementos informa `NOT_DEPLOYED`, no genera una clasificación inventada. Su diagrama solo incluye ESP32, LED y resistencia, sin cámara.

No introducir contraseñas, certificados, claves privadas o tokens en proyectos públicos. `simulation=true` no autentica dispositivos; el broker compartido no debe controlar equipos reales. Una Function URL pública y CORS no son un mecanismo de autorización para datos sensibles.

### Salud, enfermedad y deterioro foliar de cualquier planta

El alcance solicitado posteriormente es analizar **cualquier planta** y distinguir salud, enfermedad y **deterioro general por sequedad, amarillamiento, necrosis o daño físico**.

**Se implementó un prototipo preentrenado CLIP, no un diagnóstico universal validado.** Produce las cuatro evaluaciones visuales descritas anteriormente sin reemplazar el Swin de 15 clases ni inventar una clase supervisada de deterioro. Tampoco un mapa Grad-CAM ni una anomalía ambiental justifican un diagnóstico confirmado.

Para validar el nuevo alcance será necesario reunir datos representativos, definir etiquetas coherentes y evaluar o entrenar un modelo especializado con evaluación independiente. Enfermedad y deterioro pueden coexistir; no debe suponerse que son categorías excluyentes sin definir antes la anotación. Deben contemplarse también imágenes no vegetales, especies no conocidas e incertidumbre.

## Evidencia y estado de verificación

- La implementación de referencia se publicó con [el despliegue Pages 46097464771](https://github.com/sleusson/savia-2/actions/runs/46097464771), completado correctamente para el commit `6f248d0f4f2e7407034096905a5fc57efd643414`. El HTML público y los hashes SHA-256 de [JavaScript](../../../../../assets/index-J4QYA9LG.js) y [CSS](../../../../../assets/index-DLGRPPU4.css) coincidieron con la compilación verificada.
- La base funcional pasó **43 pruebas**; la ampliación CLIP pasó **48 pruebas** y la evaluación con referencia manual **51 pruebas**, comprobación TypeScript y compilación de producción.
- El recorte amplió la suite a **53 pruebas**. En navegador con inferencia real, un JPEG de 640×426 produjo un recorte y mapa de 236×266; los píxeles normalizados enviados a Swin coincidieron con un recorte independiente (diferencia máxima `1.19e-7`). Se verificaron persistencia, rechazo sin planta y ocultación de mapas históricos sin recorte, sin webcam real ni órdenes al broker.
- Se probó el navegador con cámara canvas y MQTT interceptado: alertas visibles sin planta y cero fotos; detección positiva real de una planta de ejemplo; una foto para dos alertas; captura posterior por humedad; rechazo manual sin planta y aceptación manual con planta.
- Se observaron resultados Swin con **49 valores Grad-CAM**, conservación de IDs de alerta y ausencia de desbordamiento a **390 px**.
- El prototipo CLIP se ejecutó realmente en producción: aspecto saludable para una planta de ejemplo y posibles signos de enfermedad para hojas con tizón; un esqueleto de hoja seca y una imagen vacía dieron incertidumbre. Una hoja con clorosis también dio posible enfermedad, sin determinar su causa. Son ejemplos funcionales, no métricas ni diagnósticos validados; [fuentes y límites](../../../../../dashboard/public/models/plant-health-clip-6b7c523/README.md#verificación-en-navegador).
- La evaluación general conservó la etiqueta humana, persistió tras recargar y se incluyó en el ZIP generado desde la interfaz junto al resultado Swin y su mapa. La vista de 390 px no desbordó.
- Con registros sintéticos se verificaron la matriz y las métricas exactas, edición/eliminación y exclusión de referencias, persistencia, informe JSON y tablas desplazables a 390 px. Esos conteos de prueba no son métricas del cultivo; las referencias/predicciones reales del usuario no se cambiaron.
- Después de eliminar las nueve fotografías de prueba, la compilación final mostró cero pares evaluables, **No disponible** para exactitud y ninguna matriz con datos ficticios. Solo se eliminaron registros propios de la prueba y se detuvo su servidor temporal.
- Los modelos se ejecutaron realmente en esas pruebas, pero la cámara y la telemetría eran fixtures. No se activó la webcam real del usuario ni se enviaron órdenes al broker durante la verificación.
- La documentación registra compilaciones anteriores del nodo virtual y de perfiles físicos. **Compilar no demuestra funcionamiento eléctrico ni comunicación en una placa real.**
- Sigue pendiente la demostración completa en vivo de **Wokwi v4 → tablero → detección/análisis → orden → ACK** y la evaluación de precisión con un dataset propio.

Este documento es explicativo: no cambia el firmware, los modelos ni la política de captura. Los diagramas describen rutas implementadas o identificadas expresamente como opcionales, no resultados nuevos de despliegue.

## Referencias del proyecto

- [README general](../../../../../README.md).
- [Funcionamiento y límites del dashboard](../../../../../dashboard/README.md).
- [Actividad 4 y perfiles físicos](../../../../../actividad4/README.md).
- [Configuración Vite](../../../../../dashboard/vite.config.ts).
- [Dependencias del dashboard](../../../../../dashboard/package.json).
- [Montaje v4-sensors](../../../../../wokwi/v4-sensors/diagram.json).
- [Configuración PlatformIO v4-sensors](../../../../../wokwi/v4-sensors/platformio.ini).
- [Guía AWS](../../../../../aws/README.md).
