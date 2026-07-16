param([int]$Port = 4173)

# 零依赖静态服务器：用于通过 HTTP 加载 SQLite、WASM 和浏览器验收页。
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$rootPrefix = $root.TrimEnd('\') + '\'
$mime = @{
    '.html' = 'text/html; charset=utf-8'
    '.css' = 'text/css; charset=utf-8'
    '.js' = 'application/javascript; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.sqlite' = 'application/octet-stream'
    '.wasm' = 'application/wasm'
    '.png' = 'image/png'
    '.svg' = 'image/svg+xml'
}

function Write-Response {
    param(
        [System.Net.Sockets.NetworkStream]$Stream,
        [int]$StatusCode,
        [string]$StatusText,
        [string]$ContentType,
        [byte[]]$Body,
        [bool]$HeadOnly = $false
    )
    $header = "HTTP/1.1 $StatusCode $StatusText`r`nContent-Type: $ContentType`r`nContent-Length: $($Body.Length)`r`nCache-Control: no-store`r`nConnection: close`r`n`r`n"
    $headerBytes = [Text.Encoding]::ASCII.GetBytes($header)
    $Stream.Write($headerBytes, 0, $headerBytes.Length)
    if (-not $HeadOnly -and $Body.Length) { $Stream.Write($Body, 0, $Body.Length) }
    $Stream.Flush()
}

$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $Port)
$listener.Start()
Write-Host "Cloud school is running at http://localhost:$Port/. Press Ctrl+C to stop."

try {
    while ($true) {
        $client = $listener.AcceptTcpClient()
        try {
            $client.NoDelay = $true
            $stream = $client.GetStream()
            $reader = New-Object IO.StreamReader($stream, [Text.Encoding]::ASCII, $false, 1024, $true)
            $requestLine = $reader.ReadLine()
            if ([string]::IsNullOrWhiteSpace($requestLine)) { continue }
            do { $line = $reader.ReadLine() } while ($null -ne $line -and $line -ne '')

            $parts = $requestLine.Split(' ')
            $method = if ($parts.Length -gt 0) { $parts[0].ToUpperInvariant() } else { '' }
            $requestTarget = if ($parts.Length -gt 1) { $parts[1] } else { '/' }
            if ($method -notin @('GET', 'HEAD')) {
                Write-Response $stream 405 'Method Not Allowed' 'text/plain; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes('Method not allowed'))
                continue
            }

            $absolutePath = ([Uri]("http://localhost$requestTarget")).AbsolutePath
            $relative = [Uri]::UnescapeDataString($absolutePath).TrimStart('/').Replace('/', '\')
            if ([string]::IsNullOrWhiteSpace($relative)) { $relative = 'index.html' }
            $target = [IO.Path]::GetFullPath((Join-Path $root $relative))
            $insideRoot = $target.StartsWith($rootPrefix, [StringComparison]::OrdinalIgnoreCase)
            if (-not $insideRoot -or -not (Test-Path -LiteralPath $target -PathType Leaf)) {
                Write-Response $stream 404 'Not Found' 'text/plain; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes('Not found')) ($method -eq 'HEAD')
                continue
            }

            $extension = [IO.Path]::GetExtension($target).ToLowerInvariant()
            $contentType = if ($mime.ContainsKey($extension)) { $mime[$extension] } else { 'application/octet-stream' }
            $bytes = [IO.File]::ReadAllBytes($target)
            Write-Response $stream 200 'OK' $contentType $bytes ($method -eq 'HEAD')
        } catch {
            try { Write-Response $stream 500 'Internal Server Error' 'text/plain; charset=utf-8' ([Text.Encoding]::UTF8.GetBytes('Server error')) } catch { }
        } finally {
            if ($reader) { $reader.Dispose() }
            if ($stream) { $stream.Dispose() }
            $client.Dispose()
        }
    }
} finally {
    $listener.Stop()
}
