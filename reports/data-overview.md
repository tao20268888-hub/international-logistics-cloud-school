# Data overview

## Source and lineage

- Source: raw/国际物流全链路Excel看板_v12_all_sheets_filter.xlsx (SHA-256: 2228696119F5115F2E0F286E580396768DF4DAC646055F6D063DDAFFC4F8897C)
- Read-only sheet: RawData; 10,500 records and 49 source fields.
- Derived outputs contain no generated shipment records. Date serials are represented as ISO yyyy-MM-dd in CSV and SQLite.

## Dataset profile

- Delayed shipments: 47.38%
- Damaged shipments: 5.86%
- Supporting lookup tables: carriers, clients, routes.

### Top carriers by shipment count

| Carrier | Shipments | Delay rate |
| --- | ---: | ---: |
| FedEx | 2340 | 47.44% |
| DHL | 2150 | 47.16% |
| DSV | 1916 | 47.39% |
| Kuehne+Nagel | 1549 | 47.06% |
| DB Schenker | 1221 | 46.93% |

### Top routes by shipment count

| Route | Shipments | Delay rate |
| --- | ---: | ---: |
| Intra-Asia | 1362 | 46.7% |
| Asia-America | 1333 | 47.56% |
| Africa-Line | 1330 | 46.69% |
| Trans-pacific | 1326 | 47.74% |
| Mid-East | 1323 | 46.11% |

### Transport modes

| Mode | Shipments | Delay rate |
| --- | ---: | ---: |
| Ocean | 6201 | 46.9% |
| Air | 2959 | 47.55% |
| Truck | 1340 | 49.25% |

## Files

- data/shipments_10500.csv: full RawData export.
- data/logistics_training.sqlite: SQLite with shipments, carriers, clients, and routes, plus query indexes.
- data/mock/excel_mock_data.js: deterministic 200-row sample for the Excel practice lab.
- data/create_logistics_training.sql: reproducible table and index definitions.