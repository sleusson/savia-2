#pragma once

#include <WebServer.h>

extern bool sensorValid;
extern bool mpuValid;
extern bool automaticMode;
extern bool fanOn;
extern float temperature;
extern float humidity;
extern float acceleration[3];
extern float gyroscope[3];

WebServer mcpServer(8080);
bool mcpEnabled = false;
bool mcpAddressPrinted = false;
uint32_t mcpWindowStart = 0;
unsigned int mcpRequestsInWindow = 0;

void mcpJsonResponse(int status, JsonDocument &response) {
  String body;
  serializeJson(response, body);
  mcpServer.sendHeader("Cache-Control", "no-store");
  mcpServer.send(status, "application/json", body);
}

bool mcpAuthorized() {
  if (mcpServer.hasHeader("Origin")) {
    mcpServer.send(403, "text/plain", "Browser origins are not supported");
    return false;
  }
  if (mcpServer.header("Authorization") != String("Bearer ") + SAVIA_MCP_TOKEN) {
    mcpServer.sendHeader("WWW-Authenticate", "Bearer");
    mcpServer.send(401, "text/plain", "Unauthorized");
    return false;
  }
  const uint32_t now = millis();
  if (now - mcpWindowStart >= 1000) {
    mcpWindowStart = now;
    mcpRequestsInWindow = 0;
  }
  if (++mcpRequestsInWindow > 20) {
    mcpServer.send(429, "text/plain", "Too many requests");
    return false;
  }
  return true;
}

void mcpError(JsonDocument &response, int code, const char *message) {
  response["error"]["code"] = code;
  response["error"]["message"] = message;
  mcpJsonResponse(200, response);
}

void mcpPost() {
  if (!mcpAuthorized()) return;
  const String protocol = mcpServer.header("MCP-Protocol-Version");
  if (protocol.length() && protocol != "2025-06-18") {
    mcpServer.send(400, "text/plain", "Unsupported MCP protocol version");
    return;
  }
  const String body = mcpServer.arg("plain");
  if (body.length() > 2048) {
    mcpServer.send(413, "text/plain", "Request too large");
    return;
  }
  JsonDocument input;
  JsonDocument response;
  response["jsonrpc"] = "2.0";
  response["id"] = nullptr;
  if (deserializeJson(input, body)) {
    mcpError(response, -32700, "Parse error");
    return;
  }
  if (!input.is<JsonObject>() || input["jsonrpc"] != "2.0"
      || !input["method"].is<const char *>()) {
    mcpError(response, -32600, "Invalid Request");
    return;
  }
  JsonVariantConst id = input["id"];
  if (id.isNull()) {
    mcpServer.send(202, "text/plain", "");
    return;
  }
  if (!id.is<const char *>() && !id.is<long>()) {
    mcpError(response, -32600, "Invalid Request");
    return;
  }
  response["id"].set(id);
  const char *method = input["method"];
  if (strcmp(method, "initialize") == 0) {
    response["result"]["protocolVersion"] = "2025-06-18";
    response["result"]["capabilities"]["tools"].to<JsonObject>();
    response["result"]["serverInfo"]["name"] = "savia-esp32";
    response["result"]["serverInfo"]["version"] = "0.1.0";
  } else if (strcmp(method, "ping") == 0) {
    response["result"].to<JsonObject>();
  } else if (strcmp(method, "tools/list") == 0) {
    JsonArray tools = response["result"]["tools"].to<JsonArray>();
    JsonObject environment = tools.add<JsonObject>();
    environment["name"] = "get_environment";
    environment["description"] = "Read temperature, humidity, ventilation and environmental model status.";
    environment["inputSchema"]["type"] = "object";
    environment["inputSchema"]["properties"].to<JsonObject>();
    environment["inputSchema"]["additionalProperties"] = false;
    JsonObject motion = tools.add<JsonObject>();
    motion["name"] = "get_movement";
    motion["description"] = "Read MPU6050 acceleration, gyroscope and movement model status.";
    motion["inputSchema"]["type"] = "object";
    motion["inputSchema"]["properties"].to<JsonObject>();
    motion["inputSchema"]["additionalProperties"] = false;
  } else if (strcmp(method, "tools/call") == 0) {
    const char *name = input["params"]["name"] | "";
    JsonVariantConst arguments = input["params"]["arguments"];
    if ((!arguments.isNull() && !arguments.is<JsonObjectConst>())
        || (arguments.is<JsonObjectConst>() && arguments.size() != 0)) {
      mcpError(response, -32602, "Invalid tool arguments");
      return;
    }
    JsonDocument measurement;
    if (strcmp(name, "get_environment") == 0) {
      measurement["available"] = sensorValid;
      if (sensorValid) {
        measurement["temperature"] = temperature;
        measurement["humidity"] = humidity;
      } else {
        measurement["temperature"] = nullptr;
        measurement["humidity"] = nullptr;
      }
      measurement["fan"] = fanOn;
      measurement["mode"] = automaticMode ? "AUTO" : "MANUAL";
    } else if (strcmp(name, "get_movement") == 0) {
      measurement["available"] = mpuValid;
      if (mpuValid) {
        measurement["acceleration"]["x"] = acceleration[0];
        measurement["acceleration"]["y"] = acceleration[1];
        measurement["acceleration"]["z"] = acceleration[2];
        measurement["gyroscope"]["x"] = gyroscope[0];
        measurement["gyroscope"]["y"] = gyroscope[1];
        measurement["gyroscope"]["z"] = gyroscope[2];
      }
    } else {
      mcpError(response, -32602, "Unknown tool");
      return;
    }
    measurement["modelStatus"] = "NOT_DEPLOYED";
    measurement["prediction"] = nullptr;
    measurement["simulation"] = false;
    String text;
    serializeJson(measurement, text);
    JsonObject content = response["result"]["content"].to<JsonArray>().add<JsonObject>();
    content["type"] = "text";
    content["text"] = text;
  } else {
    mcpError(response, -32601, "Method not found");
    return;
  }
  mcpJsonResponse(200, response);
}

void startMcpServer() {
  if (strlen(SAVIA_MCP_TOKEN) < 32 || strcmp(SAVIA_MCP_TOKEN, "REPLACE_WITH_A_RANDOM_PRIVATE_TOKEN") == 0) {
    Serial.println("MCP desactivado: configure un token privado aleatorio de al menos 32 caracteres.");
    return;
  }
  const char *headers[] = {"Origin", "Authorization", "MCP-Protocol-Version"};
  mcpServer.collectHeaders(headers, sizeof(headers) / sizeof(headers[0]));
  mcpServer.on("/mcp", HTTP_POST, mcpPost);
  mcpServer.on("/mcp", HTTP_GET, []() {
    if (mcpAuthorized()) mcpServer.send(405, "text/plain", "SSE not supported");
  });
  mcpServer.begin();
  mcpEnabled = true;
}

void handleMcpClient() {
  if (!mcpEnabled) return;
  if (WiFi.status() == WL_CONNECTED) {
    if (!mcpAddressPrinted) {
      Serial.printf("MCP privado: http://%s:8080/mcp\n", WiFi.localIP().toString().c_str());
      mcpAddressPrinted = true;
    }
    mcpServer.handleClient();
  } else {
    mcpAddressPrinted = false;
  }
}
