/* Savia IoT 4.0 sensor node. Outputs are simulated; do not connect real loads. */
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <DHTesp.h>
#include <Adafruit_MPU6050.h>
#include <Adafruit_Sensor.h>
#include <LiquidCrystal_I2C.h>
#include <Wire.h>
#include <time.h>

#ifndef SAVIA_PHYSICAL
#define SAVIA_PHYSICAL 0
#endif

#if SAVIA_PHYSICAL
#if !__has_include("wifi-config.h")
#error "Copy wifi-config.example.h to wifi-config.h and configure the private Wi-Fi and MCP token."
#endif
#include "wifi-config.h"
#include "mcp-server.h"
#ifndef SAVIA_ALLOW_PUBLIC_CLOUD
#define SAVIA_ALLOW_PUBLIC_CLOUD 0
#endif
#ifndef SAVIA_CAPTURE_DATA
#define SAVIA_CAPTURE_DATA 0
#endif
#endif

#if __has_include("credentials.h")
#include "credentials.h"
#else
#define AWS_IOT_ENDPOINT ""
#define AWS_DEVICE_ID "savia-v4-sensors"
static const char AWS_ROOT_CA[] = "";
static const char AWS_DEVICE_CERT[] = "";
static const char AWS_PRIVATE_KEY[] = "";
#endif

constexpr uint8_t PIN_DHT = 15;
constexpr uint8_t PIN_RELAY = 26;
constexpr uint8_t PIN_ALERT = 27;
constexpr uint8_t PIN_AUTO = 18;
constexpr uint8_t PIN_ON = 19;
constexpr uint8_t PIN_OFF = 23;
constexpr uint32_t READ_INTERVAL_MS = 2200;
constexpr uint32_t PUBLISH_INTERVAL_MS = 5000;
constexpr uint32_t MOTION_INTERVAL_MS = 20;

#if SAVIA_PHYSICAL
const char *const TOPIC_TELEMETRY = "savia/v4/sensors/telemetry";
const char *const TOPIC_ALERTS = "savia/v4/sensors/alerts";
const char *const TOPIC_STATUS = "savia/v4/sensors/status";
const char *const TOPIC_ACTUATOR = "savia/v4/sensors/actuator";
const char *const TOPIC_ACK = "savia/v4/sensors/ack";
#else
const char *const TOPIC_TELEMETRY = "uao/invernadero/477744536654042113/v2/telemetry";
const char *const TOPIC_ALERTS = "uao/invernadero/477744536654042113/v2/alerts";
const char *const TOPIC_STATUS = "uao/invernadero/477744536654042113/v2/status";
const char *const TOPIC_ACTUATOR = "uao/invernadero/477744536654042113/v2/command";
const char *const TOPIC_ACK = "uao/invernadero/477744536654042113/v2/ack";
#endif

DHTesp dht;
Adafruit_MPU6050 mpu;
LiquidCrystal_I2C lcd(0x27, 20, 4);
#if SAVIA_PHYSICAL
WiFiClientSecure network;
#else
WiFiClient network;
#endif
PubSubClient mqtt(network);

struct Button {
  explicit Button(uint8_t buttonPin) : pin(buttonPin) {}
  uint8_t pin;
  bool previous = HIGH;
  bool stable = HIGH;
  uint32_t changedAt = 0;
};

Button buttonAuto{PIN_AUTO};
Button buttonOn{PIN_ON};
Button buttonOff{PIN_OFF};

char bootId[9]{};
uint32_t sequence = 0;
uint32_t lastRead = 0;
uint32_t lastPublish = 0;
uint32_t lastMotionRead = 0;
uint32_t lastWifiAttempt = 0;
uint32_t lastMqttAttempt = 0;
uint32_t manualUntil = 0;
uint32_t cutAt = 0;
uint32_t cutUntil = 0;
float temperature = 0;
float humidity = 0;
float acceleration[3]{};
float gyroscope[3]{};
bool sensorValid = false;
bool mpuValid = false;
bool automaticMode = true;
bool fanOn = false;
bool mqttWasConnected = false;
String lastAlert;
uint32_t lastCommandReferenceUptime = 0;
bool hasAcceptedCommand = false;

bool pressed(Button &button) {
  const bool value = digitalRead(button.pin);
  if (value != button.previous) {
    button.previous = value;
    button.changedAt = millis();
  }
  if (millis() - button.changedAt >= 30 && value != button.stable) {
    button.stable = value;
    return value == LOW;
  }
  return false;
}

uint8_t alarmCode() {
  if (!sensorValid) return 3;
  if (humidity < 50) return 1;
  if (humidity > 85) return 2;
  return 0;
}

const char *alarmName(uint8_t code) {
  switch (code) {
    case 1: return "BAJA";
    case 2: return "ALTA";
    case 3: return "SENSOR";
    default: return "NORMAL";
  }
}

void updateControl() {
  if (!sensorValid) {
    fanOn = false;
  } else if (automaticMode) {
    if (temperature > 30) fanOn = true;
    else if (temperature < 27) fanOn = false;
  }
  digitalWrite(PIN_RELAY, fanOn ? HIGH : LOW);
  digitalWrite(PIN_ALERT, alarmCode() == 0 ? LOW : HIGH);
}

void renderDisplay() {
  auto row = [](uint8_t index, String value) {
    value = value.substring(0, 20);
    while (value.length() < 20) value += ' ';
    lcd.setCursor(0, index);
    lcd.print(value);
  };
  row(0, sensorValid ? "Temp: " + String(temperature, 1) + " C" : "DHT22 SIN LECTURA");
  row(1, sensorValid ? "Humedad: " + String(humidity, 1) + " %" : "Revisar sensor");
  row(2, String(automaticMode ? "AUTO" : "MANUAL") + " | VENT " + (fanOn ? "ON" : "OFF"));
#if SAVIA_PHYSICAL
  row(3, mqtt.connected() ? "AWS IoT conectado" : "Control local");
#else
  row(3, mqtt.connected() ? "Dashboard conectado" : "Control local");
#endif
}

void sampleMotion() {
  if (!mpuValid) return;
  sensors_event_t accel, gyro, sensorTemperature;
  mpu.getEvent(&accel, &gyro, &sensorTemperature);
  acceleration[0] = accel.acceleration.x;
  acceleration[1] = accel.acceleration.y;
  acceleration[2] = accel.acceleration.z;
  gyroscope[0] = gyro.gyro.x;
  gyroscope[1] = gyro.gyro.y;
  gyroscope[2] = gyro.gyro.z;
#if SAVIA_PHYSICAL && SAVIA_CAPTURE_DATA
  Serial.printf("DATA_MOTION,%lu,%.6f,%.6f,%.6f,%.6f,%.6f,%.6f\n",
                static_cast<unsigned long>(millis()), acceleration[0], acceleration[1], acceleration[2],
                gyroscope[0], gyroscope[1], gyroscope[2]);
#endif
}

void publishStatus(bool online) {
  if (!mqtt.connected()) return;
  JsonDocument doc;
  doc["deviceId"] = AWS_DEVICE_ID;
  doc["online"] = online;
  doc["simulation"] = !SAVIA_PHYSICAL;
  String payload;
  serializeJson(doc, payload);
  mqtt.publish(TOPIC_STATUS, payload.c_str(), true);
}

bool publishAlert(const char *code, const char *detail) {
  if (!mqtt.connected()) return false;
  JsonDocument doc;
  doc["deviceId"] = AWS_DEVICE_ID;
  doc["timestamp"] = static_cast<uint64_t>(time(nullptr)) * 1000;
  doc["boot"] = bootId;
  doc["seq"] = sequence;
  doc["alert"] = true;
  doc["code"] = code;
  doc["detail"] = detail;
  doc["source"] = "rule_based";
  doc["simulation"] = !SAVIA_PHYSICAL;
  String payload;
  serializeJson(doc, payload);
  return mqtt.publish(TOPIC_ALERTS, payload.c_str(), false);
}

void publishTelemetry() {
  if (!mqtt.connected()) return;
  JsonDocument doc;
#if SAVIA_PHYSICAL
  doc["deviceId"] = AWS_DEVICE_ID;
  doc["timestamp"] = static_cast<uint64_t>(time(nullptr)) * 1000;
  doc["v"] = 4;
  doc["boot"] = bootId;
  doc["seq"] = ++sequence;
  doc["up"] = millis();
  doc["sensorValid"] = sensorValid;
  doc["mpuAvailable"] = mpuValid;
  doc["reason"] = "lectura";
  if (sensorValid) {
    doc["temperature"] = temperature;
    doc["humidity"] = humidity;
  } else {
    doc["temperature"] = nullptr;
    doc["humidity"] = nullptr;
  }
  doc["mode"] = automaticMode ? "AUTO" : "MANUAL";
  doc["fan"] = fanOn;
  doc["alarm"] = alarmName(alarmCode());
  doc["acceleration"]["x"] = acceleration[0];
  doc["acceleration"]["y"] = acceleration[1];
  doc["acceleration"]["z"] = acceleration[2];
  doc["gyroscope"]["x"] = gyroscope[0];
  doc["gyroscope"]["y"] = gyroscope[1];
  doc["gyroscope"]["z"] = gyroscope[2];
  doc["environmentPrediction"] = nullptr;
  doc["movementPrediction"] = nullptr;
  doc["modelStatus"] = "NOT_DEPLOYED";
  doc["simulation"] = !SAVIA_PHYSICAL;
#else
  const time_t currentTime = time(nullptr);
  doc["v"] = 2;
  doc["boot"] = bootId;
  doc["seq"] = ++sequence;
  doc["up"] = millis();
  doc["ts"] = currentTime > 0 ? static_cast<uint64_t>(currentTime) * 1000 : 0;
  if (sensorValid) {
    doc["temperature"] = temperature;
    doc["humidity"] = humidity;
  } else {
    doc["temperature"] = nullptr;
    doc["humidity"] = nullptr;
  }
  doc["mode"] = automaticMode ? "AUTO" : "MANUAL";
  doc["fan"] = fanOn;
  doc["alarm"] = alarmName(alarmCode());
  doc["reason"] = "lectura";
  doc["simulation"] = true;
  doc["mpuAvailable"] = mpuValid;
  if (mpuValid) {
    doc["acceleration"]["x"] = acceleration[0];
    doc["acceleration"]["y"] = acceleration[1];
    doc["acceleration"]["z"] = acceleration[2];
    doc["gyroscope"]["x"] = gyroscope[0];
    doc["gyroscope"]["y"] = gyroscope[1];
    doc["gyroscope"]["z"] = gyroscope[2];
  }
#endif

  String payload;
  serializeJson(doc, payload);
  if (!mqtt.publish(TOPIC_TELEMETRY, payload.c_str(), false)) {
    Serial.println("MQTT publish fallido; el control local continúa.");
  }
  Serial.printf("Muestra #%lu | T=%.1f C HR=%.1f%% | %s %s\n",
                static_cast<unsigned long>(sequence), temperature, humidity,
                automaticMode ? "AUTO" : "MANUAL", fanOn ? "VENT=ON" : "VENT=OFF");

  const uint8_t code = alarmCode();
  const char *alertCode = code != 0 ? alarmName(code) : (temperature > 38 ? "TEMP_HIGH" : "");
  const String currentAlert = alertCode;
  if (alertCode[0] == '\0') {
    lastAlert = "";
  } else if (currentAlert != lastAlert
             && publishAlert(alertCode, code != 0
               ? "Umbral de humedad o lectura del sensor."
               : "Temperatura ambiental sobre 38 C.")) {
    lastAlert = currentAlert;
  }
}

void setMode(bool automatic, bool turnOn, const char *source) {
  automaticMode = automatic;
  if (automatic) {
    manualUntil = 0;
  } else {
    fanOn = turnOn && sensorValid;
    manualUntil = millis() + 180000;
  }
  updateControl();
  renderDisplay();
  Serial.printf("Modo %s desde %s; ventilación %s\n",
                automaticMode ? "AUTO" : "MANUAL", source, fanOn ? "ON" : "OFF");
}

void onMessage(char *topic, byte *payload, unsigned int length) {
  if (String(topic) != TOPIC_ACTUATOR || length > 256) return;
  JsonDocument doc;
  if (deserializeJson(doc, payload, length)) return;
  const char *operation = doc["op"] | "";
  const char *targetBoot = doc["boot"] | "";
  if (strcmp(operation, "SYNC") == 0 && String(targetBoot) == bootId) return;
  const String id = doc["id"] | "";
  const uint32_t referenceUptime = doc["ref_up"] | UINT32_MAX;
  bool ok = false;
  const char *error = "";
  if (id.isEmpty() || id.length() > 64) {
    error = "id_invalido";
  } else if (String(targetBoot) != bootId) {
    error = "sesion_vencida";
  } else if (referenceUptime == UINT32_MAX
             || static_cast<uint32_t>(millis() - referenceUptime) > 30000) {
    error = "orden_vencida";
  } else if (hasAcceptedCommand
             && static_cast<int32_t>(referenceUptime - lastCommandReferenceUptime) <= 0) {
    error = "orden_repetida";
  } else if (strcmp(operation, "ON") == 0 && !sensorValid) {
    error = "sensor_sin_lectura";
  } else if (strcmp(operation, "AUTO") == 0) {
    setMode(true, false, "AWS IoT");
    ok = true;
  } else if (strcmp(operation, "ON") == 0) {
    setMode(false, true, "AWS IoT");
    ok = true;
  } else if (strcmp(operation, "OFF") == 0) {
    setMode(false, false, "AWS IoT");
    ok = true;
  } else if (strcmp(operation, "CUT") == 0) {
#if SAVIA_PHYSICAL
    error = "simulacion_solo";
#else
    cutAt = millis() + 1200;
    ok = true;
#endif
  } else {
    error = "orden_desconocida";
  }
  if (ok) {
    lastCommandReferenceUptime = referenceUptime;
    hasAcceptedCommand = true;
  }
  JsonDocument ack;
  ack["id"] = id;
  ack["ok"] = ok;
  ack["boot"] = bootId;
  if (!ok) ack["error"] = error;
  String response;
  serializeJson(ack, response);
  mqtt.publish(TOPIC_ACK, response.c_str(), false);
}

void connectWifi() {
  const uint32_t now = millis();
  if (cutAt && static_cast<int32_t>(now - cutAt) >= 0) {
    cutAt = 0;
    cutUntil = now + 20000;
    mqtt.publish(TOPIC_STATUS, "{\"deviceId\":\"savia-v4-sensors\",\"online\":false,\"simulation\":true}", true);
    mqtt.disconnect();
    WiFi.setAutoReconnect(false);
    WiFi.disconnect();
    automaticMode = true;
    manualUntil = 0;
    updateControl();
    renderDisplay();
    mqttWasConnected = false;
    Serial.println("Prueba simulada: Wi-Fi desconectado durante 20 s; control local en AUTO.");
    return;
  }
  if (cutUntil && static_cast<int32_t>(now - cutUntil) < 0) return;
  if (cutUntil) {
    cutUntil = 0;
    lastWifiAttempt = 0;
    WiFi.setAutoReconnect(true);
  }
  if (WiFi.status() == WL_CONNECTED || millis() - lastWifiAttempt < 5000) return;
  lastWifiAttempt = millis();
#if SAVIA_PHYSICAL
  WiFi.begin(SAVIA_WIFI_SSID, SAVIA_WIFI_PASSWORD);
#else
  WiFi.begin("Wokwi-GUEST", "", 6);
#endif
}

void connectMqtt() {
#if SAVIA_PHYSICAL && !SAVIA_ALLOW_PUBLIC_CLOUD
  return;
#endif
#if SAVIA_PHYSICAL
  if (AWS_IOT_ENDPOINT[0] == '\0' || WiFi.status() != WL_CONNECTED || mqtt.connected()
      || millis() - lastMqttAttempt < 5000 || time(nullptr) < 1700000000) return;
  lastMqttAttempt = millis();
  if (mqtt.connect(AWS_DEVICE_ID, TOPIC_STATUS, 0, true,
#if SAVIA_PHYSICAL
                   "{\"deviceId\":\"savia-v4-sensors\",\"online\":false,\"simulation\":false}")) {
#else
                   "{\"deviceId\":\"savia-v4-sensors\",\"online\":false,\"simulation\":true}")) {
#endif
    mqtt.subscribe(TOPIC_ACTUATOR);
    publishStatus(true);
    mqttWasConnected = true;
    Serial.println("Conectado a AWS IoT Core por MQTT mTLS.");
  } else {
    Serial.printf("AWS IoT no disponible (estado %d); control local activo.\n", mqtt.state());
  }
#else
  if (WiFi.status() != WL_CONNECTED || mqtt.connected()
      || millis() - lastMqttAttempt < 5000) return;
  lastMqttAttempt = millis();
  const String clientId = "savia-v4-" + String(bootId);
  if (mqtt.connect(clientId.c_str(), TOPIC_STATUS, 0, true,
                   "{\"deviceId\":\"savia-v4-sensors\",\"online\":false,\"simulation\":true}")) {
    mqtt.subscribe(TOPIC_ACTUATOR);
    publishStatus(true);
    mqttWasConnected = true;
    Serial.println("Conectado al MQTT de prueba; dashboard habilitado.");
  } else {
    Serial.printf("MQTT de prueba no disponible (estado %d); control local activo.\n", mqtt.state());
  }
#endif
}

void setup() {
  Serial.begin(115200);
  snprintf(bootId, sizeof(bootId), "%08lx", static_cast<unsigned long>(esp_random()));
  pinMode(PIN_RELAY, OUTPUT);
  pinMode(PIN_ALERT, OUTPUT);
  pinMode(PIN_AUTO, INPUT_PULLUP);
  pinMode(PIN_ON, INPUT_PULLUP);
  pinMode(PIN_OFF, INPUT_PULLUP);
  digitalWrite(PIN_RELAY, LOW);
  digitalWrite(PIN_ALERT, LOW);

  Wire.begin(21, 22);
  lcd.init();
  lcd.backlight();
  dht.setup(PIN_DHT, DHTesp::DHT22);
  mpuValid = mpu.begin();
  if (mpuValid) {
    mpu.setAccelerometerRange(MPU6050_RANGE_8_G);
    mpu.setGyroRange(MPU6050_RANGE_500_DEG);
    mpu.setFilterBandwidth(MPU6050_BAND_21_HZ);
  } else {
    Serial.println("MPU6050 no detectado; las mediciones ambientales continúan.");
  }

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
#if SAVIA_PHYSICAL
  network.setCACert(AWS_ROOT_CA);
  network.setCertificate(AWS_DEVICE_CERT);
  network.setPrivateKey(AWS_PRIVATE_KEY);
  mqtt.setServer(AWS_IOT_ENDPOINT, 8883);
#else
  mqtt.setServer("test.mosquitto.org", 1883);
#endif
  mqtt.setBufferSize(2048);
  mqtt.setKeepAlive(30);
  mqtt.setCallback(onMessage);

  Serial.printf("Savia IoT 4.0 | %s | sesión %s\n", SAVIA_PHYSICAL ? "físico" : "simulación", bootId);
#if SAVIA_PHYSICAL
  startMcpServer();
#if !SAVIA_ALLOW_PUBLIC_CLOUD
  Serial.println("AWS desactivado: la API existente es pública y fue diseñada para simulación.");
#endif
#endif
#if SAVIA_PHYSICAL
  if (AWS_IOT_ENDPOINT[0] == '\0') {
    Serial.println("AWS pendiente: copie credentials.example.h a credentials.h y configure credenciales privadas.");
  }
#else
  Serial.println("Simulación Wokwi: MQTT público de pruebas para el dashboard.");
#endif
  connectWifi();
  renderDisplay();
}

void loop() {
  const uint32_t now = millis();
  connectWifi();
  connectMqtt();
#if SAVIA_PHYSICAL
  handleMcpClient();
#endif
  if (mqtt.connected()) mqtt.loop();
  if (mqttWasConnected && !mqtt.connected()) {
    mqttWasConnected = false;
    automaticMode = true;
    manualUntil = 0;
    updateControl();
    renderDisplay();
    Serial.println("AWS desconectado; control local regresa a AUTO.");
  }

  if (pressed(buttonAuto)) setMode(true, false, "botón");
  if (pressed(buttonOn)) setMode(false, true, "botón");
  if (pressed(buttonOff)) setMode(false, false, "botón");

  if (now - lastMotionRead >= MOTION_INTERVAL_MS) {
    lastMotionRead = now;
    sampleMotion();
  }
  if (now - lastRead >= READ_INTERVAL_MS) {
    lastRead = now;
    const TempAndHumidity reading = dht.getTempAndHumidity();
    sensorValid = !isnan(reading.temperature) && !isnan(reading.humidity)
      && reading.temperature >= -40 && reading.temperature <= 80
      && reading.humidity >= 0 && reading.humidity <= 100;
    if (sensorValid) {
      temperature = reading.temperature;
      humidity = reading.humidity;
#if SAVIA_PHYSICAL && SAVIA_CAPTURE_DATA
      Serial.printf("DATA_ENV,%lu,%.2f,%.2f\n", static_cast<unsigned long>(millis()),
                    temperature, humidity);
#endif
    }
    updateControl();
    renderDisplay();
  }
  if (manualUntil && static_cast<int32_t>(now - manualUntil) >= 0) {
    setMode(true, false, "fin del control manual");
  }
  if (now - lastPublish >= PUBLISH_INTERVAL_MS) {
    lastPublish = now;
    publishTelemetry();
  }
  delay(2);
}
