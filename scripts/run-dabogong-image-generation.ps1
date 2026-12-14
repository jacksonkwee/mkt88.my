param(
    [int]$BatchSize = 500,
    [int]$Concurrency = 10,
    [int]$MaxBatches = [int]::MaxValue
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$env:OPENAI_API_KEY = (Get-ItemProperty -Path "HKCU:\Environment" -Name OPENAI_API_KEY).OPENAI_API_KEY
if (-not $env:OPENAI_API_KEY) {
    throw "OPENAI_API_KEY is not set"
}

$python = "C:\Users\dabom\AppData\Local\Programs\Python\Python312\python.exe"
$imageGen = "C:\Users\dabom\.codex\skills\.system\imagegen\scripts\image_gen.py"
$planPath = "tmp\imagegen\dabogong-all-pending.json"
$outputDir = "output\imagegen\dabogong-owned"
$runDir = "tmp\imagegen\continuous-run"
$logPath = Join-Path $runDir "generation.log"
$progressPath = "tmp\imagegen\generation-progress.json"

New-Item -ItemType Directory -Force -Path $outputDir, $runDir | Out-Null
$plan = [IO.File]::ReadAllText((Resolve-Path $planPath), [Text.Encoding]::UTF8) | ConvertFrom-Json
$jobs = @($plan.jobs)
$total = $jobs.Count
$blocked = @{}
$batchIndex = 0

function Write-ProgressFile {
    param(
        [string]$Status,
        [int]$Completed,
        [int]$Remaining,
        [int]$Batch,
        [string]$Message
    )
    [pscustomobject]@{
        status = $Status
        total = $total
        completed = $Completed
        remaining = $Remaining
        blocked = $blocked.Count
        batch = $Batch
        message = $Message
        updatedAt = (Get-Date).ToUniversalTime().ToString("o")
    } | ConvertTo-Json | Set-Content -Path $progressPath -Encoding utf8
}

while ($batchIndex -lt $MaxBatches) {
    $pending = @($jobs | Where-Object {
        -not (Test-Path (Join-Path $outputDir $_.out)) -and -not $blocked.ContainsKey($_.out)
    })
    $completed = $total - $pending.Count - $blocked.Count
    Write-ProgressFile -Status "running" -Completed $completed -Remaining $pending.Count -Batch $batchIndex -Message "selecting next batch"
    if ($pending.Count -eq 0) { break }

    $batchIndex++
    $batch = @($pending | Select-Object -First $BatchSize)
    $batchPath = Join-Path $runDir ("batch-{0:D3}.jsonl" -f $batchIndex)
    $batch | ForEach-Object { $_ | ConvertTo-Json -Compress -Depth 6 } |
        Set-Content -Path $batchPath -Encoding utf8

    "=== batch $batchIndex | $($batch.Count) jobs | $(Get-Date -Format o) ===" | Add-Content $logPath
    $batchOutput = & $python $imageGen generate-batch --input $batchPath --out-dir $outputDir `
        --concurrency $Concurrency --max-attempts 5 2>&1
    $batchText = $batchOutput -join "`n"
    $batchOutput | Add-Content $logPath
    if ($batchText -match "credit_balance_exhausted|no credits remaining|insufficient_quota") {
        Write-ProgressFile -Status "blocked" -Completed ($total - $batch.Count) `
            -Remaining $batch.Count -Batch $batchIndex -Message "API credits exhausted"
        "=== stopped: API credits exhausted ===" | Add-Content $logPath
        exit 2
    }

    $failed = @($batch | Where-Object {
        -not (Test-Path (Join-Path $outputDir $_.out))
    })
    if ($failed.Count -gt 0) {
        $retryPath = Join-Path $runDir ("retry-{0:D3}.jsonl" -f $batchIndex)
        $failed | ForEach-Object {
            [pscustomobject]@{
                prompt = "an original, friendly hand-drawn cartoon illustration using calm symbolic objects and a simple setting; tasteful and non-violent, with no people"
                use_case = "stylized-concept"
                out = $_.out
                size = "1024x1024"
                quality = "medium"
                style = "clean hand-drawn cartoon with bold ink outlines, flat shapes and a polished commercial illustration finish"
                composition = "square, centered symbolic objects, generous margins, minimal warm cream background"
                color_palette = "warm cream background, MKT88 red, soft gold and dark ink"
                constraints = "original artwork only; no people; no blood, injury, weapons, nudity or explicit content; no text, letters, numbers, logos, trademarks, signatures or watermarks"
            } | ConvertTo-Json -Compress -Depth 6
        } | Set-Content -Path $retryPath -Encoding utf8

        "=== safe retry $batchIndex | $($failed.Count) jobs ===" | Add-Content $logPath
        $retryOutput = & $python $imageGen generate-batch --input $retryPath --out-dir $outputDir `
            --concurrency 3 --max-attempts 1 2>&1
        $retryText = $retryOutput -join "`n"
        $retryOutput | Add-Content $logPath
        if ($retryText -match "credit_balance_exhausted|no credits remaining|insufficient_quota") {
            Write-ProgressFile -Status "blocked" -Completed ($total - $failed.Count) `
                -Remaining $failed.Count -Batch $batchIndex -Message "API credits exhausted"
            "=== stopped: API credits exhausted ===" | Add-Content $logPath
            exit 2
        }

        $stillMissing = @($failed | Where-Object {
            -not (Test-Path (Join-Path $outputDir $_.out))
        })
        if ($stillMissing.Count -gt 0) {
            $unresolvedPath = Join-Path $runDir ("unresolved-{0:D3}.jsonl" -f $batchIndex)
            $stillMissing | ForEach-Object { $_ | ConvertTo-Json -Compress -Depth 6 } |
                Set-Content -Path $unresolvedPath -Encoding utf8
            "=== unresolved $batchIndex | $($stillMissing.Count) jobs ===" | Add-Content $logPath
            foreach ($job in $stillMissing) { $blocked[$job.out] = $true }
        }
    }

    $pendingAfter = @($jobs | Where-Object {
        -not (Test-Path (Join-Path $outputDir $_.out)) -and -not $blocked.ContainsKey($_.out)
    })
    Write-ProgressFile -Status "running" -Completed ($total - $pendingAfter.Count - $blocked.Count) `
        -Remaining $pendingAfter.Count -Batch $batchIndex -Message "batch complete"
}

$completed = $total - $blocked.Count
Write-ProgressFile -Status "complete" -Completed $completed -Remaining 0 `
    -Batch $batchIndex -Message "all pending images have files"
"=== complete | generated=$completed | fallbacks=$($blocked.Count) | $(Get-Date -Format o) ===" | Add-Content $logPath

"=== preparing web images ===" | Add-Content $logPath
& $python scripts\prepare-dabogong-images.py $outputDir public\sites\mkt88\app\dabogong-owned *>> $logPath
node scripts\build-dabogong-image-manifest.mjs *>> $logPath
node scripts\check-dabogong-owned-images.mjs *>> $logPath
"=== publishing completed image library ===" | Add-Content $logPath
git add -- public\sites\mkt88\app\dabogong-owned src\components\dabogong-images.json `
    scripts\run-dabogong-image-generation.ps1 scripts\create-dabogong-fallback-images.py `
    scripts\build-dabogong-image-prompts.mjs *>> $logPath
$staged = git diff --cached --name-only
if ($staged) {
    git commit -m "Complete Dabogong owned image library" *>> $logPath
    git push github HEAD:main *>> $logPath
    ssh.exe -o BatchMode=yes -o StrictHostKeyChecking=yes `
        -i C:\Users\dabom\.ssh\mkt88_deploy_20261108 `
        root@187.127.214.151 systemctl start mkt88-auto-deploy.service *>> $logPath
}
"=== publishing complete ===" | Add-Content $logPath
