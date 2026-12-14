@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"
title Буркозёл-клуб: деплой

echo ============================================================
echo   Буркозёл-клуб — деплой на Cloudflare
echo   Папка: %CD%
echo ============================================================
echo.

set "LOG=deploy.log"
set "WR=npx --yes wrangler"

where node >nul 2>nul
if errorlevel 1 (
  echo [ОШИБКА] Не найден Node.js.
  echo Поставьте LTS с https://nodejs.org и запустите deploy.cmd снова.
  goto :end
)
for /f "tokens=*" %%v in ('node -v') do set "NODEV=%%v"
echo Node.js: !NODEV!

if not exist "node_modules\wrangler" (
  echo.
  echo [1/4] Ставлю зависимости ^(первый прогон, 1-2 минуты^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [ОШИБКА] npm install не прошёл. Проверьте интернет.
    goto :end
  )
) else (
  echo [1/4] Зависимости уже стоят.
)

echo.
echo [2/4] Проверяю авторизацию Cloudflare...
%WR% whoami >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Вы ещё не вошли в Cloudflare. Выполните один раз:
  echo.
  echo       npx wrangler login
  echo.
  echo   Откроется браузер — войдите и нажмите Allow.
  echo   Потом запустите deploy.cmd снова.
  echo.
  goto :end
)
echo        авторизация OK

echo.
echo [3/4] Деплой...
%WR% deploy > "%LOG%" 2>&1
set "RC=!ERRORLEVEL!"
type "%LOG%"
if not "!RC!"=="0" (
  echo.
  echo [ОШИБКА] Деплой упал, код !RC!. Подробности выше и в deploy.log
  goto :end
)

echo.
echo [4/4] Готово. Дальше:
echo.
echo   1^) Проверьте секреты ^(должны быть заданы^):
echo        npx wrangler secret put BOT_TOKEN
echo        npx wrangler secret put WEBHOOK_SECRET
echo.
echo   2^) Откройте страницу настройки ^(подставьте свой адрес и секрет^):
echo        https://burkozel-club.ВАШ-ПОДДОМЕН.workers.dev/setup?key=ВАШ_СЕКРЕТ
echo      Она подключит вебхук и кнопку «Играть».
echo.
echo   3^) В @BotFather: /mybots - бот - Bot Settings - Configure Mini App
echo        - Enable Mini App - вставьте адрес игры с /app на конце.
echo.
echo   4^) Добавьте бота в группу и напишите: #буркозёл
echo.
echo ------------------------------------------------------------
echo   [ГОТОВО] Скопируйте адрес выше: он нужен на шагах 2 и 3.
echo ------------------------------------------------------------
:end
echo.
echo Нажмите Enter, чтобы закрыть окно...
pause >nul
endlocal
