# Despliegue y verificacion - 31 de octubre de 2026

Estado: **despliegue de la Practica 1 completado en AWS; recepcion MQTT/Wokwi pendiente**.

Verificacion final de infraestructura y servicios: **09:41:42, America/Bogota**
(`2026-10-31T14:41:42Z`).

## Instalacion de hoy

Las credenciales temporales se validaron y guardaron fuera del proyecto en el
perfil `savia-lab`. Antes de desplegar se consulto `us-east-1`: no habia instancias
EC2 ni bases RDS. Se creo la pila `savia-iot` y termino en `CREATE_COMPLETE`.
La evidencia del 24 de octubre corresponde a una instalacion anterior.

| Componente | Resultado observado |
| --- | --- |
| Region y pila | `us-east-1`, `savia-iot`, `CREATE_COMPLETE`. |
| EC2 | `i-0cc9a7979f67603f0`, `t3.micro`, en ejecucion; Ubuntu 24.04.5 LTS y SSH comprobados. |
| IP elastica | `35.171.251.107`. |
| RDS | `savia-iot-database-ubdcvplgyx7s`, PostgreSQL 16.15, `db.t3.micro`, disponible y sin acceso publico. |
| Red | EC2 y RDS en la VPC prevista; RDS en dos subredes privadas. HTTP 80 publico, SSH 22 limitado a la IP administradora `/32`, PostgreSQL 5432 solo desde el grupo de EC2. |
| Servicios | `savia-iot`, `savia-mqtt` y `nginx` activos, con cero reinicios desde la reinstalacion. El puente MQTT permanece reintentando su conexion. |
| PostgreSQL TLS | Confirmado mediante `pg_stat_ssl` dentro de EC2. |
| Codigo instalado | SHA-256 de los siete archivos instalados coincidente con este checkout. |

Enlaces comprobados con respuesta correcta:

- [Servidor del proyecto](http://35.171.251.107/).
- [Salud](http://35.171.251.107/health).
- [API de lecturas](http://35.171.251.107/api/readings).
- [Descarga CSV](http://35.171.251.107/api/readings.csv).

La interfaz React sigue publicada por separado en GitHub Pages; la pagina de EC2
incluye su enlace. Este despliegue corresponde al servidor Python/PostgreSQL de la
Practica 1. La instalacion InfluxDB/Grafana de la Practica 2 conserva su evidencia
historica y requiere su propio despliegue.

## Prueba realizada dentro de AWS

Se envio por HTTP local dentro de EC2 una lectura **sintetica** identificada como
`AWS20261031c8eac618c7/1`: temperatura 31.2 C, humedad 64.5 %, modo AUTO,
ventilacion encendida y motivo `prueba_sintetica_despliegue_http`.

- La escritura publica sin token respondio HTTP 401.
- La insercion autenticada respondio HTTP 201; el duplicado respondio HTTP 200 y
  conservo una sola fila.
- Una temperatura nula respondio HTTP 400.
- La misma lectura coincidio en PostgreSQL, la API, el CSV del disco y el CSV
  descargado, incluyendo identificador y valores.
- Tras reiniciar `savia-iot`, la lectura siguio disponible y el CSV se reconstruyo.
- La salud final devolvio `status: ok`, `database: postgres`, `readings: 1`.

El origen de esta lectura es la prueba HTTP sintetica. La recepcion desde un ESP32
en Wokwi queda pendiente de una comprobacion propia.

## Estado del broker MQTT

El intento inicial de instalacion encontro `savia-mqtt` reiniciandose porque la
conexion inicial a `test.mosquitto.org:1883` fallaba. Desde EC2 y desde el equipo
local se observaron errores de conexion y tiempos de espera en ese puerto.
La comprobacion de otro puerto con TLS tampoco obtuvo una sesion MQTT confirmada.

Se corrigio el puente para usar conexion asincrona y reintentos con espera de
1 a 30 segundos. La correccion se probo y se reinstalo en EC2. El servicio
permanece activo; sus registros actuales confirman reintentos y **no se observo
una suscripcion completada desde ese arranque**.

Por tanto, siguen pendientes el recorrido desde el broker publico hasta EC2 y una
nueva sesion de Wokwi. El estado activo del proceso acredita su ejecucion y sus
reintentos; la recepcion de telemetria requiere otra comprobacion.

## Pruebas locales

| Comprobacion | Resultado |
| --- | --- |
| Servidor | 2 pruebas aprobadas. |
| Automatizacion y configuracion | 15 pruebas aprobadas. |
| CloudFormation | Lint sin errores; advertencia W1011 por `DBPassword` con `NoEcho`. |
| Instalador | `bash -n server/install.sh` aprobado. |
| Integracion Docker | Ubuntu 24.04, PostgreSQL 16, Mosquitto, puente y Nginx: prueba aprobada. |
| Recuperacion MQTT | Se detuvo el broker y se reinicio el puente con el broker ausente; al volver el broker, el mismo proceso recupero la suscripcion sin reiniciarse. |
| Datos locales | Lectura sintetica `TEST60f8db66/1`, 31.2 C y 64.5 %, coincidente en PostgreSQL/API/CSV. Autenticacion, deduplicacion, validacion y persistencia aprobadas. |
| Limpieza | La prueba retiro sus contenedores, volumenes y red. |

## Evidencia y repeticion

Los informes de esta ejecucion estan en la carpeta privada
`.aws-deploy/savia-iot/`: `verification.json` (infraestructura, servicios y TLS),
`live-check.json` (prueba HTTP, persistencia y hashes) y `mqtt-status.json`
(estado real del puente). La carpeta tambien conserva el estado de la pila y
la clave SSH necesarios para futuras instalaciones.

```bash
python3 aws/deploy.py verify --profile savia-lab --region us-east-1
```

Cuando el broker este disponible, iniciar Wokwi y ejecutar `verify` con el `boot`
y `seq` observados en el monitor serial. Conservar la captura y la evidencia antes
de respaldar o cerrar recursos. EC2, RDS y la IP elastica permanecen creados y
consumen presupuesto del laboratorio. La exposicion publica actual utiliza HTTP.
