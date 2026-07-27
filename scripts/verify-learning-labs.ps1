<# Validate the Prompt 3-5 deliverables without changing learning progress. #>

[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$dataDirectory = Join-Path $projectRoot 'data'
$reportPath = Join-Path $projectRoot 'reports\learning-labs-acceptance.md'
$sqliteAssembly = 'C:\Program Files\Huawei\PCManager\System.Data.SQLite.dll'
$utf8 = New-Object System.Text.UTF8Encoding($false)
$checks = @()
$manifestPath = Join-Path $dataDirectory 'data-manifest.json'
$expectedColumns = 49
try { $expectedColumns = [int]((Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json).source.columns) } catch {}

function Add-Check([string]$Name, [bool]$Passed, [string]$Detail) {
    $script:checks += [pscustomobject]@{ Name = $Name; Passed = $Passed; Detail = $Detail }
}

try {
    Add-Type -Path $sqliteAssembly
    $databasePath = Join-Path $dataDirectory 'logistics_training.sqlite'
    $connection = New-Object System.Data.SQLite.SQLiteConnection("Data Source=$databasePath;Version=3;Read Only=True;")
    $connection.Open()
    try {
        $countCommand = $connection.CreateCommand()
        $countCommand.CommandText = 'SELECT COUNT(*) FROM shipments;'
        $shipmentCount = [int]$countCommand.ExecuteScalar()
        Add-Check 'SQL COUNT acceptance' ($shipmentCount -eq 10500) "SELECT COUNT(*) returned $shipmentCount"

        $carrierCommand = $connection.CreateCommand()
        $carrierCommand.CommandText = 'SELECT Carrier, COUNT(*) AS cnt FROM shipments GROUP BY Carrier ORDER BY cnt DESC LIMIT 5;'
        $reader = $carrierCommand.ExecuteReader()
        $carriers = @()
        try { while ($reader.Read()) { $carriers += "$($reader.GetString(0)):$($reader.GetInt64(1))" } } finally { $reader.Close() }
        Add-Check 'SQL GROUP BY acceptance' ($carriers.Count -eq 5) "Top 5: $($carriers -join ', ')"
    } finally { $connection.Close() }
} catch {
    Add-Check 'SQLite query acceptance' $false $_.Exception.Message
}

try {
    $samplePath = Join-Path $dataDirectory 'mock\excel_mock_data.js'
    $sampleText = [System.IO.File]::ReadAllText($samplePath, [System.Text.Encoding]::UTF8)
    $sample = ($sampleText.Replace('window.EXCEL_MOCK_DATA=', '').TrimEnd(';') | ConvertFrom-Json)
    $first = if ($sample -is [array]) { $sample[0] } else { $sample }
    $sampleCount = if ($sample -is [array]) { $sample.Length } else { 1 }
    Add-Check 'Excel sample acceptance' (($sampleCount -eq 200) -and (@($first.PSObject.Properties).Count -eq $expectedColumns)) "Rows: $sampleCount; fields: $(@($first.PSObject.Properties).Count); expected: $expectedColumns"
} catch {
    Add-Check 'Excel sample acceptance' $false $_.Exception.Message
}

try {
    $appPath = Join-Path $projectRoot 'app.js'
    $app = [System.IO.File]::ReadAllText($appPath, [System.Text.Encoding]::UTF8)
    $requiredTokens = @('loadRealDatabase', 'runSql', 'evaluateFormula', 'COUNTIFS', 'SUMIFS', 'AVERAGEIFS', 'renderBiCharts', 'createStateStore', 'compareQueryResults', 'formulaValuesEqual', 'renderReviewBook', 'startMistakeReview', 'recordStudyActivity', 'syncBadges', 'celebrate', 'renderKnowledgeMap')
    $missing = @($requiredTokens | Where-Object { -not $app.Contains($_) })
    $implementationDetail = if ($missing.Count) { "Missing: $($missing -join ', ')" } else { 'SQL runtime, formula evaluator, BI charts and local progress are wired.' }
    Add-Check 'Learning lab implementation' ($missing.Count -eq 0) $implementationDetail
} catch {
    Add-Check 'Learning lab implementation' $false $_.Exception.Message
}

try {
    $courseDataPath = Join-Path $projectRoot 'course-data.js'
    $courseData = [System.IO.File]::ReadAllText($courseDataPath, [System.Text.Encoding]::UTF8)
    $courseCount = [regex]::Matches($courseData, "(?m)^\s+id: '[SEB]\d{2}'").Count
    $questionCount = [regex]::Matches($courseData, '(?m)^\s+(sql|formula|choice)\(').Count
    $hasThreeTracks = ([regex]::Matches($courseData, "id: 'S\d{2}'").Count -eq 10) -and ([regex]::Matches($courseData, "id: 'E\d{2}'").Count -eq 10) -and ([regex]::Matches($courseData, "id: 'B\d{2}'").Count -eq 10)
    Add-Check 'Unified 30-course model' (($courseCount -eq 30) -and ($questionCount -eq 90) -and $hasThreeTracks) "Courses: $courseCount; executable practices: $questionCount; tracks: 10/10/10"
} catch {
    Add-Check 'Unified 30-course model' $false $_.Exception.Message
}

try {
    $loopAcceptance = Join-Path $projectRoot 'tests\learning-loop-acceptance.html'
    $loopScript = Join-Path $projectRoot 'tests\learning-loop-acceptance.js'
    Add-Check 'Learning-loop browser harness' ((Test-Path -LiteralPath $loopAcceptance) -and (Test-Path -LiteralPath $loopScript)) 'Run http://localhost:4173/tests/learning-loop-acceptance.html for wrong-answer review, streaks, six badges, dynamic home/map and 375px coverage.'
} catch {
    Add-Check 'Learning-loop browser harness' $false $_.Exception.Message
}

try {
    $browserAcceptance = Join-Path $projectRoot 'tests\browser-acceptance.html'
    $browserScript = Join-Path $projectRoot 'tests\browser-acceptance.js'
    Add-Check 'Real browser acceptance harness' ((Test-Path -LiteralPath $browserAcceptance) -and (Test-Path -LiteralPath $browserScript)) 'Run http://localhost:4173/tests/browser-acceptance.html for the full S01/E01 flow.'
} catch {
    Add-Check 'Real browser acceptance harness' $false $_.Exception.Message
}


try {
    $curriculumAcceptance = Join-Path $projectRoot 'tests\curriculum-acceptance.html'
    $curriculumScript = Join-Path $projectRoot 'tests\curriculum-acceptance.js'
    Add-Check '30-course browser harness' ((Test-Path -LiteralPath $curriculumAcceptance) -and (Test-Path -LiteralPath $curriculumScript)) 'Run http://localhost:4173/tests/curriculum-acceptance.html to complete 90 practices and verify 30/30 persistence.'
} catch {
    Add-Check '30-course browser harness' $false $_.Exception.Message
}

$lines = @('# Learning labs acceptance report', '', "Generated: $([datetime]::Now.ToString('yyyy-MM-dd HH:mm:ss'))", '', '| Check | Result | Detail |', '| --- | --- | --- |')
foreach ($check in $checks) {
    $result = if ($check.Passed) { 'PASS' } else { 'FAIL' }
    $lines += "| $($check.Name) | $result | $($check.Detail -replace '\|', '\|') |"
}
[System.IO.File]::WriteAllText($reportPath, ($lines -join "`n"), $utf8)

$failed = @($checks | Where-Object { -not $_.Passed })
if ($failed.Count) { $failed | Format-Table -AutoSize; exit 1 }
$checks | Format-Table -AutoSize
Write-Output "Validation passed. Report: $reportPath"
