<#
Opciones de ejecución:

# Prueba sintética por defecto (sin argumentos)
python -m src.inference.drift

# Ejecutar directamente con argparse para cable (good vs bent_wire)
python -m src.inference.drift --category cable --ref-dir data/raw/cable/test/good --cur-dir data/raw/cable/test/bent_wire

# Ejecutar usando el script en PowerShell para cable (toma automáticamente la primera carpeta de defectos)
.\scripts\run_drift_check.ps1 -Category cable

# Ejecutar el script indicando una subcarpeta concreta de defectos
.\scripts\run_drift_check.ps1 -Category cable -DefectFolder cut_outer_insulation

# Comprobar un lote sano (good vs good, debería dar drift_detected: false)
.\scripts\run_drift_check.ps1 -Category cable -DefectFolder good
#>

param(
    [Parameter(Mandatory = $false)]
    [string]$Category = "cable",

    [Parameter(Mandatory = $false)]
    [string]$DefectFolder = "",

    [Parameter(Mandatory = $false)]
    [string]$RawRoot = "data/raw",

    [Parameter(Mandatory = $false)]
    [string]$CheckpointsDir = "checkpoints",

    [Parameter(Mandatory = $false)]
    [double]$PValueThreshold = 0.05
)

$ErrorActionPreference = "Stop"

$refDir = Join-Path $RawRoot "$Category\test\good"
$testRoot = Join-Path $RawRoot "$Category\test"

if (-not (Test-Path -LiteralPath $refDir)) {
    throw "No se encontró la carpeta de referencia: $refDir"
}

if ([string]::IsNullOrWhiteSpace($DefectFolder)) {
    $firstDefect = Get-ChildItem -LiteralPath $testRoot -Directory |
        Where-Object { $_.Name -ne "good" } |
        Select-Object -First 1

    if (-not $firstDefect) {
        throw "No se encontraron subcarpetas de defectos en $testRoot"
    }
    $curDir = $firstDefect.FullName
} else {
    $curDir = Join-Path $testRoot $DefectFolder
}

Write-Host "Evaluando drift -> categoria: $Category | ref: $refDir | cur: $curDir" -ForegroundColor Cyan

python -m src.inference.drift `
    --category $Category `
    --checkpoints-dir $CheckpointsDir `
    --ref-dir $refDir `
    --cur-dir $curDir `
    --p-value-threshold $PValueThreshold