[CmdletBinding()]
param(
    [ValidateSet("start", "check", "logs", "stop", "verify")]
    [string]$Action = "start"
)

$ErrorActionPreference = "Stop"
$Root = $PSScriptRoot
$StateDir = Join-Path $Root ".relaycrew"
$PidFile = Join-Path $StateDir "bridge.pid"
$StdoutLog = Join-Path $StateDir "bridge.out.log"
$StderrLog = Join-Path $StateDir "bridge.err.log"
$HealthUrl = "http://127.0.0.1:8787/api/hermes/health"

function Resolve-Node {
    $command = Get-Command node -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }

    $candidates = @(
        (Join-Path $env:ProgramFiles "nodejs\node.exe"),
        (Join-Path $env:LOCALAPPDATA "Programs\nodejs\node.exe")
    )
    $runtimeRoot = Join-Path $env:LOCALAPPDATA "OpenAI\Codex\runtimes\cua_node"
    if (Test-Path $runtimeRoot) {
        $runtimeNodes = Get-ChildItem $runtimeRoot -Recurse -Filter node.exe -File -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending |
            Select-Object -ExpandProperty FullName
        $candidates += $runtimeNodes
    }
    $resolved = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if (-not $resolved) {
        throw "Node.js was not found. Install Node 18+ or put node.exe on PATH."
    }
    return $resolved
}

function Test-BridgeHealth {
    try {
        $health = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
        return $health.ok -eq $true
    } catch {
        return $false
    }
}

function Read-BridgePid {
    if (-not (Test-Path $PidFile)) { return $null }
    $value = (Get-Content $PidFile -Raw).Trim()
    $parsed = 0
    if ([int]::TryParse($value, [ref]$parsed)) { return $parsed }
    return $null
}

function Show-LogTail {
    Write-Host "--- bridge stdout ---"
    if (Test-Path $StdoutLog) { Get-Content $StdoutLog -Tail 30 } else { Write-Host "(no stdout log yet)" }
    Write-Host "--- bridge stderr ---"
    if (Test-Path $StderrLog) { Get-Content $StderrLog -Tail 30 } else { Write-Host "(no stderr log yet)" }
}

switch ($Action) {
    "start" {
        if (Test-BridgeHealth) {
            Write-Host "Constella bridge is already ready at $HealthUrl"
            exit 0
        }

        $node = Resolve-Node
        New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
        Remove-Item $StdoutLog, $StderrLog -Force -ErrorAction SilentlyContinue
        $entryPoint = Join-Path $Root "server\index.mjs"
        $process = Start-Process -FilePath $node `
            -ArgumentList ('"{0}"' -f $entryPoint) `
            -WorkingDirectory $Root `
            -WindowStyle Hidden `
            -RedirectStandardOutput $StdoutLog `
            -RedirectStandardError $StderrLog `
            -PassThru
        Set-Content -Path $PidFile -Value $process.Id

        $deadline = (Get-Date).AddSeconds(20)
        while ((Get-Date) -lt $deadline) {
            Start-Sleep -Milliseconds 350
            if ($process.HasExited) {
                Show-LogTail
                throw "Constella bridge exited before becoming healthy (exit $($process.ExitCode))."
            }
            if (Test-BridgeHealth) {
                Write-Host "Constella bridge ready: $HealthUrl"
                Write-Host "Next: open Telegram and use the prompts in DEMO.md."
                exit 0
            }
        }
        Show-LogTail
        throw "Constella bridge did not become healthy within 20 seconds."
    }

    "check" {
        if (-not (Test-BridgeHealth)) {
            Write-Host "Constella bridge is not responding at $HealthUrl"
            exit 1
        }
        $health = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
        Write-Host "Constella bridge is healthy (mode: $($health.mode))."
    }

    "logs" {
        Show-LogTail
    }

    "stop" {
        $bridgePid = Read-BridgePid
        if (-not $bridgePid) {
            Write-Host "No Constella bridge PID is recorded."
            exit 0
        }
        $process = Get-Process -Id $bridgePid -ErrorAction SilentlyContinue
        if ($process -and $process.ProcessName -eq "node") {
            Stop-Process -Id $bridgePid
            $process.WaitForExit(5000) | Out-Null
            Write-Host "Constella bridge stopped."
        } elseif ($process) {
            throw "PID $bridgePid is not a Node process; refusing to stop it."
        } else {
            Write-Host "Constella bridge was already stopped."
        }
        Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    }

    "verify" {
        $node = Resolve-Node
        $serverTests = Get-ChildItem (Join-Path $Root "server\test\*.test.mjs") -File | Select-Object -ExpandProperty FullName
        $renderTests = Get-ChildItem (Join-Path $Root "render\test\*.test.js") -File | Select-Object -ExpandProperty FullName
        Write-Host "Running bridge tests..."
        & $node --test $serverTests
        if ($LASTEXITCODE -ne 0) { throw "Bridge tests failed." }
        Write-Host "Running renderer tests..."
        & $node --test $renderTests
        if ($LASTEXITCODE -ne 0) { throw "Renderer tests failed." }
        Write-Host "POC verification passed."
    }
}
