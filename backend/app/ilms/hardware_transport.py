"""Bounded MQTT v5 transport. Wire contracts must come from a reviewed firmware adapter."""
from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
import importlib
import logging
from os import environ
from queue import Empty, Full, Queue
import re
import ssl
from threading import Event, Lock
from typing import Any, Protocol

logger = logging.getLogger(__name__)

MAX_PAYLOAD = 64 * 1024
MAX_QUEUE = 64
MAX_TOPIC = 512
IN_NAMES = (
    "TELEMETRY", "HEARTBEAT", "EVENT", "PRESENCE", "CONFIGURATION_ACK", "COMMAND_ACK", "SMS_REPORT",
)
OUT_NAMES = {"config": "CONFIGURATION", "command": "COMMAND"}
V1_PREFIX = "ilms/v1"
V1_CONTRACT = "ilms-v1"
V1_CODEC = "app.ilms.hardware_protocol_v1"
V1_FAMILIES = {
    "TELEMETRY":"telemetry", "HEARTBEAT":"heartbeat", "EVENT":"events", "PRESENCE":"presence",
    "CONFIGURATION":"config", "CONFIGURATION_ACK":"config/ack",
    "COMMAND":"commands", "COMMAND_ACK":"commands/ack", "SMS_REPORT":"sms",
}


def topic_settings(values: Mapping[str,str]) -> tuple[str,str,dict[str,str]]:
    contract = values.get("MQTT_VERIFIED_CONTRACT_ID",V1_CONTRACT).strip()
    module = values.get("MQTT_CODEC_MODULE",V1_CODEC).strip()
    if (contract==V1_CONTRACT)!=(module==V1_CODEC):
        raise TransportConfigurationError("Standard MQTT v1 contract and codec must be selected together")
    defaults = {}
    if contract==V1_CONTRACT:
        if values.get("MQTT_TOPIC_PREFIX",V1_PREFIX).strip()!=V1_PREFIX:
            raise TransportConfigurationError("MQTT v1 uses the fixed ilms/v1 prefix")
        defaults={name:f"{V1_PREFIX}/devices/+/{suffix}" for name,suffix in V1_FAMILIES.items()}
    topics={}
    for name in V1_FAMILIES:
        topic=values.get(f"MQTT_{name}_TOPIC",defaults.get(name,"")).strip()
        if topic and defaults and topic!=defaults[name]:
            raise TransportConfigurationError("MQTT v1 topic settings must match the reviewed canonical family")
        if topic:
            topics[name]=topic
    return contract,module,topics
NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$")
PLUGIN = re.compile(r"^app\.ilms\.hardware_protocol_[a-z0-9_]{1,50}$")


class TransportConfigurationError(ValueError):
    """The transport cannot safely start."""
class PermanentEventError(ValueError):
    """Reject one message permanently, without logging the rejection contents."""
class TransientTransportError(RuntimeError):
    """Abort/recover without acknowledging an unfinished message."""


class WireCodec(Protocol):
    contract_id: str

    def decode(self, topic: str, payload: bytes) -> Mapping[str, Any]:
        """Bind broker-authorized device identity to a normalized event; raise PermanentEventError for invalid data."""

    def encode(self, envelope: Mapping[str, Any]) -> tuple[str, bytes]:
        """Serialize a queued job using the verified device topic and payload contract."""


def _flag(values: Mapping[str, str], key: str, default: str) -> bool:
    val = values.get(key, default).strip().lower()
    if val not in {"true", "false"}:
        raise TransportConfigurationError(f"{key} must be true or false")
    return val == "true"


def _setting(values: Mapping[str, str], key: str) -> str:
    value = values.get(key, "").strip()
    if not value or len(value) > 2048 or any(ord(char)<32 for char in value):
        raise TransportConfigurationError(f"{key} is required and must be a single valid value")
    return value


def _topic_ok(topic: str, *, pattern: bool) -> bool:
    # Explicit anchored topic families only. One-level wildcard is supported;
    # shared subscriptions, system topics and broad descendant wildcards are not.
    levels = topic.split("/")
    return (0 < len(topic.encode("utf-8")) <= MAX_TOPIC and not topic.startswith("$")
            and (not pattern or "+" not in levels or len(levels) > 1 and levels[0] != "+")
            and all(level and not any(ord(char)<32 or ord(char)==127 for char in level)
                    and "#" not in level and ("+" not in level or pattern and level=="+")
                    for level in levels))


def topic_matches(pattern: str, topic: str) -> bool:
    if not _topic_ok(pattern, pattern=True) or not _topic_ok(topic, pattern=False):
        return False
    first, second = pattern.split("/"), topic.split("/")
    return len(first) == len(second) and all(a == "+" or a == b for a,b in zip(first,second,strict=True))


def _overlaps(a: str, b: str) -> bool:
    first, second = a.split("/"), b.split("/")
    return len(first) == len(second) and all(x=="+" or y=="+" or x==y for x,y in zip(first,second,strict=True))


@dataclass(frozen=True, slots=True)
class TransportConfig:
    host: str
    port: int
    username: str = field(repr=False)
    password: str = field(repr=False)
    client_id: str
    contract_id: str
    codec_module: str
    subscriptions: tuple[str, ...]
    outgoing: Mapping[str, str]
    ca_path: str | None = field(default=None, repr=False)
    client_cert_path: str | None = field(default=None, repr=False)
    client_key_path: str | None = field(default=None, repr=False)

    @classmethod
    def from_env(cls, values: Mapping[str, str] = environ) -> TransportConfig:
        if not _flag(values,"HARDWARE_INTEGRATION_ENABLED","false"):
            raise TransportConfigurationError("Hardware transport is disabled")
        if values.get("HARDWARE_TRANSPORT") != "mqtt" or not _flag(values,"MQTT_TLS_ENABLED","true"):
            raise TransportConfigurationError("Hardware transport requires verified MQTT TLS")
        host = _setting(values,"MQTT_HOST")
        if not re.fullmatch(r"(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z0-9-]{1,63}", host):
            raise TransportConfigurationError("MQTT_HOST must be the authorized broker TLS hostname")
        port_text = values.get("MQTT_PORT","8883")
        if not port_text.isascii() or not port_text.isdecimal() or not 1<=int(port_text)<=65535:
            raise TransportConfigurationError("MQTT_PORT is not a valid port")
        client_id = values.get("MQTT_CLIENT_ID","ilms-backend").strip()
        contract_id,module,topics=topic_settings(values)
        if not NAME.fullmatch(client_id) or not NAME.fullmatch(contract_id) or not PLUGIN.fullmatch(module):
            raise TransportConfigurationError("MQTT requires a stable client ID and a reviewed in-repository firmware codec")
        inbound = tuple(topics[kind] for kind in IN_NAMES if kind in topics)
        outgoing = {kind: topics[label] for kind,label in OUT_NAMES.items() if label in topics}
        declared = inbound + tuple(outgoing.values())
        if not inbound or any(not _topic_ok(topic,pattern=True) for topic in declared):
            raise TransportConfigurationError("Specify valid anchored topic families from the verified firmware contract")
        if any(_overlaps(topic, other) for i,topic in enumerate(declared) for other in declared[i+1:]):
            raise TransportConfigurationError("Topic families overlap; use disjoint topic authorization")
        cert, key = (values.get(name) or None for name in ("MQTT_TLS_CLIENT_CERT_PATH","MQTT_TLS_CLIENT_KEY_PATH"))
        if bool(cert) != bool(key):
            raise TransportConfigurationError("Both MQTT client certificate and key paths are required for mTLS")
        return cls(host,int(port_text),_setting(values,"MQTT_USERNAME"),_setting(values,"MQTT_PASSWORD"),
                   client_id,contract_id,module,inbound,outgoing,values.get("MQTT_TLS_CA_PATH") or None,cert,key)

    def tls_context(self) -> ssl.SSLContext:
        try:
            context = ssl.create_default_context(cafile=self.ca_path)
            context.minimum_version = ssl.TLSVersion.TLSv1_2
            if self.client_cert_path:
                context.load_cert_chain(self.client_cert_path,self.client_key_path)
            return context
        except (OSError, ssl.SSLError):
            raise TransportConfigurationError("MQTT TLS certificate configuration could not be loaded") from None


def load_codec(config: TransportConfig) -> WireCodec:
    try:
        codec = importlib.import_module(config.codec_module).CODEC
        if (codec.contract_id != config.contract_id or not callable(codec.decode)
            or not callable(codec.encode)):
            raise ValueError
        return codec
    except Exception:
        raise TransportConfigurationError("The configured, verified firmware codec is unavailable or does not match") from None


@dataclass(frozen=True, slots=True)
class Frame:
    epoch: int
    packet_id: int
    qos: int
    topic: str = field(repr=False)
    payload: bytes = field(repr=False)


class MqttTransport:
    def __init__(self, config: TransportConfig, codec: WireCodec, *, client=None):
        # No real connection on import, web startup or construction.
        import paho.mqtt.client as mqtt
        from paho.mqtt.packettypes import PacketTypes
        from paho.mqtt.properties import Properties

        self.config, self.codec = config, codec
        self.client = client if client is not None else mqtt.Client(mqtt.CallbackAPIVersion.VERSION2,
            client_id=config.client_id, protocol=mqtt.MQTTv5, manual_ack=True)
        self.client.username_pw_set(config.username,config.password)
        self.client.tls_set_context(config.tls_context())
        self.client.reconnect_delay_set(min_delay=1,max_delay=60)
        self.client.max_inflight_messages_set(4)
        self.client.max_queued_messages_set(8)
        self.client.on_connect = self._on_connect
        self.client.on_connect_fail = self._on_connect_fail
        self.client.on_disconnect = self._on_disconnect
        self.client.on_subscribe = self._on_subscribe
        self.client.on_message = self._on_message
        self.client.on_publish = self._on_publish
        self._connect_properties = Properties(PacketTypes.CONNECT)
        self._connect_properties.SessionExpiryInterval = 24*60*60
        self._connect_properties.ReceiveMaximum = MAX_QUEUE
        self._connect_properties.MaximumPacketSize = MAX_PAYLOAD + MAX_TOPIC + 512
        self._epoch = 0
        self._subscription_id: int | None = None
        self._connected = Event()
        self._ready = Event()
        self._overflow = Event()
        self._closing = Event()
        self._pending: Queue[Frame] = Queue(maxsize=MAX_QUEUE)
        self._state_lock = Lock()
        # Only one application publication is permitted at a time. The callback
        # supplies the MQTT v5 reason; PUBACK alone isn't device application.
        self._publish_lock = Lock()
        self._publish_outcomes: dict[int,bool] = {}
        self._ambiguous_publish = Event()

    @property
    def ready(self) -> bool:
        return self._ready.is_set() and not self._closing.is_set() and self.client.is_connected()

    def start(self) -> None:
        if self._closing.is_set():
            raise TransientTransportError("A closed hardware worker cannot reconnect in place")
        self.client.connect_async(self.config.host,self.config.port,keepalive=30,
                                  clean_start=False,properties=self._connect_properties)
        if self.client.loop_start() not in (None,0):
            raise TransientTransportError("MQTT network loop did not start")

    def stop(self) -> None:
        self._closing.set();self._ready.clear();self._connected.clear()
        self.client.disconnect()
        self.client.loop_stop()

    def _on_connect(self, client, _userdata, _flags, reason_code, _properties) -> None:
        with self._state_lock:
            self._epoch += 1
            self._ready.clear()
            self._connected.clear()
            self._subscription_id = None
        if reason_code.is_failure or self._closing.is_set():
            logger.warning("MQTT connection was not accepted")
            return
        self._connected.set()
        from paho.mqtt.subscribeoptions import SubscribeOptions
        accepted, mid = client.subscribe([(topic,SubscribeOptions(qos=1,retainAsPublished=True,retainHandling=2))
                                          for topic in self.config.subscriptions])
        if accepted != 0:
            logger.warning("MQTT subscription request failed")
            return
        self._subscription_id = mid

    def _on_connect_fail(self, *_args) -> None:
        self._ready.clear()
        logger.warning("MQTT connection attempt failed; backoff is active")

    def _on_disconnect(self, _client, _userdata, _flags, _reason_code, _properties) -> None:
        with self._state_lock:
            self._epoch += 1
            self._connected.clear();self._ready.clear()
        if not self._closing.is_set():
            logger.warning("MQTT disconnected; broker session recovery is pending")

    def _on_subscribe(self, _client, _userdata, mid, reason_codes, _properties) -> None:
        if mid != self._subscription_id:
            return
        if (not self._closing.is_set() and self._connected.is_set()
                and len(reason_codes)==len(self.config.subscriptions)
                and all(not code.is_failure and code.value==1 for code in reason_codes)):
            self._ready.set()
            logger.info("MQTT broker accepted scoped subscriptions")
        else:
            self._ready.clear()
            logger.warning("MQTT scoped subscriptions were not granted at QoS 1")

    def _on_message(self, client, _userdata, message) -> None:
        if self._closing.is_set():
            return
        if (message.qos!=1 or message.retain or len(message.payload)>MAX_PAYLOAD or
                not any(topic_matches(pattern,message.topic) for pattern in self.config.subscriptions)):
            if message.qos==1:
                client.ack(message.mid,message.qos)
            logger.warning("Dropped a packet outside the accepted MQTT input policy")
            return
        try:
            with self._state_lock:
                self._pending.put_nowait(Frame(self._epoch,message.mid,message.qos,message.topic,bytes(message.payload)))
        except Full:
            self._overflow.set()  # leave unacknowledged; restart recovers broker session

    def _on_publish(self, _client, _userdata, mid, reason_code, _properties) -> None:
        with self._state_lock:
            if len(self._publish_outcomes)>=16:
                self._publish_outcomes.clear()
            self._publish_outcomes[mid] = not reason_code.is_failure and reason_code.value==0

    def read(self, timeout: float = 0.5) -> Frame | None:
        if self._overflow.is_set() or self._ambiguous_publish.is_set():
            raise TransientTransportError("MQTT worker must recycle its persistent session")
        if not self.ready:
            self._closing.wait(timeout)
            return None
        try:
            return self._pending.get(timeout=timeout)
        except Empty:
            return None

    def acknowledge(self, packet: Frame) -> None:
        with self._state_lock:
            if packet.epoch != self._epoch or not self.ready:
                return  # never ack a reused MQTT packet ID across broker connections
            if self.client.ack(packet.packet_id,packet.qos)!=0:
                raise TransientTransportError("MQTT acknowledgement was not accepted")

    def publish(self, envelope: Mapping[str, Any]) -> bool:
        if not self.ready or self._ambiguous_publish.is_set() or self._overflow.is_set():
            return False
        try:
            pattern = self.config.outgoing.get(envelope["type"])
            if not pattern:
                return False
            topic,payload = self.codec.encode(envelope)
            if not isinstance(payload,bytes) or not 1<=len(payload)<=MAX_PAYLOAD or not topic_matches(pattern,topic):
                return False
            with self._publish_lock:
                if not self.ready:
                    return False
                with self._state_lock:
                    epoch = self._epoch
                    self._publish_outcomes.clear()
                info = self.client.publish(topic,payload,qos=1,retain=False)
                if info.rc != 0:
                    self._ambiguous_publish.set()
                    return False
                try:
                    info.wait_for_publish(timeout=3)
                    published = info.is_published()
                except (RuntimeError,ValueError):
                    published = False
                if not published:
                    self._ambiguous_publish.set()  # Paho may still publish a queued packet later
                    return False
                with self._state_lock:
                    return epoch==self._epoch and self._publish_outcomes.pop(info.mid,False)
        except Exception:
            logger.warning("MQTT publication was not confirmed")
            return False
