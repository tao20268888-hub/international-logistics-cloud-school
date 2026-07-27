"""Build traceable cloud-school data products without changing the source xlsx.

This is the portable fallback for environments where Excel COM is unavailable.
It mirrors build-training-data.ps1: full CSV, SQLite, a deterministic 200-row
Excel practice sample, DDL, manifest and data overview.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import random
import sqlite3
from datetime import date, datetime
from pathlib import Path

from openpyxl import load_workbook


DATE_COLUMNS = {
    "OrderDate", "PickupDate", "DepartureDate", "TransitHubDate",
    "ArrivalPortDate", "CustomsClearanceDate", "EstimatedDeliveryDate",
    "ActualDeliveryDate", "PODConfirmDate",
}
NUMERIC_COLUMNS = {
    "FreightCostUSD", "ChargeableWeightKG", "DelayHours", "TotalTransitHours",
    "IsHighValue", "IsOnTime", "IsDelayed", "IsOutlier_3Sigma",
    "CongestionIndex", "RouteSaturation", "FirstMileHours", "LineHaulHours",
    "CustomsHours", "LastMileHours", "DoD", "BaseFreight", "FuelSurcharge",
    "DetentionFee", "CustomsDuty", "GrossWeightKG", "WeightRatio", "IsDamaged",
    "IsLost", "IsClaim", "ClaimAmount", "IsAbnormalCost",
}


def quote_identifier(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def normalise(value, header: str):
    if value is None or value == "":
        return None
    if header in DATE_COLUMNS and isinstance(value, (datetime, date)):
        return value.strftime("%Y-%m-%d")
    if header in NUMERIC_COLUMNS:
        return float(value)
    return str(value)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def rows_to_markdown(rows) -> str:
    return "\n".join(f"| {row[0]} | {row[1]} | {row[2]}% |" for row in rows)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--project-root", type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()

    project_root = args.project_root.resolve()
    source = args.source.resolve()
    data_dir = project_root / "data"
    mock_dir = data_dir / "mock"
    reports_dir = project_root / "reports"
    data_dir.mkdir(parents=True, exist_ok=True)
    mock_dir.mkdir(parents=True, exist_ok=True)
    reports_dir.mkdir(parents=True, exist_ok=True)

    workbook = load_workbook(source, read_only=True, data_only=True)
    sheet = workbook["RawData"] if "RawData" in workbook.sheetnames else workbook.worksheets[0]
    headers = [str(cell.value).strip() if cell.value is not None else "" for cell in next(sheet.iter_rows(min_row=1, max_row=1))]
    if sheet.max_row != 10501 or len(headers) < 49:
        raise ValueError(f"Unexpected source shape: expected 10501 rows and at least 49 columns, got {sheet.max_row} rows x {len(headers)} columns.")
    if not all(headers) or len(headers) != len(set(headers)):
        raise ValueError("Source headers must be present and unique.")

    records = []
    for raw_row in sheet.iter_rows(min_row=2, values_only=True):
        records.append({header: normalise(value, header) for header, value in zip(headers, raw_row)})
    workbook.close()
    if len(records) != 10500:
        raise ValueError(f"Unexpected shipment count: expected 10500, got {len(records)}.")

    csv_path = data_dir / "shipments_10500.csv"
    with csv_path.open("w", encoding="utf-8", newline="") as target:
        writer = csv.DictWriter(target, fieldnames=headers, quoting=csv.QUOTE_ALL)
        writer.writeheader()
        writer.writerows(records)

    sample_indexes = list(range(len(records)))
    random.Random(20260714).shuffle(sample_indexes)
    sample = [records[index] for index in sorted(sample_indexes[:200])]
    (mock_dir / "excel_mock_data.js").write_text(
        "window.EXCEL_MOCK_DATA=" + json.dumps(sample, ensure_ascii=False, separators=(",", ":"), allow_nan=False) + ";",
        encoding="utf-8",
    )

    columns_sql = ",\n".join(f"  {quote_identifier(header)} {'REAL' if header in NUMERIC_COLUMNS else 'TEXT'}" for header in headers)
    shipment_ddl = f"CREATE TABLE shipments (\n{columns_sql}\n);"
    auxiliary_ddl = """CREATE TABLE carriers (
  Carrier TEXT PRIMARY KEY,
  ShipmentCount INTEGER NOT NULL,
  DelayedShipmentCount INTEGER NOT NULL,
  DamageShipmentCount INTEGER NOT NULL
);
CREATE TABLE clients (
  ClientName TEXT PRIMARY KEY,
  ShipmentCount INTEGER NOT NULL,
  TotalFreightCostUSD REAL NOT NULL,
  DelayedShipmentCount INTEGER NOT NULL
);
CREATE TABLE routes (
  Route TEXT PRIMARY KEY,
  RouteRegion TEXT,
  ShipmentCount INTEGER NOT NULL,
  DelayedShipmentCount INTEGER NOT NULL,
  AverageTransitHours REAL
);"""
    index_ddl = """CREATE INDEX idx_shipments_carrier ON shipments(Carrier);
CREATE INDEX idx_shipments_client ON shipments(ClientName);
CREATE INDEX idx_shipments_route ON shipments(Route);
CREATE INDEX idx_shipments_month ON shipments(Month);
CREATE INDEX idx_shipments_transport_mode ON shipments(TransportMode);
CREATE INDEX idx_shipments_is_delayed ON shipments(IsDelayed);"""
    schema_sql = "\n\n".join((shipment_ddl, auxiliary_ddl, index_ddl))
    (data_dir / "create_logistics_training.sql").write_text(schema_sql, encoding="utf-8")

    database_path = data_dir / "logistics_training.sqlite"
    database_path.unlink(missing_ok=True)
    connection = sqlite3.connect(database_path)
    try:
        connection.executescript(schema_sql)
        placeholders = ", ".join("?" for _ in headers)
        insert_sql = f"INSERT INTO shipments ({', '.join(quote_identifier(header) for header in headers)}) VALUES ({placeholders})"
        connection.executemany(insert_sql, [[record[header] for header in headers] for record in records])
        connection.executescript("""INSERT INTO carriers (Carrier, ShipmentCount, DelayedShipmentCount, DamageShipmentCount)
SELECT COALESCE(Carrier, ''), COUNT(*), SUM(CASE WHEN IsDelayed = 1 THEN 1 ELSE 0 END), SUM(CASE WHEN IsDamaged = 1 THEN 1 ELSE 0 END)
FROM shipments GROUP BY COALESCE(Carrier, '');
INSERT INTO clients (ClientName, ShipmentCount, TotalFreightCostUSD, DelayedShipmentCount)
SELECT COALESCE(ClientName, ''), COUNT(*), ROUND(SUM(COALESCE(FreightCostUSD, 0)), 2), SUM(CASE WHEN IsDelayed = 1 THEN 1 ELSE 0 END)
FROM shipments GROUP BY COALESCE(ClientName, '');
INSERT INTO routes (Route, RouteRegion, ShipmentCount, DelayedShipmentCount, AverageTransitHours)
SELECT COALESCE(Route, ''), MIN(RouteRegion), COUNT(*), SUM(CASE WHEN IsDelayed = 1 THEN 1 ELSE 0 END), ROUND(AVG(TotalTransitHours), 2)
FROM shipments GROUP BY COALESCE(Route, '');""")
        connection.commit()
        total = connection.execute("SELECT COUNT(*) FROM shipments").fetchone()[0]
        if total != 10500:
            raise ValueError(f"SQLite write check failed: {total} rows.")
        carrier_rows = connection.execute("SELECT Carrier, ShipmentCount, ROUND(100.0 * DelayedShipmentCount / ShipmentCount, 2) FROM carriers ORDER BY ShipmentCount DESC, Carrier LIMIT 5").fetchall()
        route_rows = connection.execute("SELECT Route, ShipmentCount, ROUND(100.0 * DelayedShipmentCount / ShipmentCount, 2) FROM routes ORDER BY ShipmentCount DESC, Route LIMIT 5").fetchall()
        mode_rows = connection.execute("SELECT TransportMode, COUNT(*), ROUND(100.0 * AVG(CASE WHEN IsDelayed = 1 THEN 1.0 ELSE 0 END), 2) FROM shipments GROUP BY TransportMode ORDER BY COUNT(*) DESC, TransportMode").fetchall()
        delay_rate = connection.execute("SELECT 100.0 * AVG(CASE WHEN IsDelayed = 1 THEN 1.0 ELSE 0 END) FROM shipments").fetchone()[0]
        damage_rate = connection.execute("SELECT 100.0 * AVG(CASE WHEN IsDamaged = 1 THEN 1.0 ELSE 0 END) FROM shipments").fetchone()[0]
    finally:
        connection.close()

    manifest = {
        "source": {"file": source.name, "sha256": sha256(source), "sheet": sheet.title, "rows": 10500, "columns": len(headers), "access": "read-only"},
        "outputs": {"csv": "data/shipments_10500.csv", "sqlite": "data/logistics_training.sqlite", "sample": "data/mock/excel_mock_data.js", "schema": "data/create_logistics_training.sql", "sampleRows": 200, "sampleSeed": 20260714},
        "generatedBy": "scripts/build-training-data.py (Excel COM fallback)",
    }
    (data_dir / "data-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    overview = f"""# Data overview

## Source and lineage

- Source: raw/{source.name} (SHA-256: {manifest['source']['sha256']})
- Read-only sheet: {sheet.title}; 10,500 records and {len(headers)} source fields.
- Derived outputs contain no generated shipment records. Date values are represented as ISO yyyy-MM-dd in CSV and SQLite.

## Dataset profile

- Delayed shipments: {delay_rate:.2f}%
- Damaged shipments: {damage_rate:.2f}%
- Supporting lookup tables: carriers, clients, routes.

### Top carriers by shipment count

| Carrier | Shipments | Delay rate |
| --- | ---: | ---: |
{rows_to_markdown(carrier_rows)}

### Top routes by shipment count

| Route | Shipments | Delay rate |
| --- | ---: | ---: |
{rows_to_markdown(route_rows)}

### Transport modes

| Mode | Shipments | Delay rate |
| --- | ---: | ---: |
{rows_to_markdown(mode_rows)}

## Files

- data/shipments_10500.csv: full source export.
- data/logistics_training.sqlite: SQLite with shipments, carriers, clients, routes and query indexes.
- data/mock/excel_mock_data.js: deterministic 200-row sample for the Excel practice lab.
- data/create_logistics_training.sql: reproducible table and index definitions.
"""
    (reports_dir / "data-overview.md").write_text(overview, encoding="utf-8")
    legacy = data_dir / "shipments_10500.js"
    legacy.unlink(missing_ok=True)
    print(f"Generated {len(records)} source-derived shipments from {source}")
    print(f"CSV: {csv_path}")
    print(f"SQLite: {database_path}")


if __name__ == "__main__":
    main()
