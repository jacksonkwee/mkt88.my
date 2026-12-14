param(
    [int]$Width = 768,
    [int]$Height = 768
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$python = Join-Path $root ".venv-sdxl\Scripts\python.exe"
$runDir = "tmp\imagegen\sdxl-run"
$logPath = Join-Path $runDir "generation.log"
$progressPath = "tmp\imagegen\sdxl-progress.json"

New-Item -ItemType Directory -Force -Path $runDir | Out-Null
$env:HF_HOME = "C:\Users\dabom\AppData\Local\CodexModels\huggingface"
$lastCount = -1

while ($true) {
    & $python scripts\build-sdxl-missing-prompts.py *>> $logPath
    $jobs = @(Get-Content "tmp\imagegen\sdxl-missing-prompts.jsonl" | Where-Object { $_.Trim() })
    [pscustomobject]@{
        status = if ($jobs.Count -eq 0) { "complete" } else { "running" }
        remaining = $jobs.Count
        updatedAt = (Get-Date).ToUniversalTime().ToString("o")
    } | ConvertTo-Json | Set-Content -Path $progressPath -Encoding utf8
    if ($jobs.Count -eq 0) { break }
    if ($jobs.Count -eq $lastCount) { break }
    $lastCount = $jobs.Count

    & $python scripts\sdxl_generate.py "tmp\imagegen\sdxl-missing-prompts.jsonl" `
        "output\imagegen\dabogong-owned" --width $Width --height $Height --guidance 1.5 *>> $logPath
}

"=== local SDXL generation complete ===" | Add-Content $logPath
