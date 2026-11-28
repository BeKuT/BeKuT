@echo off
chcp 65001 >nul
title 85mm Bot - не закрывайте это окно
cd /d "%~dp0"

powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue) { exit 1 } else { exit 0 }"
if errorlevel 1 goto already_running

echo ================================================
echo   Запуск бота 85mm
echo   Это окно должно оставаться открытым,
echo   пока вы хотите, чтобы бот работал.
echo   Остановить: Ctrl+C или закрыть окно.
echo ================================================
echo.

node bot.js

echo.
echo Бот завершил работу. Код выхода: %ERRORLEVEL%
pause
exit /b 0

:already_running
echo ================================================
echo   Бот уже запущен и работает.
echo   Второй экземпляр запускать не нужно.
echo   Открываю панель управления в браузере...
echo ================================================
echo.
start "" "https://c2c66888458522.lhr.life/dashboard"
timeout /t 6 >nul
exit /b 0
