#pragma once

#define SAVIA_WIFI_SSID "REPLACE_WITH_WIFI_SSID"
#define SAVIA_WIFI_PASSWORD "REPLACE_WITH_WIFI_PASSWORD"
// Generate a random secret of at least 32 characters and keep this file private.
#define SAVIA_MCP_TOKEN "REPLACE_WITH_A_RANDOM_PRIVATE_TOKEN"

// Set to 1 only while collecting labelled training data over the serial port.
#define SAVIA_CAPTURE_DATA 0

// The existing AWS Function URL is public. Do not enable for sensitive data.
#define SAVIA_ALLOW_PUBLIC_CLOUD 0
