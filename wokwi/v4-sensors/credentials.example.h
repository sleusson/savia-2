#pragma once

#define AWS_IOT_ENDPOINT "YOUR_ENDPOINT-ats.iot.us-east-1.amazonaws.com"
#define AWS_DEVICE_ID "savia-v4-sensors"

static const char AWS_ROOT_CA[] = R"PEM(
-----BEGIN CERTIFICATE-----
REPLACE_WITH_AMAZON_ROOT_CA_1
-----END CERTIFICATE-----
)PEM";

static const char AWS_DEVICE_CERT[] = R"PEM(
-----BEGIN CERTIFICATE-----
REPLACE_WITH_DEVICE_CERTIFICATE
-----END CERTIFICATE-----
)PEM";

static const char AWS_PRIVATE_KEY[] = R"PEM(
-----BEGIN PRIVATE KEY-----
REPLACE_WITH_DEVICE_PRIVATE_KEY
-----END PRIVATE KEY-----
)PEM";
