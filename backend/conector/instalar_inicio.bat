@echo off
rem Hace que el conector NAC arranque solo al iniciar sesion en Windows, sin ventana.
rem Doble clic para instalar. No requiere administrador ni PowerShell.

set "BACKEND=%~dp0.."
for %%I in ("%BACKEND%") do set "BACKEND=%%~fI"

if not exist "%BACKEND%\.venv\Scripts\pythonw.exe" (
  echo No se encontro "%BACKEND%\.venv\Scripts\pythonw.exe"
  echo Crea el entorno virtual en backend primero.
  pause
  exit /b 1
)
if not exist "%BACKEND%\.env" (
  echo Falta "%BACKEND%\.env" con las variables NAC_SUPABASE_*.
  pause
  exit /b 1
)

set "VBS=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\NAC Conector.vbs"

>"%VBS%" echo Set sh = CreateObject("WScript.Shell")
>>"%VBS%" echo sh.CurrentDirectory = "%BACKEND%"
>>"%VBS%" echo WScript.Sleep 60000
>>"%VBS%" echo Do
>>"%VBS%" echo   sh.Run """%BACKEND%\.venv\Scripts\pythonw.exe"" -m conector.run", 0, True
>>"%VBS%" echo   WScript.Sleep 120000
>>"%VBS%" echo Loop

echo Instalado en: %VBS%
echo Se iniciara solo (oculto) 1 minuto despues de iniciar sesion.
echo Iniciandolo ahora...
start "" wscript.exe "%VBS%"
echo Log: %LOCALAPPDATA%\NAC\conector.log
pause
