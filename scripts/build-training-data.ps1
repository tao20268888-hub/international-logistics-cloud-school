<#
Build reproducible learning datasets from raw\*.xlsx. The raw workbook is opened
read-only; no synthetic rows or source changes are made by this script.
#>

[CmdletBinding()]
param(
    [string]$SourceWorkbook,
    [string]$PythonPath
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$rawDirectory = Join-Path $projectRoot 'raw'
$dataDirectory = Join-Path $projectRoot 'data'
$mockDirectory = Join-Path $dataDirectory 'mock'
$reportsDirectory = Join-Path $projectRoot 'reports'
$sqliteAssembly = 'C:\Program Files\Huawei\PCManager\System.Data.SQLite.dll'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$invariant = [System.Globalization.CultureInfo]::InvariantCulture

function Quote-Identifier([string]$Name) {
    return '[' + $Name.Replace(']', ']]') + ']'
}

function Convert-CellValue($Value, [string]$Header, $DateColumns, $NumericColumns) {
    if ($null -eq $Value -or $Value -eq '') { return $null }
    if ($DateColumns.Contains($Header)) {
        if ($Value -is [double] -or $Value -is [int] -or $Value -is [decimal]) {
            return [datetime]::FromOADate([double]$Value).ToString('yyyy-MM-dd', $invariant)
        }
        return [string]$Value
    }
    if ($NumericColumns.Contains($Header)) {
        return [Convert]::ToDouble($Value, $invariant)
    }
    return [string]$Value
}

function Convert-CsvField($Value) {
    if ($null -eq $Value) { return '' }
    if ($Value -is [System.IFormattable]) {
        $text = $Value.ToString($null, $invariant)
    } else {
        $text = [string]$Value
    }
    return '"' + $text.Replace('"', '""') + '"'
}

function Invoke-Scalar($Connection, [string]$Sql) {
    $command = $Connection.CreateCommand()
    $command.CommandText = $Sql
    return $command.ExecuteScalar()
}

function Get-QueryRows($Connection, [string]$Sql) {
    $command = $Connection.CreateCommand()
    $command.CommandText = $Sql
    $reader = $command.ExecuteReader()
    $rows = @()
    try {
        while ($reader.Read()) {
            $row = [ordered]@{}
            for ($i = 0; $i -lt $reader.FieldCount; $i++) {
                $value = $reader.GetValue($i)
                $row[$reader.GetName($i)] = if ($value -is [DBNull]) { $null } else { $value }
            }
            $rows += [pscustomobject]$row
        }
    } finally {
        $reader.Close()
    }
    return $rows
}

if (-not (Test-Path -LiteralPath $rawDirectory)) {
    throw "Raw directory not found: $rawDirectory"
}
if ([string]::IsNullOrWhiteSpace($SourceWorkbook)) {
    $sourceCandidates = @(Get-ChildItem -LiteralPath $rawDirectory -Filter '*.xlsx' -File)
    if ($sourceCandidates.Count -ne 1) {
        throw "Expected exactly one xlsx source in $rawDirectory, or pass -SourceWorkbook explicitly; found $($sourceCandidates.Count)."
    }
    $sourceWorkbook = $sourceCandidates[0].FullName
} else {
    $sourceWorkbook = (Resolve-Path -LiteralPath $SourceWorkbook).Path
}
if (-not (Test-Path -LiteralPath $sqliteAssembly)) {
    throw "SQLite build component not found: $sqliteAssembly"
}

New-Item -ItemType Directory -Force -Path $dataDirectory, $mockDirectory, $reportsDirectory | Out-Null
Add-Type -Path $sqliteAssembly

$dateColumns = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
@('OrderDate','PickupDate','DepartureDate','TransitHubDate','ArrivalPortDate','CustomsClearanceDate','EstimatedDeliveryDate','ActualDeliveryDate','PODConfirmDate') | ForEach-Object { [void]$dateColumns.Add($_) }
$numericColumns = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)
@('FreightCostUSD','ChargeableWeightKG','DelayHours','TotalTransitHours','IsHighValue','IsOnTime','IsDelayed','IsOutlier_3Sigma','CongestionIndex','RouteSaturation','FirstMileHours','LineHaulHours','CustomsHours','LastMileHours','DoD','BaseFreight','FuelSurcharge','DetentionFee','CustomsDuty','GrossWeightKG','WeightRatio','IsDamaged','IsLost','IsClaim','ClaimAmount','IsAbnormalCost') | ForEach-Object { [void]$numericColumns.Add($_) }

# Excel is used only as a read-only adapter to the supplied source workbook.
try {
    $excel = New-Object -ComObject Excel.Application
} catch {
    $python = $PythonPath
    if ([string]::IsNullOrWhiteSpace($python)) {
        $pythonCandidate = Get-Command python -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
        if ($pythonCandidate -and $pythonCandidate -notlike '*\WindowsApps\*') { $python = $pythonCandidate }
    }
    if (-not $python) {
        throw "Excel COM is unavailable and Python with openpyxl was not found. Install either Excel desktop or Python/openpyxl, then pass -PythonPath <python.exe>."
    }
    Write-Warning 'Excel COM is unavailable; using the portable openpyxl fallback.'
    & $python (Join-Path $PSScriptRoot 'build-training-data.py') --source $sourceWorkbook --project-root $projectRoot
    exit $LASTEXITCODE
}
$excel.Visible = $false
$excel.DisplayAlerts = $false
$workbook = $null
try {
    $workbook = $excel.Workbooks.Open($sourceWorkbook, 0, $true)
    # v12 uses Sheet1 and adds DeliveryTerm. Prefer RawData when it exists,
    # otherwise use the first supplied data sheet without changing the source.
    try { $sheet = $workbook.Worksheets.Item('RawData') } catch { $sheet = $workbook.Worksheets.Item(1) }
    $sourceSheetName = $sheet.Name
    $usedRange = $sheet.UsedRange
    $values = $usedRange.Value2
    $rowCount = [int]$usedRange.Rows.Count
    $columnCount = [int]$usedRange.Columns.Count

    if ($rowCount -ne 10501 -or $columnCount -lt 49) {
        throw "Unexpected source shape: expected 10501 rows and at least 49 columns, got $rowCount rows x $columnCount columns."
    }

    $headers = New-Object 'System.Collections.Generic.List[string]'
    for ($column = 1; $column -le $columnCount; $column++) {
        $header = [string]$values[1, $column]
        if ([string]::IsNullOrWhiteSpace($header)) { throw "Blank header at column $column." }
        if ($headers.Contains($header)) { throw "Duplicate header: $header" }
        [void]$headers.Add($header)
    }

    $records = New-Object 'System.Collections.Generic.List[object]'
    for ($row = 2; $row -le $rowCount; $row++) {
        $record = [ordered]@{}
        for ($column = 1; $column -le $columnCount; $column++) {
            $header = $headers[$column - 1]
            $record[$header] = Convert-CellValue $values[$row, $column] $header $dateColumns $numericColumns
        }
        [void]$records.Add($record)
    }
} finally {
    if ($null -ne $workbook) { $workbook.Close($false) }
    $excel.Quit()
}

if ($records.Count -ne 10500) {
    throw "Unexpected shipment count: expected 10500, got $($records.Count)."
}

# Full CSV: every RawData column and every source row, UTF-8 without BOM.
$csvPath = Join-Path $dataDirectory 'shipments_10500.csv'
$writer = New-Object System.IO.StreamWriter($csvPath, $false, $utf8)
try {
    $writer.WriteLine((@($headers | ForEach-Object { Convert-CsvField $_ }) -join ','))
    foreach ($record in $records) {
        $writer.WriteLine((@($headers | ForEach-Object { Convert-CsvField $record[$_] }) -join ','))
    }
} finally {
    $writer.Dispose()
}

# Deterministic random sample. The seed makes the 200-row Excel lab repeatable.
$indexes = [int[]](0..($records.Count - 1))
$random = New-Object System.Random(20260714)
for ($i = $indexes.Length - 1; $i -gt 0; $i--) {
    $j = $random.Next($i + 1)
    $swap = $indexes[$i]
    $indexes[$i] = $indexes[$j]
    $indexes[$j] = $swap
}
$sampleIndexes = @($indexes | Select-Object -First 200 | Sort-Object)
$sample = @($sampleIndexes | ForEach-Object { $records[$_] })
$sampleJson = $sample | ConvertTo-Json -Depth 5 -Compress
[System.IO.File]::WriteAllText((Join-Path $mockDirectory 'excel_mock_data.js'), "window.EXCEL_MOCK_DATA=$sampleJson;", $utf8)

# The SQLite file mirrors all 49 RawData fields. No operational columns are inferred.
$columnDefinitions = @()
foreach ($header in $headers) {
    $type = if ($numericColumns.Contains($header)) { 'REAL' } else { 'TEXT' }
    $columnDefinitions += ('  ' + (Quote-Identifier $header) + ' ' + $type)
}
$shipmentDdl = "CREATE TABLE shipments (`n" + ($columnDefinitions -join ",`n") + "`n);"
$auxiliaryDdl = @'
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
'@
$indexDdl = @'
CREATE INDEX idx_shipments_carrier ON shipments(Carrier);
CREATE INDEX idx_shipments_client ON shipments(ClientName);
CREATE INDEX idx_shipments_route ON shipments(Route);
CREATE INDEX idx_shipments_month ON shipments(Month);
CREATE INDEX idx_shipments_transport_mode ON shipments(TransportMode);
CREATE INDEX idx_shipments_is_delayed ON shipments(IsDelayed);
'@
$schemaSql = @($shipmentDdl, $auxiliaryDdl, $indexDdl) -join "`r`n`r`n"
[System.IO.File]::WriteAllText((Join-Path $dataDirectory 'create_logistics_training.sql'), $schemaSql, $utf8)

$databasePath = Join-Path $dataDirectory 'logistics_training.sqlite'
if (Test-Path -LiteralPath $databasePath) { Remove-Item -LiteralPath $databasePath -Force }
[System.Data.SQLite.SQLiteConnection]::CreateFile($databasePath)
$connection = New-Object System.Data.SQLite.SQLiteConnection("Data Source=$databasePath;Version=3;")
$connection.Open()
try {
    $schemaCommand = $connection.CreateCommand()
    $schemaCommand.CommandText = $schemaSql
    [void]$schemaCommand.ExecuteNonQuery()

    $quotedColumns = @($headers | ForEach-Object { Quote-Identifier $_ }) -join ', '
    $parameterNames = @((0..($headers.Count - 1)) | ForEach-Object { '@p' + $_ }) -join ', '
    $insert = $connection.CreateCommand()
    $insert.CommandText = "INSERT INTO shipments ($quotedColumns) VALUES ($parameterNames);"
    foreach ($index in 0..($headers.Count - 1)) {
        $parameter = $insert.CreateParameter()
        $parameter.ParameterName = '@p' + $index
        [void]$insert.Parameters.Add($parameter)
    }
    $transaction = $connection.BeginTransaction()
    $insert.Transaction = $transaction
    try {
        foreach ($record in $records) {
            for ($index = 0; $index -lt $headers.Count; $index++) {
                $value = $record[$headers[$index]]
                $insert.Parameters[$index].Value = if ($null -eq $value) { [DBNull]::Value } else { $value }
            }
            [void]$insert.ExecuteNonQuery()
        }
        $transaction.Commit()
    } catch {
        $transaction.Rollback()
        throw
    }

    $populateAuxiliary = @'
INSERT INTO carriers (Carrier, ShipmentCount, DelayedShipmentCount, DamageShipmentCount)
SELECT COALESCE(Carrier, ''), COUNT(*), SUM(CASE WHEN IsDelayed = 1 THEN 1 ELSE 0 END), SUM(CASE WHEN IsDamaged = 1 THEN 1 ELSE 0 END)
FROM shipments GROUP BY COALESCE(Carrier, '');
INSERT INTO clients (ClientName, ShipmentCount, TotalFreightCostUSD, DelayedShipmentCount)
SELECT COALESCE(ClientName, ''), COUNT(*), ROUND(SUM(COALESCE(FreightCostUSD, 0)), 2), SUM(CASE WHEN IsDelayed = 1 THEN 1 ELSE 0 END)
FROM shipments GROUP BY COALESCE(ClientName, '');
INSERT INTO routes (Route, RouteRegion, ShipmentCount, DelayedShipmentCount, AverageTransitHours)
SELECT COALESCE(Route, ''), MIN(RouteRegion), COUNT(*), SUM(CASE WHEN IsDelayed = 1 THEN 1 ELSE 0 END), ROUND(AVG(TotalTransitHours), 2)
FROM shipments GROUP BY COALESCE(Route, '');
'@
    $auxCommand = $connection.CreateCommand()
    $auxCommand.CommandText = $populateAuxiliary
    [void]$auxCommand.ExecuteNonQuery()

    $pragmaCommand = $connection.CreateCommand()
    $pragmaCommand.CommandText = 'PRAGMA journal_mode=DELETE; VACUUM;'
    [void]$pragmaCommand.ExecuteNonQuery()

    $total = [int](Invoke-Scalar $connection 'SELECT COUNT(*) FROM shipments;')
    if ($total -ne 10500) { throw "SQLite write check failed: $total rows." }

    $carrierRows = Get-QueryRows $connection 'SELECT Carrier AS Name, ShipmentCount, ROUND(100.0 * DelayedShipmentCount / ShipmentCount, 2) AS DelayRatePct FROM carriers ORDER BY ShipmentCount DESC, Name LIMIT 5;'
    $routeRows = Get-QueryRows $connection 'SELECT Route AS Name, ShipmentCount, ROUND(100.0 * DelayedShipmentCount / ShipmentCount, 2) AS DelayRatePct FROM routes ORDER BY ShipmentCount DESC, Name LIMIT 5;'
    $modeRows = Get-QueryRows $connection 'SELECT TransportMode AS Name, COUNT(*) AS ShipmentCount, ROUND(100.0 * AVG(CASE WHEN IsDelayed = 1 THEN 1.0 ELSE 0 END), 2) AS DelayRatePct FROM shipments GROUP BY TransportMode ORDER BY ShipmentCount DESC, Name;'
    $delayRate = [double](Invoke-Scalar $connection 'SELECT 100.0 * AVG(CASE WHEN IsDelayed = 1 THEN 1.0 ELSE 0 END) FROM shipments;')
    $damageRate = [double](Invoke-Scalar $connection 'SELECT 100.0 * AVG(CASE WHEN IsDamaged = 1 THEN 1.0 ELSE 0 END) FROM shipments;')
} finally {
    $connection.Close()
}

function Format-MarkdownRows($Rows) {
    $lines = @()
    foreach ($item in $Rows) {
        $lines += ('| ' + $item.Name + ' | ' + $item.ShipmentCount + ' | ' + $item.DelayRatePct + '% |')
    }
    return ($lines -join "`n")
}

$sourceHash = (Get-FileHash -LiteralPath $sourceWorkbook -Algorithm SHA256).Hash
$manifest = [ordered]@{
    source = [ordered]@{ file = (Split-Path -Leaf $sourceWorkbook); sha256 = $sourceHash; sheet = $sourceSheetName; rows = 10500; columns = $headers.Count; access = 'read-only' }
    outputs = [ordered]@{ csv = 'data/shipments_10500.csv'; sqlite = 'data/logistics_training.sqlite'; sample = 'data/mock/excel_mock_data.js'; schema = 'data/create_logistics_training.sql'; sampleRows = 200; sampleSeed = 20260714 }
    generatedAtUtc = [datetime]::UtcNow.ToString('o')
}
[System.IO.File]::WriteAllText((Join-Path $dataDirectory 'data-manifest.json'), ($manifest | ConvertTo-Json -Depth 5), $utf8)

$overview = @"
# Data overview

## Source and lineage

- Source: raw/$($manifest.source.file) (SHA-256: $sourceHash)
- Read-only sheet: $sourceSheetName; 10,500 records and $($headers.Count) source fields.
- Derived outputs contain no generated shipment records. Date serials are represented as ISO yyyy-MM-dd in CSV and SQLite.

## Dataset profile

- Delayed shipments: $([math]::Round($delayRate, 2))%
- Damaged shipments: $([math]::Round($damageRate, 2))%
- Supporting lookup tables: carriers, clients, routes.

### Top carriers by shipment count

| Carrier | Shipments | Delay rate |
| --- | ---: | ---: |
$(Format-MarkdownRows $carrierRows)

### Top routes by shipment count

| Route | Shipments | Delay rate |
| --- | ---: | ---: |
$(Format-MarkdownRows $routeRows)

### Transport modes

| Mode | Shipments | Delay rate |
| --- | ---: | ---: |
$(Format-MarkdownRows $modeRows)

## Files

- data/shipments_10500.csv: full RawData export.
- data/logistics_training.sqlite: SQLite with shipments, carriers, clients, and routes, plus query indexes.
- data/mock/excel_mock_data.js: deterministic 200-row sample for the Excel practice lab.
- data/create_logistics_training.sql: reproducible table and index definitions.
"@
[System.IO.File]::WriteAllText((Join-Path $reportsDirectory 'data-overview.md'), $overview, $utf8)

# Remove the former fabricated browser dataset so only source-derived artifacts remain.
$legacyBrowserDataset = Join-Path $dataDirectory 'shipments_10500.js'
if (Test-Path -LiteralPath $legacyBrowserDataset) { Remove-Item -LiteralPath $legacyBrowserDataset -Force }

Write-Output "Generated $($records.Count) source-derived shipments from $sourceWorkbook"
Write-Output "CSV: $csvPath"
Write-Output "SQLite: $databasePath"
