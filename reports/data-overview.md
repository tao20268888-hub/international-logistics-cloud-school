# Data overview

## Source and lineage

- Source: raw/10500数据源_含物流服务商_v12_交付条款版.xlsx (SHA-256: 7043998e065478154b3a14934872e79cc87da6874f39be4741d55deb88b018d6)
- Read-only sheet: Sheet1; 10,500 records and 50 source fields.
- Derived outputs contain no generated shipment records. Date values are represented as ISO yyyy-MM-dd in CSV and SQLite.

## Dataset profile

- Delayed shipments: 16.89%
- Damaged shipments: 2.62%
- Supporting lookup tables: carriers, clients, routes.

### Top carriers by shipment count

| Carrier | Shipments | Delay rate |
| --- | ---: | ---: |
| FedEx | 2340 | 11.07% |
| DHL | 2150 | 9.35% |
| DSV | 1916 | 20.93% |
| Kuehne+Nagel | 1549 | 20.08% |
| DB Schenker | 1221 | 23.01% |

### Top routes by shipment count

| Route | Shipments | Delay rate |
| --- | ---: | ---: |
| Trans-pacific | 1900 | 22.53% |
| Asia-Europe | 1750 | 19.71% |
| Asia-America | 1500 | 15.8% |
| EU-NA | 1300 | 14.69% |
| Intra-Asia | 1250 | 13.44% |

### Transport modes

| Mode | Shipments | Delay rate |
| --- | ---: | ---: |
| Air | 2799 | 10.36% |
| Express | 2582 | 8.52% |
| FCL | 2506 | 23.5% |
| LCL | 1407 | 32.55% |
| Truck | 1206 | 17.91% |

## Files

- data/shipments_10500.csv: full source export.
- data/logistics_training.sqlite: SQLite with shipments, carriers, clients, routes and query indexes.
- data/mock/excel_mock_data.js: deterministic 200-row sample for the Excel practice lab.
- data/create_logistics_training.sql: reproducible table and index definitions.
