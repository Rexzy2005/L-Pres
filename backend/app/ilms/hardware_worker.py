"""Separate worker entry point: python -m app.ilms.hardware_worker."""
from __future__ import annotations

import logging
from collections.abc import Mapping
import signal
import sys
from threading import Event
from time import monotonic
from uuid import UUID

from .hardware_transport import (
    Frame, MqttTransport, PermanentEventError, TransportConfig, TransportConfigurationError,
    TransientTransportError, load_codec,
)

logger = logging.getLogger(__name__)
TYPES = frozenset({"telemetry","config_ack","command_ack","sms_receipt","device_status","local_boundary"})


def handle_frame(transport: MqttTransport, frame: Frame, ingest) -> None:
    try:
        normalized = transport.codec.decode(frame.topic,frame.payload)
        if (not isinstance(normalized,Mapping) or set(normalized)!={"type","device_id","credential","body"}
                or not isinstance(normalized.get("type"),str) or normalized["type"] not in TYPES
                or not isinstance(normalized.get("device_id"),str)
                or not isinstance(normalized.get("credential"),str)
                or not 1<=len(normalized["credential"])<=1024
                or not isinstance(normalized.get("body"),Mapping)):
            raise PermanentEventError("Invalid normalized hardware event")
        try:
            UUID(normalized["device_id"])
        except ValueError:
            raise PermanentEventError("Invalid normalized device identity") from None
        ingest(dict(normalized))  # returns only after the domain commit or verified idempotent replay
    except PermanentEventError:
        logger.warning("A hardware packet was permanently rejected")
    transport.acknowledge(frame)  # unexpected errors escape unacknowledged


def run(transport: MqttTransport, stop: Event, ingest, maintenance) -> None:
    try:
        transport.start()
        next_maintenance = monotonic()
        while not stop.is_set():
            frame = transport.read()
            if frame is not None and not stop.is_set():
                handle_frame(transport,frame,ingest)
            if monotonic() >= next_maintenance and not stop.is_set():
                maintenance(transport.publish if transport.ready else None)
                next_maintenance = monotonic()+3
    finally:
        transport.stop()


def main() -> int:
    logging.basicConfig(level=logging.INFO,format="%(asctime)s %(levelname)s %(name)s %(message)s")
    try:
        config = TransportConfig.from_env()
        transport = MqttTransport(config,load_codec(config))
    except TransportConfigurationError as err:
        # Configuration exceptions are sanitized by their constructors.
        logger.error("Hardware worker did not start: %s",err)
        return 78
    except Exception:
        logger.error("Hardware worker dependencies did not initialize")
        return 78

    from .hardware_runtime import ingest, maintenance
    stop = Event()
    for kind in (signal.SIGINT,signal.SIGTERM):
        signal.signal(kind,lambda *_args: stop.set())
    try:
        run(transport,stop,ingest,maintenance)
    except TransientTransportError:
        logger.error("Hardware transport requires restart; unresolved packets were not acknowledged")
        return 75
    except Exception:
        logger.error("Hardware processing failed; unresolved packets were not acknowledged")
        return 75
    return 0


if __name__ == "__main__":
    sys.exit(main())
