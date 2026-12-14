@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo ERRORE: Node.js non trovato.& pause & exit /b 1)
where cargo >nul 2>&1 || (echo ERRORE: Rust/Cargo non trovato. Installa Rust con rustup.& pause & exit /b 1)
if not exist node_modules (
  echo Installazione dipendenze npm...
  call npm install || (pause & exit /b 1)
)
call npm run tauri:build
if errorlevel 1 (pause & exit /b 1)
echo.
echo Build completata. Controlla src-tauri\target\release\bundle\
pause
endlocal
