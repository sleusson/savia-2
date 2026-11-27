#include <Arduino.h>
#include <WiFi.h>
#include <WebServer.h>
#include "esp_camera.h"

#if !__has_include("wifi-config.h")
#error "Copy wifi-config.example.h to wifi-config.h and configure the private Wi-Fi and camera token."
#endif
#include "wifi-config.h"

WebServer server(8081);
bool cameraReady = false;
bool serverReady = false;
bool addressPrinted = false;
uint32_t lastWifiAttempt = 0;

bool initializeCamera() {
  camera_config_t config = {};
  config.pin_pwdn = 32;
  config.pin_reset = -1;
  config.pin_xclk = 0;
  config.pin_sccb_sda = 26;
  config.pin_sccb_scl = 27;
  config.pin_d7 = 35;
  config.pin_d6 = 34;
  config.pin_d5 = 39;
  config.pin_d4 = 36;
  config.pin_d3 = 21;
  config.pin_d2 = 19;
  config.pin_d1 = 18;
  config.pin_d0 = 5;
  config.pin_vsync = 25;
  config.pin_href = 23;
  config.pin_pclk = 22;
  config.xclk_freq_hz = 20000000;
  config.ledc_timer = LEDC_TIMER_0;
  config.ledc_channel = LEDC_CHANNEL_0;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_QVGA;
  config.jpeg_quality = 12;
  config.fb_count = 1;
  esp_err_t error = esp_camera_init(&config);
  if (error != ESP_OK) {
    Serial.printf("Error al iniciar cámara: 0x%x\n", static_cast<unsigned int>(error));
    return false;
  }
  return true;
}

void capture() {
  if (server.hasHeader("Origin")) {
    server.send(403, "text/plain", "Browser origins are not supported");
    return;
  }
  if (server.header("Authorization") != String("Bearer ") + SAVIA_CAMERA_TOKEN) {
    server.sendHeader("WWW-Authenticate", "Bearer");
    server.send(401, "text/plain", "Unauthorized");
    return;
  }
  if (!cameraReady) {
    server.send(503, "text/plain", "Camera unavailable");
    return;
  }
  camera_fb_t *frame = esp_camera_fb_get();
  if (!frame) {
    Serial.println("Captura fallida.");
    server.send(503, "text/plain", "Capture failed");
    return;
  }
  server.sendHeader("Cache-Control", "no-store");
  server.setContentLength(frame->len);
  server.send(200, "image/jpeg", "");
  WiFiClient client = server.client();
  size_t sent = 0;
  while (sent < frame->len && client.connected()) {
    const size_t written = client.write(frame->buf + sent, frame->len - sent);
    if (!written) break;
    sent += written;
  }
  if (sent != frame->len) Serial.println("La transferencia de imagen quedó incompleta.");
  esp_camera_fb_return(frame);
}

void setup() {
  Serial.begin(115200);
  if (strlen(SAVIA_CAMERA_TOKEN) < 32
      || strcmp(SAVIA_CAMERA_TOKEN, "REPLACE_WITH_A_RANDOM_PRIVATE_TOKEN") == 0) {
    Serial.println("Captura desactivada: configure un token privado aleatorio de al menos 32 caracteres.");
    return;
  }
  cameraReady = initializeCamera();
  if (!cameraReady) return;
  const char *headers[] = {"Origin", "Authorization"};
  server.collectHeaders(headers, sizeof(headers) / sizeof(headers[0]));
  server.on("/capture", HTTP_GET, capture);
  server.begin();
  serverReady = true;
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
}

void loop() {
  if (!serverReady) {
    delay(1000);
    return;
  }
  if (WiFi.status() != WL_CONNECTED) {
    addressPrinted = false;
    if (millis() - lastWifiAttempt >= 5000) {
      lastWifiAttempt = millis();
      WiFi.begin(SAVIA_WIFI_SSID, SAVIA_WIFI_PASSWORD);
    }
  } else {
    if (!addressPrinted) {
      Serial.printf("Captura privada: http://%s:8081/capture\n", WiFi.localIP().toString().c_str());
      addressPrinted = true;
    }
    server.handleClient();
  }
  delay(2);
}
