/* Savia IoT 4.0 vision node. The image is a local fixture, not a camera capture. */
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <time.h>

#if __has_include("credentials.h")
#include "credentials.h"
#else
#define AWS_IOT_ENDPOINT ""
#define AWS_DEVICE_ID "savia-v4-vision"
static const char AWS_ROOT_CA[] = "";
static const char AWS_DEVICE_CERT[] = "";
static const char AWS_PRIVATE_KEY[] = "";
#endif

#if __has_include("plant_health_inferencing.h") && __has_include("plant_image.h")
#include "plant_health_inferencing.h"
#include "plant_image.h"
#define SAVIA_VISION_MODEL_READY 1
#else
#define SAVIA_VISION_MODEL_READY 0
#endif

#ifndef SAVIA_MODEL_VERSION
#define SAVIA_MODEL_VERSION "NOT_SET"
#endif
#ifndef SAVIA_HEALTHY_LABEL
#define SAVIA_HEALTHY_LABEL "healthy"
#endif

constexpr uint8_t PIN_MODEL_STATUS = 27;
constexpr uint32_t PUBLISH_INTERVAL_MS = 10000;
constexpr float MIN_CONFIDENCE = 0.70f;
const char *const TOPIC_TELEMETRY = "savia/v4/vision/telemetry";
const char *const TOPIC_ALERTS = "savia/v4/vision/alerts";
const char *const TOPIC_STATUS = "savia/v4/vision/status";

WiFiClientSecure tls;
PubSubClient mqtt(tls);
uint32_t sequence = 0;
uint32_t lastPublish = 0;
uint32_t lastWifiAttempt = 0;
uint32_t lastMqttAttempt = 0;
char bootId[9]{};
String lastAlert;

struct Prediction {
  bool ready = false;
  String label;
  float confidence = 0;
};

#if SAVIA_VISION_MODEL_READY
static_assert(sizeof(PLANT_IMAGE_DATA) == EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE,
              "The generated image must match the model input frame size.");

int imageSignal(size_t offset, size_t length, float *output) {
  if (offset + length > EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE) return -1;
  for (size_t index = 0; index < length; ++index) {
    output[index] = PLANT_IMAGE_DATA[offset + index];
  }
  return 0;
}

Prediction inferPlantHealth() {
  signal_t signal;
  signal.total_length = EI_CLASSIFIER_DSP_INPUT_FRAME_SIZE;
  signal.get_data = imageSignal;
  ei_impulse_result_t result = {};
  const EI_IMPULSE_ERROR status = run_classifier(&signal, &result, false);
  if (status != EI_IMPULSE_OK) {
    Serial.printf("Inferencia fallida: %d\n", status);
    return {};
  }
  Prediction prediction;
  prediction.ready = true;
  for (size_t index = 0; index < EI_CLASSIFIER_LABEL_COUNT; ++index) {
    const auto &candidate = result.classification[index];
    if (candidate.value > prediction.confidence) {
      prediction.label = candidate.label;
      prediction.confidence = candidate.value;
    }
  }
  return prediction;
}
#else
Prediction inferPlantHealth() {
  return {};
}
#endif

void publishStatus(bool online) {
  if (!mqtt.connected()) return;
  JsonDocument doc;
  doc["deviceId"] = AWS_DEVICE_ID;
  doc["online"] = online;
  doc["simulation"] = true;
  String payload;
  serializeJson(doc, payload);
  mqtt.publish(TOPIC_STATUS, payload.c_str(), true);
}

void publishPrediction(const Prediction &prediction) {
  if (!mqtt.connected()) return;
  const uint64_t timestamp = static_cast<uint64_t>(time(nullptr)) * 1000;
  JsonDocument doc;
  doc["deviceId"] = AWS_DEVICE_ID;
  doc["timestamp"] = timestamp;
  doc["v"] = 4;
  doc["boot"] = bootId;
  doc["seq"] = ++sequence;
  doc["simulation"] = true;
  doc["modelStatus"] = prediction.ready ? "READY" : "NOT_DEPLOYED";
  if (prediction.ready) {
    doc["classification"] = prediction.label;
    doc["confidence"] = prediction.confidence;
    doc["modelVersion"] = SAVIA_MODEL_VERSION;
  } else {
    doc["classification"] = nullptr;
    doc["confidence"] = nullptr;
  }
  String payload;
  serializeJson(doc, payload);
  if (!mqtt.publish(TOPIC_TELEMETRY, payload.c_str(), false)) {
    Serial.println("Publicación AWS fallida; se reintentará en el siguiente ciclo.");
    return;
  }

  Serial.printf("Imagen #%lu | %s",
                static_cast<unsigned long>(sequence),
                prediction.ready ? prediction.label.c_str() : "modelo/dataset pendiente");
  if (prediction.ready) Serial.printf(" (%.1f%%)", prediction.confidence * 100.0f);
  Serial.println();

  const bool alert = prediction.ready && prediction.confidence >= MIN_CONFIDENCE
    && prediction.label != SAVIA_HEALTHY_LABEL;
  const String currentAlert = alert ? prediction.label : "";
  if (!alert) {
    lastAlert = "";
  } else if (currentAlert != lastAlert) {
    JsonDocument alertDoc;
    alertDoc["deviceId"] = AWS_DEVICE_ID;
    alertDoc["timestamp"] = timestamp;
    alertDoc["boot"] = bootId;
    alertDoc["seq"] = sequence;
    alertDoc["alert"] = true;
    alertDoc["code"] = "PLANT_HEALTH";
    alertDoc["detail"] = prediction.label;
    alertDoc["confidence"] = prediction.confidence;
    alertDoc["source"] = "edge_model";
    alertDoc["simulation"] = true;
    String alertPayload;
    serializeJson(alertDoc, alertPayload);
    if (mqtt.publish(TOPIC_ALERTS, alertPayload.c_str(), false)) {
      lastAlert = currentAlert;
    }
  }
}

void connectWifi() {
  if (WiFi.status() == WL_CONNECTED || millis() - lastWifiAttempt < 5000) return;
  lastWifiAttempt = millis();
  WiFi.begin("Wokwi-GUEST", "", 6);
}

void connectAws() {
  if (AWS_IOT_ENDPOINT[0] == '\0' || WiFi.status() != WL_CONNECTED || mqtt.connected()
      || millis() - lastMqttAttempt < 5000 || time(nullptr) < 1700000000) return;
  lastMqttAttempt = millis();
  if (mqtt.connect(AWS_DEVICE_ID, TOPIC_STATUS, 0, true,
                   "{\"deviceId\":\"savia-v4-vision\",\"online\":false,\"simulation\":true}")) {
    publishStatus(true);
    Serial.println("Nodo de visión conectado a AWS IoT Core.");
  } else {
    Serial.printf("AWS IoT no disponible (estado %d).\n", mqtt.state());
  }
}

void setup() {
  Serial.begin(115200);
  snprintf(bootId, sizeof(bootId), "%08lx", static_cast<unsigned long>(esp_random()));
  pinMode(PIN_MODEL_STATUS, OUTPUT);
  digitalWrite(PIN_MODEL_STATUS, LOW);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  tls.setCACert(AWS_ROOT_CA);
  tls.setCertificate(AWS_DEVICE_CERT);
  tls.setPrivateKey(AWS_PRIVATE_KEY);
  mqtt.setServer(AWS_IOT_ENDPOINT, 8883);
  mqtt.setBufferSize(2048);
  mqtt.setKeepAlive(30);
  connectWifi();
#if SAVIA_VISION_MODEL_READY
  digitalWrite(PIN_MODEL_STATUS, HIGH);
  Serial.printf("Modelo Edge Impulse listo; entrada %dx%d.\n",
                EI_CLASSIFIER_INPUT_WIDTH, EI_CLASSIFIER_INPUT_HEIGHT);
#else
  Serial.println("Sin clasificador o imagen: no se publicarán predicciones ficticias.");
#endif
  if (AWS_IOT_ENDPOINT[0] == '\0') {
    Serial.println("AWS pendiente: configure credentials.h con credenciales privadas.");
  }
}

void loop() {
  connectWifi();
  connectAws();
  if (mqtt.connected()) mqtt.loop();
  if (millis() - lastPublish >= PUBLISH_INTERVAL_MS) {
    lastPublish = millis();
    const Prediction prediction = inferPlantHealth();
    if (prediction.ready) {
      Serial.printf("Inferencia local: %s (%.1f%%)\n",
                    prediction.label.c_str(), prediction.confidence * 100.0f);
    }
    publishPrediction(prediction);
  }
  delay(2);
}
