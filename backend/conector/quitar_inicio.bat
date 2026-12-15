@echo off
rem Quita el arranque automatico del conector NAC y lo detiene.
set "VBS=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\NAC Conector.vbs"
if exist "%VBS%" del "%VBS%"
rem Detiene el lanzador y el conector que estan corriendo ocultos.
wmic process where "name='wscript.exe' and commandline like '%%NAC Conector.vbs%%'" call terminate >nul 2>&1
wmic process where "name='pythonw.exe' and commandline like '%%conector.run%%'" call terminate >nul 2>&1
echo Arranque automatico eliminado y conector detenido.
pause
