# Implementacion de la guia AWS

La guia **Savia IoT: paso a paso en AWS**, del 24 de octubre de 2026, corresponde a la Practica 1: EC2 Ubuntu 24.04, IP elastica, Nginx, aplicacion Python, puente MQTT, PostgreSQL RDS privado y CSV. Esta carpeta automatiza ese recorrido usando el codigo de este checkout. La Practica 2, con InfluxDB y Grafana, tiene su propia instalacion en `practica2/`.

La [verificacion del 31 de octubre de 2026](EVIDENCIA_2026-10-31.md) registra el despliegue real en AWS, las pruebas locales y la recepcion MQTT/Wokwi pendiente por falta de respuesta del broker publico.

## Requisitos

- AWS Academy Learner Lab iniciado y con presupuesto disponible.
- AWS CLI v2, Python 3.10 o posterior, OpenSSH (`ssh` y `scp`) y salida a Internet.
- Credenciales temporales del laboratorio, incluido `aws_session_token`, configuradas localmente bajo el perfil `savia-lab`. No introducirlas en este repositorio ni compartirlas por chat.
- Region autorizada para el curso; para esta implementacion se indico `us-east-1`.

Para configurar el perfil desde macOS sin editar archivos, iniciar Learner Lab y ejecutar desde la raiz del proyecto:

```bash
python3 aws/configure_lab.py --clipboard
```

El asistente esperara: abrir **AWS Details > AWS CLI**, copiar el bloque completo que comienza con `[default]` y contiene las tres credenciales, volver a Terminal y presionar Enter sin pegar el bloque. Asi copiar el comando no reemplaza las credenciales antes de leerlas.

El asistente lee exclusivamente el texto que se copio al portapapeles, comprueba la identidad con AWS y guarda `savia-lab` con permisos privados. No muestra las credenciales ni las pasa como argumentos de comandos. Si AWS las rechaza, conserva los archivos existentes. Conserva los valores de los otros perfiles; al escribir los archivos se normaliza su formato y se omiten sus comentarios. Las credenciales permanecen fuera del proyecto, en los archivos de configuracion de AWS CLI.

Para ingresar los tres valores individualmente, con entrada oculta en Terminal:

```bash
python3 aws/configure_lab.py
```

No compartir el bloque en el chat. Las credenciales temporales y el nombre del perfil siguen el [formato documentado por AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-files.html).

Comprobar el acceso antes del despliegue:

```bash
aws sts get-caller-identity --profile savia-lab --region us-east-1
```

`InvalidClientTokenId` o `ExpiredToken` requiere renovar los tres valores de AWS Details en `~/.aws/credentials`. El correo de AWS Academy identifica la cuenta educativa; no sustituye un perfil ni sus credenciales temporales.

## Crear e instalar

Desde la raiz del proyecto:

```bash
python3 aws/deploy.py deploy --profile savia-lab --region us-east-1
```

El comando realiza los siguientes pasos:

1. Verifica las credenciales, la cuenta, la region, la plantilla y el perfil existente `LabInstanceProfile`.
2. Busca la AMI mas reciente de Ubuntu 24.04 amd64 del propietario Canonical `099720109477`.
3. Obtiene la IP publica administradora para permitir SSH exclusivamente desde esa direccion `/32`.
4. Genera dos secretos diferentes y un par de claves RSA EC2. Guarda la clave privada y el estado con permisos privados en `.aws-deploy/savia-iot/`, ignorado por Git.
5. Selecciona la version PostgreSQL 16 mas reciente disponible en la region, compatible con el cliente de respaldo de Ubuntu 24.04. Crea la pila con `t3.micro` y `db.t3.micro`; espera `CREATE_COMPLETE` y las comprobaciones de EC2. Estos recursos consumen presupuesto del laboratorio.
6. Transfiere solamente los archivos necesarios de `server/` por SSH y escribe `/etc/savia-iot.env` con permisos `600`, sin mostrar secretos.
7. Instala dependencias, usuario `savia`, entorno Python, `savia-iot`, `savia-mqtt` y Nginx. PostgreSQL se conecta con `sslmode=require`.
8. Comprueba infraestructura, reglas de red, servicios, conexion TLS a PostgreSQL, salud directa y publica, API y CSV. Guarda un informe privado `verification.json`.

Las salidas `WebIP`, `HealthURL`, `DatabaseHost` e `InstanceId` se conservan en el estado privado. La comprobacion inicial puede tener cero lecturas: eso acredita la instalacion, y la recepcion de Wokwi queda pendiente hasta probarla.

La plantilla mantiene el parametro `DBPassword` con `NoEcho`, segun la guia y los permisos de Learner Lab. El linter puede recomendar referencias dinamicas a un gestor de secretos; este despliegue no requiere crear servicios adicionales de secretos.

Si se carga el YAML manualmente desde la consola, completar tambien el parametro `PostgresVersion` con una version 16.x disponible en RDS de esa region. La automatizacion resuelve ese valor con `describe-db-engine-versions`. Se fija la version mayor porque [pg_dump no permite respaldar servidores de una version mayor mas reciente que la del cliente](https://www.postgresql.org/docs/16/app-pgdump.html).

Si se interrumpe el proceso, repetir el mismo comando reanuda la pila de ese estado e instala de nuevo los servicios. No modifica una pila ajena que tenga el mismo nombre, ni cambia automaticamente de cuenta o region. Para otra instalacion usar, por ejemplo, `--stack-name savia-iot-sidney`. No perder `.aws-deploy/`: contiene la unica copia descargada de la clave privada y las claves de esa instalacion.

Para reinstalar el codigo de este checkout sin crear otra pila:

```bash
python3 aws/deploy.py install --profile savia-lab --region us-east-1
```

## Wokwi y evidencia de una misma lectura

1. Abrir [la simulacion de la Practica 1](https://wokwi.com/projects/477744536654042113).
2. Iniciar la simulacion y esperar `MQTT conectado` en el monitor serial.
3. Anotar `SESION` (el campo `boot`), `seq`, temperatura y humedad. Variar el DHT22 y esperar varias muestras.
4. Verificar ese identificador en el servidor, reemplazando los valores del ejemplo:

```bash
python3 aws/deploy.py verify --profile savia-lab --region us-east-1 --boot AB12CD34 --seq 23
```

La verificacion busca la lectura en PostgreSQL, en las 1000 lecturas mas recientes de la API, en el CSV del disco, en el CSV descargado y en `journalctl` de `savia-mqtt`. Compara identificadores, temperatura, humedad, modo y ventilacion. Hay que contrastar esos valores con el monitor serial y guardar la captura: un mensaje del broker publico, por si solo, no acredita su origen en Wokwi.

El sketch ya publica en `uao/invernadero/477744536654042113/v2/telemetry`; no necesita el token de la aplicacion. El token permanece en EC2. La comunicacion publica usa MQTT de pruebas y HTTP, como en la guia.

Comprobar tambien la ventilacion simulada: AUTO enciende por encima de 30 °C y apaga por debajo de 27 °C; probar ENCENDER, APAGAR y AUTO. Enviar `c` por serial interrumpe Wi-Fi durante 20 segundos y conserva el control local. Estas pruebas de Wokwi no se sustituyen por las pruebas sinteticas de Docker.

## Instalacion manual en una VM ya preparada

Copiar `server/` a Ubuntu 24.04, preparar `/etc/savia-iot.env` usando [el ejemplo AWS](../server/.env.aws.example), y ejecutar:

```bash
sudo bash server/install.sh
```

Cada variable debe ocupar una sola linea, incluida toda la URL PostgreSQL y su `?sslmode=require`. El instalador valida la configuracion, conserva los datos existentes y reinicia los servicios. Para diagnosticar:

```bash
sudo systemctl status savia-iot savia-mqtt nginx --no-pager
sudo journalctl -u savia-iot -u savia-mqtt -n 80 --no-pager
sudo nginx -t
curl http://127.0.0.1:8000/health
curl http://127.0.0.1/health
```

Si cambia la IP administradora, actualizar exclusivamente `AdminCidr` con el siguiente comando. Conserva la plantilla y los demas parametros, incluida la clave de RDS:

```bash
python3 aws/deploy.py update-access --profile savia-lab --region us-east-1
```

Si cambia la huella SSH, comprobar la identidad de la instancia antes de modificar `.aws-deploy/savia-iot/known_hosts`; el comando no desactiva la comprobacion de huellas.

## Respaldo y cierre

Antes de eliminar recursos, descargar CSV y un archivo PostgreSQL en formato custom:

```bash
python3 aws/deploy.py backup --profile savia-lab --region us-east-1
```

Quedan en `.aws-deploy/savia-iot/backups/FECHA_UTC/` con permisos privados. El comando rechaza un CSV sin lecturas como evidencia de una demostracion. Revisar los archivos y guardar las capturas antes de cerrar el laboratorio.

La herramienta conserva la pila. La eliminacion se realiza desde CloudFormation cuando el equipo o docente la autorice, siguiendo los pasos 26-28 de la guia. Se pierden RDS y el disco EC2; detener solamente EC2 no elimina los demas recursos. Despues revisar EC2, RDS e IP elasticas y retirar tambien el par de claves generado si ya no se necesita.

## Pruebas locales sin AWS

Con dependencias Python instaladas y Docker Desktop activo:

```bash
python3 -m venv .venv
.venv/bin/pip install -r server/requirements.txt cfn-lint
.venv/bin/cfn-lint --non-zero-exit-code error aws/savia-iot.yaml
.venv/bin/python -m unittest discover -s server -p 'test_*.py' -v
.venv/bin/python -m unittest discover -s aws -p 'test_*.py' -v
bash -n server/install.sh
.venv/bin/python aws/smoke_test.py
```

La ultima prueba arranca Ubuntu, PostgreSQL, Mosquitto, el puente y Nginx en una red Docker aislada. Comprueba que el puente se recupera en el mismo proceso si el broker no esta disponible al arrancar. Publica una lectura marcada `prueba_sintetica`; comprueba autenticacion, deduplicacion, rechazo de lecturas invalidas, coincidencia PostgreSQL/API/CSV y persistencia tras reinicio. Al terminar retira sus contenedores y volumenes. Solo publica HTTP en `127.0.0.1:18080`; si ese puerto esta ocupado, definir `SAVIA_TEST_HTTP_PORT=18081`. La base local no utiliza TLS y esta prueba no acredita AWS, systemd ni una sesion de Wokwi; TLS y systemd se comprueban en EC2.

Referencias tecnicas: [asociacion de IP elastica](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-ec2-eipassociation.html), [creacion de la pila por CLI](https://docs.aws.amazon.com/cli/latest/reference/cloudformation/create-stack.html), [TLS en RDS PostgreSQL](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html).

## Actividad 4: Wokwi, AWS IoT Core, Edge AI y MCP

Esta implementación es una pila independiente de la Práctica 1 y la Práctica 2. Wokwi simula el hardware; IoT Core, DynamoDB, Lambda y Secrets Manager son recursos reales de AWS. La pila usa DynamoDB bajo demanda, funciones Lambda pequeñas, reglas MQTT y una API Function URL **pública de solo lectura** para la telemetría marcada como simulada. El endpoint no debe recibir datos personales o de producción. AWS IoT Core, las invocaciones, las lecturas/escrituras y el secreto de Telegram pueden generar cargos; comprueba el presupuesto del laboratorio antes de desplegar.

### Despliegue de recursos

Usa una sesión vigente de AWS Academy y configura el perfil privado `savia-lab` siguiendo la sección [Requisitos](#requisitos). Comprueba la identidad y después despliega:

```bash
aws sts get-caller-identity --profile savia-lab --region us-east-1
python3 aws/deploy_v4.py --profile savia-lab --region us-east-1
```

El despliegue crea las Things `savia-v4-sensors`, `savia-v4-vision` y `savia-v4-mcp`, sus políticas de mínimo privilegio, la tabla `SaviaIoTV4Telemetry`, reglas para telemetría y alertas, funciones Lambda y una API GET de solo lectura. El script consulta el endpoint IoT correcto y genera un certificado distinto para cada Thing. Las claves privadas se conservan bajo `.aws-deploy/savia-iot-v4/` y los encabezados `credentials.h` locales se ignoran por Git. No copies esos archivos a un proyecto público de Wokwi. Ejecuta las simulaciones desde Wokwi para VS Code y verifica que el gateway seleccionado permita MQTT/TLS saliente a AWS; el MCP local también se conecta hacia AWS y no requiere abrir puertos entrantes al dispositivo.

AWS Academy puede rechazar permisos de IoT Core, Lambda Function URLs o Secrets Manager aunque las credenciales sean válidas. En ese caso el script informa el error y no sustituye ni borra recursos existentes. El despliegue no incluye comandos de eliminación automática.

### Probar los nodos

Abre `wokwi/v4-sensors/` y `wokwi/v4-vision/` como proyectos PlatformIO separados en VS Code. El nodo de sensores transmite DHT22 y MPU6050 cada cinco segundos y conserva el control local ante una caída de red. El montaje usa el LCD a 3.3 V para no llevar las líneas I2C a 5 V; el relé y los LED son únicamente indicadores simulados. Las predicciones ambiental y de movimiento se informan como `NOT_DEPLOYED` hasta integrar modelos reales.

El nodo de visión usa una imagen RGB P6 PPM embebida y una librería Arduino exportada desde Edge Impulse. Para generar el encabezado con dimensiones que coincidan con el modelo:

```bash
python3 wokwi/v4-vision/tools/image_to_header.py imagen_autorizada.ppm \
  wokwi/v4-vision/plant_image.h --width 96 --height 96
```

Coloca la librería exportada bajo `wokwi/v4-vision/lib/plant_health_inferencing/` y verifica que sus dimensiones, normalización e interfaz de entrada coincidan. Configura `SAVIA_MODEL_VERSION` y ajusta `MIN_CONFIDENCE` y la etiqueta saludable en el firmware según el modelo entrenado. El encabezado de imagen y el modelo se excluyen de Git. Sin ambos artefactos, el nodo indica `NOT_DEPLOYED` y no inventa una clasificación. La cámara ESP32-CAM no queda simulada: este flujo solo prueba inferencia con una imagen estática.

### API, dashboard, alertas y MCP

El resultado del despliegue imprime la URL de consulta. Configúrala en `dashboard/.env.local` a partir de `dashboard/.env.example`, recompila el dashboard y publica el contenido de `dashboard/dist/` si corresponde. La tarjeta de AWS consulta la última telemetría del nodo de sensores; los controles MQTT existentes siguen perteneciendo a la demo anterior y no operan el nodo AWS.

Para activar Telegram, abre en Secrets Manager el secreto `savia/v4/telegram` creado por la pila y guarda el valor JSON `{"botToken":"...","chatId":"..."}`. Hasta que se configure, Lambda registra que la notificación no se envió; no hay token de Telegram en el código ni en el despliegue.

Instala el cliente local MCP y lánzalo con el transporte stdio:

```bash
python3 -m venv .venv  # omite si ya existe
.venv/bin/pip install -r mcp-gateway/requirements.txt
.venv/bin/python mcp-gateway/savia_mcp.py
```

El servidor usa el certificado de solo lectura `savia-v4-mcp` y expone las herramientas `get_environment`, `get_environment_prediction`, `get_movement`, `get_movement_prediction`, `get_plant_health` y `get_alerts`. El archivo de conexión se genera localmente durante el despliegue; si aún no hay mensajes o modelos, las herramientas lo informan explícitamente.

El nodo de sensores acepta `AUTO`, `ON` y `OFF` en `savia/v4/sensors/actuator`. Cada orden debe incluir un `id` único, el `boot` actual y el `ref_up` reciente de una telemetría para rechazar órdenes caducadas o repetidas; `ON` también requiere una lectura ambiental válida. El nodo responde en `savia/v4/sensors/ack` y regresa a control local `AUTO` si se pierde AWS. No se incluye una herramienta/API de publicación de órdenes ni controles AWS en el dashboard.

### Credencial del endpoint HTTP anterior

El token de API que estaba escrito en `wokwi/sketch.ino` se retiró. La ruta HTTP anterior está desactivada por defecto y solo puede habilitarse con un `wokwi/credentials.h` local, ignorado por Git, y un endpoint HTTPS. Si ese token llegó a un repositorio público o se usó con el servidor, rótalo en el servidor antes de volver a habilitar esa ruta.
