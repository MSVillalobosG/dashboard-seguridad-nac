# Registra el conector NAC para que arranque solo al iniciar sesión en Windows,
# en segundo plano (sin ventana), con prioridad baja y reinicio automático si falla.
#
# Uso (PowerShell, una sola vez):
#   cd <carpeta backend>
#   powershell -ExecutionPolicy Bypass -File .\conector\instalar_tarea.ps1
#
# Para quitarlo:  powershell -ExecutionPolicy Bypass -File .\conector\instalar_tarea.ps1 -Quitar

param([switch]$Quitar)

$nombre = "NAC Conector Outlook"

if ($Quitar) {
    Stop-ScheduledTask -TaskName $nombre -ErrorAction SilentlyContinue
    Unregister-ScheduledTask -TaskName $nombre -Confirm:$false -ErrorAction SilentlyContinue
    Write-Host "Tarea '$nombre' eliminada."
    return
}

$backend = Split-Path -Parent $PSScriptRoot
$pythonw = Join-Path $backend ".venv\Scripts\pythonw.exe"
if (-not (Test-Path $pythonw)) { throw "No se encontró $pythonw. Activa/crea el venv en backend primero." }
if (-not (Test-Path (Join-Path $backend ".env"))) { throw "Falta backend\.env con las variables NAC_SUPABASE_*." }

$accion = New-ScheduledTaskAction -Execute $pythonw -Argument "-m conector.run" -WorkingDirectory $backend
$disparador = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$disparador.Delay = "PT1M"   # espera 1 minuto tras iniciar sesión para no competir con el arranque

$config = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) `
    -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 2) `
    -MultipleInstances IgnoreNew `
    -Priority 7   # prioridad baja

$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $nombre -Action $accion -Trigger $disparador -Settings $config -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $nombre
Write-Host "Listo: '$nombre' se iniciará solo al iniciar sesión y ya está corriendo ahora."
Write-Host "Log: $env:LOCALAPPDATA\NAC\conector.log"
