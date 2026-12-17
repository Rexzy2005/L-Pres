"""Generate schema and relationship reference from the migrated CI database."""

from sqlalchemy import inspect
from sqlalchemy.engine import Connection


def _cell(value: object) -> str:
    return str(value).replace("|", "\\|").replace("\n", " ")


def _table_edge(child: str, parent: str, names: str, optional: bool, unique: bool) -> str:
    parent_cardinality = "o|" if optional else "||"
    child_cardinality = "o|" if unique else "o{"
    return f'    {parent} {parent_cardinality}--{child_cardinality} {child} : "{names}"'


def describe_schema(connection: Connection) -> str:
    inspector = inspect(connection)
    tables = list(sorted(set(inspector.get_table_names(schema="public")) - {"alembic_version"}))
    relationships = []
    body = []
    for table in tables:
        columns = inspector.get_columns(table, schema="public")
        keys = inspector.get_pk_constraint(table, schema="public")
        unique = inspector.get_unique_constraints(table, schema="public")
        foreign = inspector.get_foreign_keys(table, schema="public")
        checks = inspector.get_check_constraints(table, schema="public")
        indexes = inspector.get_indexes(table, schema="public")
        body.extend([f"## `{table}`", "", "| Column | PostgreSQL type | Null | Default |", "| --- | --- | --- | --- |"])
        for column in columns:
            ctype = str(column["type"].compile(dialect=connection.dialect))
            if getattr(column["type"], "enums", None):
                ctype += ": " + ", ".join(column["type"].enums)
            body.append(f"| `{column['name']}` | {_cell(ctype)} | {column['nullable']} | {_cell(column.get('default') or 'none')} |")
        body.extend(["", "**Primary key:** " + ", ".join(keys.get("constrained_columns") or []), ""])
        for entry in unique:
            body.append("- Unique: " + ", ".join(entry["column_names"]))
        for entry in indexes:
            body.append(f"- {'Unique index' if entry.get('unique') else 'Index'} `{entry['name']}`: " + ", ".join(column or "(expression)" for column in entry["column_names"]))
        for entry in checks:
            body.append(f"- Check `{entry['name']}`: `{entry['sqltext']}`")
        for edge in foreign:
            names = ", ".join(edge["constrained_columns"])
            parent = edge["referred_table"]
            body.append(f"- Foreign key ({names}) → `{parent}` ({', '.join(edge['referred_columns'])})")
            if table.startswith("ilms_") and (parent.startswith("ilms_") or parent == "users"):
                edge_columns = set(edge["constrained_columns"])
                optional = any(x["nullable"] and x["name"] in edge_columns for x in columns)
                per_parent = any(set(x["column_names"]) == edge_columns for x in unique) or set(keys.get("constrained_columns") or []) == edge_columns
                relationships.append(_table_edge(table, parent, names, optional, per_parent))
        body.append("")
    return "\n".join(["# PostgreSQL schema reference", "", "Generated from the migrations applied to isolated CI PostgreSQL. No record data is included.", "", "```mermaid", "erDiagram", *relationships, "```", "", *body])
