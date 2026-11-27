#pragma once

#include <cstdint>
#include <cstdio>
#include <cstring>
#include <functional>
#include <map>
#include <string>

using String = std::string;
constexpr int HTTP_POST = 1;
constexpr int HTTP_GET = 2;
constexpr int WL_CONNECTED = 3;

inline uint32_t millis() { return 10000; }

struct FakeSerial {
  template <typename... Args>
  void printf(const char *, Args...) {}
  void println(const char *) {}
};
inline FakeSerial Serial;

struct FakeAddress {
  String toString() const { return "192.0.2.1"; }
};
struct FakeWiFi {
  int status() const { return WL_CONNECTED; }
  FakeAddress localIP() const { return {}; }
};
inline FakeWiFi WiFi;

struct WebServer {
  explicit WebServer(int) {}
  std::map<String, String> headers;
  String requestBody;
  String responseBody;
  int status = 0;
  bool hasHeader(const String &name) { return headers.count(name) != 0; }
  String header(const String &name) {
    auto it = headers.find(name);
    return it == headers.end() ? "" : it->second;
  }
  String arg(const char *) { return requestBody; }
  void sendHeader(const char *, const char *) {}
  void send(int code, const char *, const String &body) { status = code; responseBody = body; }
  void collectHeaders(const char **, size_t) {}
  void on(const char *, int, std::function<void()>) {}
  void begin() {}
  void handleClient() {}
};
