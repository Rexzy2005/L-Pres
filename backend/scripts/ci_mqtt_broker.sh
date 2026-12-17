#!/usr/bin/env bash
# GitHub Actions only: localhost TLS broker with disposable, CI-only identities.
set -Eeuo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${ENVIRONMENT:-}" == test ]]
work="$(mktemp -d)"
host=ilms-ci.test
printf "127.0.0.1 %s\n" "$host" | sudo tee -a /etc/hosts >/dev/null
trap 'docker logs ilms-ci-mqtt 2>/dev/null || true; docker rm -f ilms-ci-mqtt 2>/dev/null || true; rm -rf "$work"' EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$host" \
  -addext "subjectAltName=DNS:$host" -keyout "$work/server.key" -out "$work/server.crt" 2>/dev/null
uid="8d501270-410a-455f-9d10-0ca130b9d758"
prefix="ilms/v1/devices"
cat > "$work/auth" <<EOF
ci-worker:isolated-worker-fixture
ci-collar:isolated-collar-fixture
EOF
cat > "$work/acl" <<EOF
user ci-worker
topic read $prefix/+/telemetry
topic read $prefix/+/heartbeat
topic read $prefix/+/events
topic read $prefix/+/presence
topic read $prefix/+/config/ack
topic read $prefix/+/commands/ack
topic read $prefix/+/sms
topic write $prefix/+/config
topic write $prefix/+/commands
user ci-collar
topic write $prefix/$uid/telemetry
topic write $prefix/$uid/heartbeat
topic write $prefix/$uid/events
topic write $prefix/$uid/presence
topic write $prefix/$uid/config/ack
topic write $prefix/$uid/commands/ack
topic write $prefix/$uid/sms
topic read $prefix/$uid/config
topic read $prefix/$uid/commands
EOF
cat > "$work/mqtt.conf" <<'EOF'
listener 8883
allow_anonymous false
password_file /mosquitto/ilms/auth
acl_file /mosquitto/ilms/acl
cafile /mosquitto/ilms/server.crt
certfile /mosquitto/ilms/server.crt
keyfile /mosquitto/ilms/server.key
max_packet_size 16384
EOF
docker run --rm --entrypoint mosquitto_passwd -v "$work:/mosquitto/ilms" eclipse-mosquitto:2.0 -U /mosquitto/ilms/auth
chmod 755 "$work"
# This is an isolated runner; the key is ephemeral and mounted read-only to its broker.
chmod a+r "$work"/{mqtt.conf,acl,auth,server.crt,server.key}
docker run -d --name ilms-ci-mqtt -v "$work:/mosquitto/ilms:ro" \
  -p 127.0.0.1:18883:8883 eclipse-mosquitto:2.0 mosquitto -c /mosquitto/ilms/mqtt.conf >/dev/null
ready=false
for _ in {1..30}; do
  if openssl s_client -connect "$host:18883" -servername "$host" -verify_hostname "$host" \
     -verify_return_error -CAfile "$work/server.crt" </dev/null >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done
[[ "$ready" == true ]]
export ILMS_CI_MQTT=1 HARDWARE_INTEGRATION_ENABLED=true HARDWARE_TRANSPORT=mqtt MQTT_TLS_ENABLED=true \
  MQTT_HOST="$host" MQTT_PORT=18883 MQTT_USERNAME=ci-worker MQTT_PASSWORD=isolated-worker-fixture \
  MQTT_CLIENT_ID=ilms-ci-worker MQTT_TLS_CA_PATH="$work/server.crt" \
  MQTT_VERIFIED_CONTRACT_ID=ilms-v1 MQTT_CODEC_MODULE=app.ilms.hardware_protocol_v1 \
  MQTT_TELEMETRY_TOPIC="$prefix/+/telemetry" MQTT_HEARTBEAT_TOPIC="$prefix/+/heartbeat" \
  MQTT_EVENT_TOPIC="$prefix/+/events" MQTT_PRESENCE_TOPIC="$prefix/+/presence" \
  MQTT_CONFIGURATION_TOPIC="$prefix/+/config" MQTT_CONFIGURATION_ACK_TOPIC="$prefix/+/config/ack" \
  MQTT_COMMAND_TOPIC="$prefix/+/commands" MQTT_COMMAND_ACK_TOPIC="$prefix/+/commands/ack" MQTT_SMS_REPORT_TOPIC="$prefix/+/sms"
python -m pytest -q tests_ilms/test_hardware_broker_e2e.py
