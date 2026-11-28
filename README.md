# FitoLens | Visión de plantas y ambiente

Proyecto académico de **Inteligencia Artificial Aplicada a Internet de las Cosas**. Simulamos un ESP32 con sensor DHT22 para registrar la temperatura y la humedad relativa del **aire** en un invernadero de tomates. El ESP32 aplica una regla local de ventilación; un LED representa el actuador.

**Equipo:** Natalia Hernández Piedrahita, Sidney Leonardo Leusson Angulo, José Fernando Luque Cajiao y Jarvin David Alvarado Garcés.  
**Docente:** Jhorman Andrés Villanueva Vivas.

[Simulación en Wokwi](https://wokwi.com/projects/477744536654042113) · [Tablero FitoLens](https://sleusson.github.io/savia-2/) · [Implementación y evidencia](CHECKLIST_ENTREGA_PRACTICA_1.md)

El dashboard se llama ahora **FitoLens** (antes Savia IoT) y muestra una ilustración de análisis de una planta. Se conservan la URL pública y los identificadores técnicos para no perder fotos, historial ni compatibilidad con las actividades anteriores.

**Nueva actividad:** la [Práctica 2](practica2/README.md) desarrolla para el mismo invernadero un broker MQTT autenticado, almacenamiento en InfluxDB y CSV, y visualización con alertas en Grafana. La [prueba local](practica2/EVIDENCIA_LOCAL_2026-10-24.md) y la [prueba en AWS](practica2/EVIDENCIA_AWS_2026-10-24.md) están documentadas. La [copia de Wokwi de esta actividad](https://wokwi.com/projects/478779944323491841) envió siete lecturas a AWS durante una prueba temporal; la clave fue retirada del proyecto público y rotada al terminar.

## Relación con la Práctica 1

La [implementacion automatizada de la guia AWS](aws/README.md) permite crear la pila, instalar Ubuntu/Nginx/systemd, comprobar PostgreSQL y CSV y descargar respaldos con `python3 aws/deploy.py`. Requiere credenciales vigentes de AWS Academy. Incluye una prueba local del recorrido MQTT a PostgreSQL y CSV, separada de la evidencia historica y de una nueva prueba en Wokwi.

El enunciado solicita un caso de monitoreo, un servidor Ubuntu, envío de lecturas desde el ESP32, almacenamiento en CSV y base de datos, una implementación posterior en AWS, repositorio y exposición. Este repositorio reúne el prototipo, el servidor, la plantilla AWS y resultados fechados. Se comprobaron **Ubuntu local en Docker** y, por separado, la **VM Ubuntu en AWS**. La [guía](GUIA_PRACTICA_1.md) explica cómo repetir ambas etapas.

## Qué contiene el repositorio

- [wokwi/](wokwi/): circuito, programa ESP32 y bibliotecas de la simulación.
- [dashboard/](dashboard/): código fuente editable del tablero, sus pruebas y las instrucciones para generar el sitio publicado.
- [Arquitectura, lógica y montaje en Wokwi](.github/modernize/assessment/engines/facts/architecture-diagram.md): diagramas, reglas de captura y análisis, cableado y guía de ejecución del nodo virtual.
- [server/](server/): aplicación Python, puente MQTT, servicios de ejecución y prueba del servidor.
- [local-ubuntu/Dockerfile](local-ubuntu/Dockerfile): entorno Ubuntu 24.04 para reproducir la etapa local con SQLite y CSV.
- [aws/savia-iot.yaml](aws/savia-iot.yaml): plantilla CloudFormation para AWS Academy Learner Lab. Define una VM Ubuntu en subred pública, IP elástica y PostgreSQL RDS en subredes privadas.
- [GUIA_PRACTICA_1.md](GUIA_PRACTICA_1.md): arquitectura, reproducción y comprobaciones.
- [CHECKLIST_ENTREGA_PRACTICA_1.md](CHECKLIST_ENTREGA_PRACTICA_1.md): informe breve de implementación y evidencia por componente.
- [entregables/Evidencia_AWS_2026-10-24.md](entregables/Evidencia_AWS_2026-10-24.md): resultados observados el 24 de octubre de 2026 y sus límites.
- [entregables/Evidencia_Ubuntu_Local_2026-10-24.md](entregables/Evidencia_Ubuntu_Local_2026-10-24.md): prueba local de Wokwi a SQLite y CSV.
- [entregables/Savia_IoT_Practica_1_AWS.pptx](entregables/Savia_IoT_Practica_1_AWS.pptx): presentación de ocho diapositivas para explicar el caso, la arquitectura, la simulación, las pruebas y sus límites.
- [entregables/Savia_IoT_Practica_1_Entrega_2026-10-24.pdf](entregables/Savia_IoT_Practica_1_Entrega_2026-10-24.pdf): informe formal de tres páginas con los enlaces y resultados de ambas etapas.
- [index.html](index.html), [assets/](assets/) y [brand/](brand/): versión compilada del tablero publicada en GitHub Pages. Se generó desde [dashboard/](dashboard/); se comprobó que la compilación local produce exactamente los mismos archivos HTML, CSS y JavaScript publicados.

## Actividad 4 | Wokwi + AWS IoT Core + Edge AI + MCP

La nueva base de la actividad está separada de las simulaciones anteriores para no alterar su funcionamiento:

- [actividad4/README.md](actividad4/README.md): caso, arquitectura, configuración de placas físicas, adquisición de datos y pendientes de la actividad.
- [hardware/esp32-cam/](hardware/esp32-cam/): captura JPEG para ESP32-CAM AI Thinker en una LAN privada; aún sin inferencia.
- [wokwi/v4-sensors/](wokwi/v4-sensors/): ESP32, DHT22, MPU6050, LCD, relé e indicadores; en Wokwi publica al broker público de pruebas para el dashboard y el perfil físico conserva MQTT mTLS opcional a AWS.
- [wokwi/v4-vision/](wokwi/v4-vision/): nodo ESP32 que ejecuta una imagen RGB local con una librería Edge Impulse instalada. Sin modelo e imagen reales no publica clasificaciones.
- [aws/v4-serverless.yaml](aws/v4-serverless.yaml) y [aws/deploy_v4.py](aws/deploy_v4.py): IoT Core, DynamoDB, reglas MQTT, funciones Lambda, API de solo lectura y certificados guardados localmente con permisos privados.
- [mcp-gateway/](mcp-gateway/): servidor MCP local por stdio que consulta telemetría y alertas recibidas por MQTT.

El entorno físico del nodo de sensores también incorpora un MCP de lectura en el propio ESP32. Consulta sus límites y configuración en [actividad4/README.md](actividad4/README.md). AWS debe desplegarse con una sesión vigente del perfil `savia-lab`; las credenciales de los dispositivos no se guardan en el repositorio. La evaluación con datos propios, el modelo de movimiento y la integración de modelos en placas siguen pendientes.

El dashboard guarda imágenes de la cámara del portátil y ejecuta Swin con Grad-CAM localmente. **Todas las fotos nuevas, manuales y automáticas, requieren una planta en maceta detectada por SSD-MobileNet en el mismo fotograma.** El modo automático optativo responde a aparición de planta, movimiento visual, temperatura **<20 °C o >60 °C** y humedad **<50 % o >85 %**; guarda y analiza fotos **Sin revisar**, máximo una cada 30 segundos. Las alertas aparecen también sin planta o con cámara apagada y se registran en Actividad; su captura requiere permiso, cámara y modo automático activos, planta y lecturas recientes. Una foto cubre ambas alertas si coinciden. Se puede revisar cada etiqueta y exportar fotos, datos, IDs de alerta y mapas como ZIP/CSV, sin subir imágenes. Una clase de tomate no saludable ≥70 % puede solicitar ventilación simulada por tres minutos; una saludable o una foto histórica automática sin planta no envía órdenes. Consulta [captura, alertas y límites](dashboard/README.md#captura-automática-y-alertas-térmicas) y [modelos y ventilación](dashboard/README.md#inferencia-local). El control se verificó con MQTT/clasificaciones simulados; el recorrido en vivo de `v4-sensors` sigue pendiente. El enlace Wokwi público continúa apuntando al DHT22 anterior y no habilita la ventilación por visión sin `simulation=true`.

## Funcionamiento

El DHT22 simulado entrega temperatura y humedad relativa del aire. El ESP32 publica las lecturas por MQTT; un puente en Ubuntu las recibe y las entrega por HTTP a la aplicación Python. Esta valida cada registro y lo conserva en PostgreSQL y CSV. En modo automático, el indicador de ventilación se enciende por encima de 30 °C y se apaga por debajo de 27 °C; entre esos límites mantiene su estado. La decisión local funciona aunque la conexión se interrumpa.

El tablero muestra las lecturas del prototipo y permite consultar historial y controles. Su sección de clima utiliza Open-Meteo para **estimaciones exteriores y pronósticos** de la ubicación que el usuario seleccione. Estos datos no son mediciones dentro del invernadero y nunca reemplazan una lectura ausente del DHT22. La visión usa pesos preentrenados de terceros y el detector ambiental es estadístico calibrable; no se ha medido precisión sobre plantas reales de Savia.

La evaluación visual general utiliza un prototipo CLIP preentrenado local para señalar aspecto saludable, posibles signos de enfermedad, deterioro visible o incertidumbre. Sus categorías son zero-shot y no constituyen un diagnóstico validado para cualquier planta. Se conserva separado el análisis Swin y su Grad-CAM. Consulta [modelo general y límites](dashboard/README.md#evaluación-visual-general-clip).

El dashboard incluye [métricas y matriz de confusión con referencia manual](dashboard/README.md#métricas-con-referencia-visual-manual): exactitud, precisión/recall/F1 por clase, promedios, cobertura y tiempo de inferencia. Se calculan solo con fotos revisadas y analizadas, sin inventar valores ni sustituir la referencia por la predicción; el ZIP incluye el informe y las anotaciones. Es concordancia visual, no precisión agronómica validada.

## Evidencia y límites

El **31 de octubre de 2026** se realizo un nuevo [despliegue de la Practica 1 en AWS](aws/EVIDENCIA_2026-10-31.md). El [servidor](http://35.171.251.107/) responde por HTTP y su conexion a PostgreSQL privado usa TLS. Una lectura sintetica enviada por HTTP coincidio en la API y CSV y persistio tras reiniciar la aplicacion. La recepcion MQTT/Wokwi de esta instalacion sigue pendiente porque el broker publico no respondio; el puente instalado reintenta automaticamente su conexion. La Practica 2 conserva su evidencia historica separada.

El **24 de octubre de 2026** se verificó en AWS el servidor Ubuntu, PostgreSQL privado, la API y el CSV. Durante una sesión de Wokwi, el registro aumentó de 4 a 13 lecturas. La pasarela Wi-Fi falló temporalmente en otra comprobación; tras reiniciar Wokwi, el contador de AWS pasó de **13 a 23** y las secuencias 23 y 24 del mismo arranque aparecieron en la API y CSV. El Ubuntu local recibió las secuencias 22–25 de ese arranque y las guardó en SQLite y CSV. Los detalles y límites constan en las [evidencias AWS](entregables/Evidencia_AWS_2026-10-24.md) y [local](entregables/Evidencia_Ubuntu_Local_2026-10-24.md). La demostración se debe repetir antes de la exposición porque la conexión depende de servicios de prueba.

La comunicación utiliza un broker MQTT público de pruebas y solo datos simulados. La instalación AWS ofrece HTTP, sin HTTPS. La dirección de la VM es temporal y depende de que el laboratorio siga activo; GitHub Pages es un tablero separado del servidor de almacenamiento.

La [ficha de la práctica](CHECKLIST_ENTREGA_PRACTICA_1.md) distingue las verificaciones técnicas realizadas de la exposición y la entrega en CampusDigital, que son acciones académicas del equipo. El informe y las diapositivas están disponibles en `entregables/` para su revisión.
