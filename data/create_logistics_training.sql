CREATE TABLE shipments (
  "ShipmentID" TEXT,
  "ClientName" TEXT,
  "Route" TEXT,
  "RouteRegion" TEXT,
  "TransportMode" TEXT,
  "TransportModeZH" TEXT,
  "DeliveryTerm" TEXT,
  "Status" TEXT,
  "Carrier" TEXT,
  "StatusZH" TEXT,
  "OrderDate" TEXT,
  "PickupDate" TEXT,
  "DepartureDate" TEXT,
  "TransitHubDate" TEXT,
  "ArrivalPortDate" TEXT,
  "CustomsClearanceDate" TEXT,
  "EstimatedDeliveryDate" TEXT,
  "ActualDeliveryDate" TEXT,
  "PODConfirmDate" TEXT,
  "FreightCostUSD" REAL,
  "ChargeableWeightKG" REAL,
  "DelayHours" REAL,
  "TotalTransitHours" REAL,
  "DelayCategory" TEXT,
  "Month" TEXT,
  "Quarter" TEXT,
  "IsHighValue" REAL,
  "IsOnTime" REAL,
  "IsDelayed" REAL,
  "IsOutlier_3Sigma" REAL,
  "CongestionIndex" REAL,
  "RouteSaturation" REAL,
  "FirstMileHours" REAL,
  "LineHaulHours" REAL,
  "CustomsHours" REAL,
  "LastMileHours" REAL,
  "DoD" REAL,
  "BaseFreight" REAL,
  "FuelSurcharge" REAL,
  "DetentionFee" REAL,
  "CustomsDuty" REAL,
  "GrossWeightKG" REAL,
  "WeightRatio" REAL,
  "DamageLevel" TEXT,
  "IsDamaged" REAL,
  "IsLost" REAL,
  "ClaimStatus" TEXT,
  "IsClaim" REAL,
  "ClaimAmount" REAL,
  "IsAbnormalCost" REAL
);

CREATE TABLE carriers (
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
);

CREATE INDEX idx_shipments_carrier ON shipments(Carrier);
CREATE INDEX idx_shipments_client ON shipments(ClientName);
CREATE INDEX idx_shipments_route ON shipments(Route);
CREATE INDEX idx_shipments_month ON shipments(Month);
CREATE INDEX idx_shipments_transport_mode ON shipments(TransportMode);
CREATE INDEX idx_shipments_is_delayed ON shipments(IsDelayed);