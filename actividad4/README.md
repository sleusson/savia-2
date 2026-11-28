# Actividad 4: FitoLens (antes Savia IoT) para un invernadero de Pimientos

## Caso y estado

Se propone observar temperatura y humedad del aire, movimiento con MPU6050 y
salud de hojas de Pimientos mediante una ESP32-CAM AI Thinker. La infraestructura
de AWS, el dashboard y la simulación existentes se describen en
[la guía AWS](../aws/README.md).

**La actividad aún no está terminada ni demostrada.** El dashboard incorpora
visión preentrenada local y un detector ambiental calibrable, pero no se dispone
de un dataset verificado del cultivo ni modelo de movimiento; tampoco
hay métricas agronómicas validadas del cultivo. El dashboard permite calcular una
matriz de confusión y métricas de concordancia con referencias visuales manuales,
pero estas no son diagnósticos expertos ni un conjunto de prueba independiente.
El software no presenta umbrales
de control como predicciones de IA. El firmware de la cámara está preparado
para capturar JPEG, pero todavía no ejecuta inferencia ni publica resultados. El MCP en el
ESP32 entrega mediciones locales, no resultados del nodo de visión.

Comprobaciones del 27 de noviembre de 2026: se compilaron con PlatformIO el
nodo Wokwi, el nodo físico con configuración de prueba y la ESP32-CAM; el
dashboard pasó tipos y 14 pruebas. También se probaron en el computador los
mensajes MCP con un servidor HTTP simulado. Esto **no** verifica el
funcionamiento de la cámara, la red ni los sensores en placas físicas.

```mermaid
flowchart LR
  DHT[DHT22] --> ESP[ESP32 sensores]
  MPU[MPU6050] --> ESP
  ESP -->|MCP HTTP solo LAN| VS[Cliente MCP local]
  ESP -->|MQTT mTLS opcional| IoT[AWS IoT Core]
  CAM[ESP32-CAM AI Thinker] -->|JPEG HTTP solo LAN| PC[Adquisición de imágenes]
  PC --> EI[Entrenamiento Edge Impulse pendiente]
  IoT --> L[Regla y Lambda]
  L --> DB[DynamoDB]
  DB --> API[API de lectura pública]
  API --> DASH[Dashboard]
  IoT --> AL[Lambda alertas]
  AL --> TG[Telegram si se configura]
```

La ruta de AWS existente está diseñada para **datos simulados**: su Function
URL es pública y CORS no impide que otros clientes accedan. En modo físico,
AWS permanece desactivado por defecto. No actives `SAVIA_ALLOW_PUBLIC_CLOUD`
para datos sensibles ni sin aceptar explícitamente esa exposición y los
costos. Las alarmas actuales de sensores son reglas, no alarmas de IA.

## ESP32 de sensores y MCP local

1. Verifica primero el modelo exacto del ESP32 de sensores y el cableado de
   [la simulación](../wokwi/v4-sensors/diagram.json). GPIO 15 es DHT22;
   GPIO 21/22 son SDA/SCL del MPU6050 y LCD; GPIO 27 es indicador de alarma.
   Los pulsadores usan GPIO 18/19/23 y el relé simulado GPIO 26. Comprueba
   tensiones, pull-ups y compatibilidad de cada módulo con 3,3 V. No conectes
   cargas de red ni uses este prototipo como sistema de seguridad.
2. Copia [wifi-config.example.h](../wokwi/v4-sensors/wifi-config.example.h)
   a `wokwi/v4-sensors/wifi-config.h` y define localmente el SSID, la clave
   Wi-Fi y un token MCP aleatorio privado de al menos 32 caracteres. Por
   ejemplo, `openssl rand -hex 32` genera un token. No compartas ni subas ese
   archivo; mantenlo con permisos de propietario. Esta configuración es distinta
   de los certificados AWS y no es necesaria para el entorno Wokwi.
3. Desde la raíz, compila y carga en la placa seleccionada:

   ```bash
   .venv/bin/pio run -d wokwi/v4-sensors -e physical
   .venv/bin/pio run -d wokwi/v4-sensors -e physical -t upload
   .venv/bin/pio device monitor -d wokwi/v4-sensors -b 115200
   ```

   El monitor muestra `http://IP_DEL_ESP32:8080/mcp` cuando conecta a Wi-Fi.
   El entorno `esp32dev` sigue destinado a Wokwi.
4. En VS Code, configura un servidor MCP de tipo HTTP con esa URL y la cabecera
   `Authorization: Bearer <token>` usando una entrada secreta del cliente.
   El servidor ofrece `get_environment` y `get_movement`, únicamente lectura.
   Sin sensor válido o sin modelo, las respuestas lo indican. La compatibilidad
   del cliente, la conectividad y la operación física aún deben probarse.

Los endpoints locales de sensores y cámara usan HTTP **sin cifrado**. Sus
tokens viajan visibles para quien pueda observar la red. Úsalos exclusivamente
en una LAN privada de confianza, sin redirección de puertos ni exposición a
Internet; la autenticación no reemplaza TLS. Se rechazan solicitudes con
`Origin` del navegador. La red local no es accesible directamente desde
clientes remotos en la nube; para eso se necesitaría una solución HTTPS segura
adicional.

## Dashboard: simulación combinada y webcam

El firmware de [wokwi/v4-sensors](../wokwi/v4-sensors/) conserva MQTT con
AWS mTLS para el perfil físico y, en `esp32dev`, publica mensajes compatibles
con el dashboard por MQTT de pruebas. El dashboard valida y muestra las
lecturas del MPU6050 (aceleración en m/s² y giro en rad/s), además de DHT22.
Para abrir esta versión usa el proyecto local desde VS Code con la extensión
Wokwi. El enlace Wokwi publicado actualmente sigue siendo la simulación antigua
solo con DHT22; detén esa simulación antes de iniciar `v4-sensors`, porque
ambas publican en el mismo tópico público. La compilación de ambos perfiles
está verificada, pero la sesión Wokwi v4 → dashboard todavía requiere una
prueba en vivo.

La sección **Captura local** del dashboard usa la cámara del portátil solo
después de que la persona la activa y concede permiso. Las fotos manuales permiten
seleccionar **Se ve sana**, **Con síntomas visibles** o **Sin revisar**. Se guardan localmente en
IndexedDB con la hora y la última lectura disponible del sensor; desde el mismo
navegador se puede descargar, eliminar o exportar hasta 100 capturas en un ZIP
con CSV. Cada foto se limita a 5 MB y la exportación a 50 MB. No se suben imágenes;
las etiquetas son observaciones visuales, no diagnósticos. Todas las capturas nuevas,
manuales y automáticas, requieren una planta en maceta detectada en el fotograma;
sin planta no se guarda la foto.

El modo automático requiere activación adicional: SSD-MobileNet detecta plantas
en maceta y una comparación de fotogramas detecta cambios visuales. Al aparecer
una planta o detectar movimiento con planta presente, guarda y analiza una foto
**Sin revisar** con CLIP y Swin con Grad-CAM. También muestra y registra alertas de
temperatura **<20 °C o >60 °C** y humedad **<50 % o >85 %**, incluso sin planta.
Con cámara y modo activos captura una foto por episodio solo si detecta planta.
Una foto cubre ambas alertas si coinciden; si no hay planta, espera mientras
la condición siga activa y reciente. Exactamente 20/60 °C y 50/85 % no disparan
las alertas. Comparte el intervalo mínimo de 30 s y el límite
de 100 fotos; pausa en pestañas ocultas y detiene el modo ante errores. No usa
historial, mensajes retenidos o lecturas antiguas para disparar capturas por alerta.
Las alertas requieren el dashboard abierto; no son nuevas alertas de AWS ni
modifican los umbrales del firmware. Puedes revisar las etiquetas y exportar
el disparador, la detección y los eventos de temperatura y humedad junto con los datos originales.
Consulta [funcionamiento, modelos y límites](../dashboard/README.md#captura-automática-y-alertas-térmicas).

En cada captura guardada, **Analizar hoja** ejecuta primero un prototipo CLIP
preentrenado local: aspecto saludable, posibles signos de enfermedad,
deterioro foliar visible o incierto. Sus categorías zero-shot no son un
diagnóstico validado para cualquier planta. Guarda esta evaluación y la exporta
por separado de la etiqueta humana. Después ejecuta localmente un Swin
preentrenado, convertido a ONNX, sin enviar la imagen. Muestra tres clases,
puntuaciones relativas y Grad-CAM de la clase principal, conserva la etiqueta
humana y exporta la predicción y los 49 valores del mapa por separado.
Swin recibe solo el recorte de la planta en maceta de mayor puntuación del
detector; Grad-CAM se superpone a ese mismo recorte, no a la foto completa.
Conserva el JPEG original y exporta la caja en `recorte_planta_json`.
Sin planta detectada no genera Grad-CAM; los mapas antiguos sin recorte requieren
reanálisis. La caja puede contener maceta/fondo: no es segmentación por píxel.
Una clase de Pimientos no saludable ≥70 % solicita ventilación durante tres minutos
únicamente con telemetría reciente `simulation=true` y sin órdenes pendientes.
Una evaluación CLIP saludable o incierta bloquea la orden por visión; las otras
evaluaciones no sustituyen los requisitos de Swin y del simulador. Una clase
Swin saludable no envía órdenes; recargar tampoco repite la acción.
La tarjeta ambiental aprende una referencia normal confirmada
por el usuario (mínimo 60 lecturas durante cinco minutos); no es preentrenada.
La inferencia visual, Grad-CAM y su persistencia se comprobaron en navegador de
producción; el recorrido de órdenes/ACK se probó con MQTT y clasificaciones
sintéticos, no con una nueva sesión en vivo de Wokwi. Ventilar no es un tratamiento
probado de enfermedad y esta configuración no debe controlar hardware físico.
Consulta [fuente, licencia, reproducción y límites](../dashboard/README.md#inferencia-local).
El panel de [métricas con referencia manual](../dashboard/README.md#métricas-con-referencia-visual-manual)
añade revisión de la foto original, exactitud, precisión, recall, F1, soporte,
cobertura y matriz con una columna de abstención. No copia las predicciones como
referencias ni interpreta «Con síntomas visibles» como enfermedad confirmada.
Las fotos sin referencia/análisis y los casos mixtos se excluyen explícitamente;
sin denominadores válidos muestra «No disponible». El ZIP conserva referencias
y un informe JSON. No son métricas verificadas de un cultivo real.
La evaluación con datos propios, el modelo de movimiento y la integración
Edge en placas siguen pendientes. La webcam no demuestra operación de ESP32-CAM.

## ESP32-CAM: captura de datos

El proyecto [hardware/esp32-cam](../hardware/esp32-cam/) usa el pinout
AI Thinker, JPEG QVGA y PSRAM. Copia su
[wifi-config.example.h](../hardware/esp32-cam/include/wifi-config.example.h)
a `hardware/esp32-cam/include/wifi-config.h`, configura el Wi-Fi y un token
distinto del MCP y protege el archivo. Compila y carga:

```bash
.venv/bin/pio run -d hardware/esp32-cam
.venv/bin/pio run -d hardware/esp32-cam -t upload
.venv/bin/pio device monitor -d hardware/esp32-cam -b 115200
```

La placa suele requerir adaptador USB-serie, alimentación adecuada y GPIO 0 a
GND durante la carga; verifica las instrucciones de tu placa antes de
conectarla. Para capturar desde la misma LAN, guarda en un archivo privado de
configuración de curl una línea `header = "Authorization: Bearer TOKEN"` con
el token real, limita los permisos a `600` y ejecuta:

```bash
curl --fail --config /ruta/privada/camera.curl \
  http://IP_DE_LA_CAMARA:8081/capture --output hoja.jpg
```

No escribas el token en el comando, el repositorio ni el chat. Esta ruta no
simula la cámara, no transmite video ni realiza clasificaciones. Captura
imágenes propias autorizadas, sin información personal, en condiciones de luz,
distancia y ángulo variadas; etiqueta cada imagen con una clase verificada.

## Adquisición y evaluación de modelos

Para registrar sensores sin AWS, cambia temporalmente `SAVIA_CAPTURE_DATA` a
`1` en el archivo privado del nodo, recompila y captura el monitor serial por
sesiones separadas. Las líneas `DATA_ENV,ms,temperatura,humedad` aparecen tras
lecturas válidas; `DATA_MOTION,ms,ax,ay,az,gx,gy,gz` contiene muestras del MPU
con objetivo de 50 Hz. Los tiempos son de arranque del dispositivo, no marcas
de reloj real. Etiqueta externamente cada sesión con la clase observada y sus
condiciones. Comprueba intervalos y descarta ventanas con pérdidas o tiempos
irregulares: la red y el monitor pueden introducir variaciones.

Recoge ejemplos suficientes y representativos de cada clase, sin atribuir
enfermedad a una hoja sin verificación. Define también qué significa cada clase
ambiental y cómo se obtiene su etiqueta. Separa entrenamiento, validación y
prueba por planta, sesión o máquina, evitando imágenes o ventanas casi
idénticas entre conjuntos. Entrena en Edge Impulse los tres modelos, conserva
las versiones y exporta las librerías para el hardware concreto. La integración
de esos tres modelos y su medición de memoria, latencia y precisión siguen
pendientes.

Para el informe de resultados registra únicamente mediciones observadas:
tamaño y composición de los conjuntos, matriz de confusión de prueba,
precisión/recobrado por clase, latencia y memoria en cada placa, conectividad,
identificador de lectura que coincida en base de datos y dashboard, y entrega
de una alerta generada por el modelo. Sin esas pruebas no se debe declarar
completo el sistema ni presentar una matriz inventada.

## Pendientes para la entrega

- Probar en vivo la simulación local `v4-sensors` con el dashboard y recopilar
  fotos propias suficientes; revisar y corregir sus etiquetas antes de usarlas.
- Evaluar la visión preentrenada y el detector ambiental con datos independientes;
  entrenar movimiento e integrar modelos Edge; generar alarmas desde predicciones.
- Integrar la ESP32-CAM con inferencia Edge y telemetría; la webcam del
  dashboard ya permite inferencia local, pero no prueba inferencia en la placa.
- Renovar la sesión AWS y desplegar; verificar MQTT, base de datos, dashboard
  y Telegram con registros reales autorizados y una API adecuadamente privada.
- Probar en placas reales MCP, cámara, muestreo y reconexión; documentar
  problemas y soluciones observados.
- Completar métricas, conclusiones y pitch de tres minutos después de obtener
  evidencia; verificar la publicación final en GitHub Pages.
