# Guion de sustentación de FitoLens

**Duración total:** 10 minutos, incluida la demostración.  
**Cultivo:** pimiento morrón, también conocido como pimentón.  
**Presenta:** Sidney Leonardo Leusson Angulo.  
**Asignatura:** Inteligencia Artificial Aplicada a Internet de las Cosas.  
**Docente:** Jhorman Andrés Villanueva Vivas.  
**Versión:** 28 de noviembre de 2026.

El propósito es explicar el prototipo implementado, mostrar su funcionamiento y defender sus resultados. Los párrafos en bloque de cita son el texto para decir; las indicaciones de pantalla son apoyos para el expositor y no se leen. Las preguntas y el plan alternativo quedan fuera de los diez minutos.

## Distribución de los diez minutos

| Tiempo | Bloque | Qué mostrar |
|---|---|---|
| 00:00 a 00:45 | Presentación | Portada o inicio de FitoLens |
| 00:45 a 01:30 | Problema y objetivo | Vista general del tablero |
| 01:30 a 02:30 | Arquitectura | Simulación y navegador |
| 02:30 a 03:30 | Reglas de control y alertas | Sensores, ventilación y actividad |
| 03:30 a 04:45 | Modelos de visión | Fotografía, CLIP y Swin con Grad-CAM |
| 04:45 a 07:15 | Demostración | Telemetría, alertas, foto y exportación |
| 07:15 a 08:45 | Métricas y resultados | Evaluación con referencia manual |
| 08:45 a 10:00 | Validación, límites y cierre | Resultados y siguientes pasos |

## Preparación antes de empezar

- Abre [FitoLens](https://sleusson.github.io/savia-2/) y deja visible el indicador de conexión. Para las alertas, debe indicar **En vivo**.
- Usa una sola simulación. El [proyecto Wokwi publicado](https://wokwi.com/projects/477744536654042113) sirve para la demo ambiental básica. Para MPU6050 y la marca `simulation=true`, prepara la versión del repositorio `wokwi/v4-sensors/`; no ejecutes ambas a la vez porque comparten tópico MQTT.
- Deja el ambiente inicial en **25 °C y 65 %**, con modo **Automático**. Mantén la cámara apagada al demostrar que las alertas no dependen de ella.
- Ten una planta de pimiento morrón en maceta, con buena iluminación, y una fotografía propia ya guardada y analizada. Ejecuta los modelos antes de exponer para completar su primera descarga. Examina la foto y asigna la referencia manual sin copiar la predicción.
- Ten abierta la captura de métricas compartida el 27 de noviembre como evidencia anterior del prototipo, además del ZIP exportado. No la presentes como una evaluación del nuevo cultivo de pimiento.
- Ensaya con cronómetro. Demuestra la ventilación por temperatura: la automatización por visión del software actual no está habilitada para pimiento.

## Guion para decir

### Presentación de 00:00 a 00:45

**Pantalla:** inicio de FitoLens. Señala el nombre del proyecto y el acceso a la simulación.

> Buen día. Mi nombre es Sidney Leonardo Leusson Angulo y presento FitoLens, un prototipo académico que integra monitoreo ambiental, control local y análisis visual de plantas. El nuevo caso de aplicación es un invernadero de pimiento morrón, conocido también como pimentón. El sistema permite observar temperatura y humedad del aire, registrar eventos y analizar fotografías desde el navegador. Explicaré su arquitectura, mostraré las reglas de funcionamiento y presentaré los resultados del prototipo, incluyendo los casos en los que el modelo no produce una clasificación concluyente.

### Problema y objetivo de 00:45 a 01:30

**Pantalla:** vista general de sensores, cámara y actividad.

> El problema es cómo reunir la información ambiental y la observación visual del pimiento en un mismo flujo de seguimiento. Una medición aislada no muestra qué ocurrió antes ni permite relacionar fácilmente una fotografía con las condiciones del momento. El objetivo de FitoLens es construir ese registro: recibir lecturas, aplicar reglas locales, conservar evidencia y comparar los resultados de visión con una revisión humana. El alcance es un prototipo experimental; todavía no se ha medido su impacto sobre la producción de pimiento.

### Arquitectura de 01:30 a 02:30

**Pantalla:** abre la simulación y el tablero en dos ventanas. Si usas el diagrama del repositorio, muestra solo la ruta principal.

> La arquitectura tiene dos entradas. La primera es el ESP32 simulado en Wokwi, que obtiene temperatura y humedad del DHT22 y publica las lecturas mediante MQTT. El navegador se suscribe al broker y actualiza el tablero. En la versión ampliada también se incorporan aceleración y giro con MPU6050. La segunda entrada es la cámara real del portátil. Sus fotografías se procesan localmente en el navegador con ONNX Runtime Web. IndexedDB conserva las lecturas recibidas, los eventos, las imágenes y sus resultados. Después puedo exportarlos como ZIP, CSV y JSON. GitHub Pages distribuye la aplicación y los modelos. La ruta de AWS está definida por separado y no debe confundirse con este almacenamiento local.

### Reglas de control y alertas de 02:30 a 03:30

**Pantalla:** tarjetas de temperatura, humedad, ventilación y sección **Actividad**.

> El control ambiental se ejecuta en el ESP32. En modo automático, la ventilación se enciende cuando la temperatura supera 30 grados y se apaga cuando baja de 27. Entre esos valores conserva su estado; esta histéresis evita cambios continuos alrededor de un solo umbral. Por separado, el navegador muestra alertas cuando la temperatura baja de 20 o supera 60 grados, y cuando la humedad baja de 50 o supera 85 por ciento. Cada entrada y recuperación se registra como evento. Las alertas funcionan con la cámara apagada y requieren lecturas recientes. Estos umbrales conservan la configuración didáctica anterior; no son recomendaciones agronómicas validadas para pimiento. En Wokwi, los indicadores representan la actuación, no un ventilador físico.

### Modelos de visión de 03:30 a 04:45

**Pantalla:** una fotografía válida, su evaluación general y el mapa especializado.

> La visión utiliza tres componentes. SSD-MobileNet detecta una planta en maceta antes de guardar capturas nuevas. CLIP compara la imagen con descripciones de aspecto saludable, enfermedad, deterioro y contenido fuera del alcance, y puede responder incierto. Swin conserva quince clases de Pimientos, papa y pimiento; para pimiento solo incluye hoja saludable y mancha bacteriana. Analiza el recorte de la planta detectada y genera un mapa Grad-CAM que muestra contribuciones a su clasificación. Ese mapa no explica CLIP ni confirma una lesión. Las referencias humanas y las predicciones se guardan por separado. Utilizamos modelos preentrenados, sin entrenamiento propio del cultivo. Que Swin incluya dos clases de pimiento permite estudiar este caso, pero no acredita su precisión ni cubre todas sus enfermedades.

### Demostración de 04:45 a 07:15

**Regla para la demo:** espera a observar cada resultado antes de describirlo como ocurrido. Si no llega la lectura o falla la cámara, usa el plan alternativo del final.

#### Conexión de 04:45 a 05:10

**Acción:** con la simulación elegida en marcha, espera **En vivo** y muestra 25 °C y 65 %. La cámara permanece apagada.

> Aquí verifico que llegan lecturas nuevas. El estado En vivo es importante porque una lectura retenida o antigua no debe activar una alerta nueva.

#### Ventilación de 05:10 a 05:40

**Acción:** en modo **Automático**, lleva el DHT22 a 31 °C; espera la actualización y observa el indicador de ventilación. Baja a 26 °C y espera el apagado. Conserva 65 % de humedad.

> Al superar 30 grados se activa la ventilación local. Al bajar de 27 se desactiva. La decisión la toma el ESP32 y el tablero muestra el estado recibido.

#### Alertas de 05:40 a 06:10

**Acción:** ajusta 19 °C y 45 %. Espera ambos banners, abre **Actividad → Alertas** y muestra sus eventos. Regresa a 25 °C y 65 % para mostrar la recuperación.

> Ahora observo las dos alertas con la cámara apagada. Al recuperar el rango, los banners desaparecen y quedan los eventos para consultar lo ocurrido.

#### Fotografía de 06:10 a 06:55

**Acción:** activa la cámara solo para esta parte. Presenta la planta de pimiento morrón en maceta y realiza una captura si el detector la acepta. Muestra la foto original, la referencia manual y los resultados de una captura ya preparada. Si ejecutas **Analizar hoja**, espera su finalización antes de atribuirle un resultado.

> La fotografía queda asociada a su fecha y a la lectura ambiental disponible. Aquí distingo la evaluación general CLIP del análisis especializado Swin y su mapa Grad-CAM.

**Si muestras el análisis preparado:** di «Este análisis se ejecutó antes de la exposición y está conservado en el historial local». No lo presentes como una inferencia ejecutada en ese instante.

#### Exportación de 06:55 a 07:15

**Acción:** pulsa **Exportar fotos y CSV**. Muestra el ZIP y ubica las fotografías, `manifest.csv` y `evaluacion-modelo.json`.

> La exportación conserva las imágenes, los datos asociados y el informe de evaluación, para poder revisar la evidencia fuera del tablero.

### Métricas y resultados de 07:15 a 08:45

**Pantalla:** sección **Métricas y matriz de confusión de CLIP**. Identifica la captura anterior del prototipo; no la atribuyas al nuevo cultivo de pimiento.

> Para evaluar CLIP comparo su predicción con una referencia visual manual de la misma fotografía. Se requieren una referencia concluyente y un análisis guardado; la etiqueta del dataset no sustituye esa referencia. En una captura anterior del prototipo aparecen cuatro fotos evaluadas y cuatro resultados inciertos. La cobertura y la exactitud total son cero por ciento porque el modelo se abstuvo en las cuatro; la exactitud sin abstenciones no está disponible. La inferencia media fue de 202 milisegundos, sin descarga ni preprocesamiento. Estos datos documentan una limitación del prototipo anterior y no constituyen una evaluación del cultivo de pimiento. Para el nuevo caso necesitamos fotografías identificadas, referencias verificadas y una evaluación independiente. La matriz permite registrar las abstenciones sin forzar respuestas ni modificar etiquetas para mejorar las cifras.

**Evidencia anterior del prototipo, no métricas del cultivo de pimiento:**

| Indicador | Valor observado |
|---|---|
| Fotos evaluadas | 4 |
| Resultados inciertos | 4 |
| Exactitud total | 0,0 % |
| Cobertura sin abstención | 0,0 % |
| Exactitud sin abstenciones | No disponible |
| Inferencia media de CLIP | 202,0 ms |
| Fotografías excluidas | 0 |

### Validación y cierre de 08:45 a 10:00

**Pantalla:** vuelve a la vista general o muestra el repositorio.

> La versión del software usada como base pasó 53 pruebas automatizadas, comprobación de tipos y compilación de producción. En Chromium y WebKit se verificaron almacenamiento, métricas, banners y eventos con datos de prueba y MQTT interceptado. También se corrigieron fallos de lectura de fotografías y paquetes atrasados. Estas pruebas verifican funciones del software; no demuestran precisión sobre pimiento. El siguiente paso es reunir fotografías de ese cultivo, verificar las referencias, calibrar los criterios y evaluar con plantas y sesiones independientes. También falta validar los umbrales ambientales para la variedad elegida. La integración en placas físicas, los modelos Edge y la automatización por visión para pimiento requieren desarrollo y validación adicional. El aporte de FitoLens es una base trazable que reúne sensores, fotografías y resultados para evaluar el nuevo caso de forma reproducible. Gracias.

## Preguntas frecuentes para la sustentación

### Por qué se eligió pimiento morrón

Pimiento y Pimientos pertenecen a la familia Solanaceae y admiten cultivo bajo cubierta. Además, Swin ya contiene dos clases de pimiento: saludable y mancha bacteriana. Esta coincidencia no implica que compartan exactamente las mismas necesidades ambientales ni valida el modelo para el cultivo elegido.

### Dónde se ejecuta la inteligencia artificial

Los modelos de la demo se ejecutan en el navegador, mediante ONNX Runtime Web y un Web Worker. La cámara del portátil proporciona las imágenes. Esta ejecución no demuestra inferencia en una ESP32-CAM.

### Qué modelos entrenó el proyecto

SSD-MobileNet, CLIP y Swin son preentrenados. El detector ambiental es estadístico y calibrable: requiere al menos 60 lecturas normales durante cinco minutos. El entrenamiento de modelos propios y su evaluación independiente siguen pendientes.

### Por qué CLIP devuelve incierto

La aplicación se abstiene si gana «fuera del alcance», la similitud es menor de 0,25, la puntuación principal es menor del 75 % o la diferencia entre las dos primeras categorías es menor de 15 puntos porcentuales. Son reglas del prototipo sin calibración con el cultivo. El motivo de cada foto se determina revisando sus candidatos guardados.

### Qué significan los porcentajes y Grad-CAM

Los porcentajes son puntuaciones relativas, no probabilidades clínicas o agronómicas calibradas. Grad-CAM representa contribuciones a la clase predicha por Swin sobre el recorte analizado. Una región resaltada no confirma una lesión ni su causa.

### Si una foto de pimiento enfermo enciende el ventilador

La regla experimental del software actual está restringida a clases de Pimientos. Una predicción de pimiento no activa ventilación por visión. En esta sustentación se demuestra la ventilación ambiental por temperatura; la automatización visual para pimiento requiere una adaptación posterior y validación.

### Qué datos mide el DHT22

Temperatura y humedad relativa del aire. No mide humedad del suelo, nutrientes ni salud de la planta. El clima de Open-Meteo es una estimación exterior y se presenta separado de los datos del invernadero.

### Qué demuestra que el proyecto tenga 53 pruebas

Que se verificaron comportamientos de software, como contratos de datos, umbrales, reglas de captura, métricas y exportación. El número de pruebas no equivale a precisión del modelo ni sustituye una demostración con el dispositivo.

### Dónde quedan las fotos y qué aporta AWS

En la demo actual, las fotos y el historial del tablero quedan en IndexedDB del navegador. La exportación es local. El repositorio contiene rutas AWS separadas y evidencia fechada de prácticas anteriores; eso no acredita una integración nueva de AWS IoT Core y DynamoDB operando hoy. La tarjeta AWS necesita su despliegue y URL propios.

### Qué ocurre si se pierde Internet

El firmware conserva su regulación ambiental local mientras el dispositivo y sus sensores continúen funcionando. El tablero deja de mostrar datos en vivo y suspende alertas activas cuando las lecturas caducan. Se mantienen los registros recibidos y guardados; no se garantiza recuperar todas las muestras emitidas durante una desconexión.

### Cómo se utiliza MCP en el proyecto

El repositorio incorpora un gateway MCP para consultar datos y un perfil físico con un servicio de lectura en la red local. Son componentes adicionales: no constituyen el canal de control del tablero ni prueban que la cámara física ya esté integrada.

## Qué hacer si falla la demostración

### Wokwi no conecta o el tablero no indica En vivo

Di: «La conexión de la simulación no está entregando lecturas nuevas en este momento. Mostraré la evidencia preparada e identificaré su fecha; no la presentaré como telemetría en vivo». Usa la captura o el CSV correspondiente y continúa con la arquitectura y las reglas.

### No aparece una alerta

Comprueba el estado En vivo, los valores y su actualización. Para ambos banners usa 19 °C/45 % o 61 °C/90 %. Los límites exactos no disparan la regla. Una lectura histórica o retenida no activa una alerta nueva. No dependas del LED rojo del circuito para demostrar todas las alertas de temperatura del navegador.

### La cámara no detecta la planta o el análisis tarda

Usa la fotografía propia de pimiento ya preparada y declara que su análisis estaba guardado. El detector exige una planta en maceta; una hoja suelta puede no cumplir la condición. La primera descarga de los modelos requiere tiempo y conexión.

### CLIP responde incierto o las métricas son cero

Muestra el resultado tal como está. Explica la abstención, la cobertura y los criterios de aceptación. No cambies una referencia humana ni reduzcas los umbrales durante la exposición para obtener una cifra más favorable.

### Se solicita una evidencia de AWS o hardware físico

Presenta solo la evidencia fechada correspondiente y explica su alcance. Para la Actividad 4, las plantillas, las compilaciones y las pruebas simuladas no sustituyen la verificación del recorrido completo con sensores, red y placas físicas.

## Apoyos del proyecto

- [Aplicación FitoLens](https://sleusson.github.io/savia-2/).
- [Simulación ambiental publicada](https://wokwi.com/projects/477744536654042113).
- [Arquitectura y montaje](../.github/modernize/assessment/engines/facts/architecture-diagram.md), con los diagramas y las diferencias entre simulaciones.
- [Funcionamiento del dashboard](../dashboard/README.md), con las validaciones y límites actuales.
- [Estado de la Actividad 4](../actividad4/README.md), con AWS, MCP y hardware pendiente de validar.
- [Reglas de CLIP](../dashboard/lib/plant-health.ts) y [evaluación de métricas](../dashboard/lib/plant-health-evaluation.ts).
- [Reglas de alertas](../dashboard/lib/temperature-alert.ts) y [ventilación por visión](../dashboard/lib/vision-ventilation.ts).
- [Cultivo de pimiento bajo cubierta, RHS](https://www.rhs.org.uk/vegetables/peppers/grow-your-own), como respaldo de la elección del cultivo; no valida los umbrales del prototipo.
- [Familias de cultivos hortícolas, Universidad de California](https://ucanr.edu/sites/default/files/2020-12/117374.pdf), página 6, donde pimiento y Pimientos figuran como Solanaceae.

La evidencia visual de cuatro abstenciones corresponde a la captura de pantalla compartida el 27 de noviembre de 2026 a las 11:50 p. m. Se conserva como antecedente del prototipo, sin atribuirle fotografías ni resultados de pimiento que no han sido verificados.
