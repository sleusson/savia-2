#include <ArduinoJson.h>
#include <cassert>
#include "WebServer.h"

#define SAVIA_MCP_TOKEN "test-only-random-token-0123456789abcdef"
#include "../../wokwi/v4-sensors/mcp-server.h"

bool sensorValid = false;
bool mpuValid = false;
bool automaticMode = true;
bool fanOn = false;
float temperature = 24.5;
float humidity = 65;
float acceleration[3] = {1, 2, 3};
float gyroscope[3] = {4, 5, 6};

JsonDocument request(const char *body) {
  mcpServer.requestBody = body;
  mcpServer.responseBody.clear();
  mcpPost();
  JsonDocument response;
  if (!mcpServer.responseBody.empty()) {
    assert(!deserializeJson(response, mcpServer.responseBody));
  }
  return response;
}

int main() {
  mcpPost();
  assert(mcpServer.status == 401);
  mcpServer.headers["Authorization"] = String("Bearer ") + SAVIA_MCP_TOKEN;
  mcpServer.headers["Origin"] = "https://untrusted.example";
  mcpPost();
  assert(mcpServer.status == 403);
  mcpServer.headers.erase("Origin");

  auto initialized = request(R"({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}})");
  assert(mcpServer.status == 200);
  assert(initialized["result"]["protocolVersion"] == "2025-06-18");
  request(R"({"jsonrpc":"2.0","method":"notifications/initialized"})");
  assert(mcpServer.status == 202);
  auto listed = request(R"({"jsonrpc":"2.0","id":2,"method":"tools/list"})");
  assert(listed["result"]["tools"].size() == 2);

  auto environment = request(R"({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_environment","arguments":{}}})");
  JsonDocument measurement;
  assert(!deserializeJson(measurement, environment["result"]["content"][0]["text"].as<const char *>()));
  assert(measurement["available"] == false);
  assert(measurement["temperature"].isNull());
  assert(measurement["modelStatus"] == "NOT_DEPLOYED");
  sensorValid = true;
  environment = request(R"({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"get_environment"}})");
  assert(!deserializeJson(measurement, environment["result"]["content"][0]["text"].as<const char *>()));
  assert(measurement["temperature"] == 24.5);

  mpuValid = true;
  auto movement = request(R"({"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"get_movement"}})");
  assert(!deserializeJson(measurement, movement["result"]["content"][0]["text"].as<const char *>()));
  assert(measurement["acceleration"]["z"] == 3);
  auto invalid = request(R"({"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"get_movement","arguments":{"unexpected":1}}})");
  assert(invalid["error"]["code"] == -32602);
  auto missing = request(R"({"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"missing"}})");
  assert(missing["error"]["code"] == -32602);

  mcpServer.headers["MCP-Protocol-Version"] = "invalid";
  mcpPost();
  assert(mcpServer.status == 400);
}
