@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title Буркозёл — деплой
echo Деплой проекта из папки %CD%
echo Откройте ИНСТРУКЦИЯ.md, если это первый деплой.
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo Установите Node.js LTS: https://nodejs.org/
  goto end
)
call npx wrangler deploy
if errorlevel 1 (
  echo.
  echo Деплой не прошёл. Проверьте ошибку выше и ИНСТРУКЦИЯ.md.
  goto end
)
echo.
echo Готово. Закройте и заново откройте игру в Telegram.
:end
pause
endlocal
