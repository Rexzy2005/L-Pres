"""PostGIS precision when installed; use the existing WGS84 fallback otherwise."""
from sqlalchemy import text
from sqlalchemy.orm import Session


def geography_distance(db: Session, lat1: float, lon1: float, lat2: float, lon2: float) -> float | None:
    schema = db.execute(text("""
        SELECT n.nspname FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
        WHERE e.extname='postgis'
    """)).scalar()
    if schema is None:
        return None
    q = db.get_bind().dialect.identifier_preparer.quote_identifier(schema)
    query = text(f"""
      SELECT {q}.ST_Distance(
          CAST({q}.ST_SetSRID({q}.ST_MakePoint(:lon1,:lat1),4326) AS {q}.geography),
          CAST({q}.ST_SetSRID({q}.ST_MakePoint(:lon2,:lat2),4326) AS {q}.geography)
      )
    """)
    return float(db.execute(query, {"lon1": lon1, "lat1": lat1, "lon2": lon2, "lat2": lat2}).scalar_one())
