@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ============================================================
echo  Deploy Дурак-клуба на Cloudflare
echo  Папка: %CD%
echo  Этот deploy сам: вставит токен и секрет, деплоит,
echo  настроит вебхук и кнопку «Играть».
echo ============================================================
echo.

set "LOG=deploy.log"
set "WR=npx --yes wrangler"

rem ── 1. Проверка Node.js / npm ───────────────────────────────
where node >nul 2>nul
if errorlevel 1 (
  echo [ОШИБКА] Найдите Node.js ^(node.js^) и перезапустите.
  goto :end
)
where npm >nul 2>nul
if errorlevel 1 (
  echo [ОШИБКА] Найдите npm и перезапустите.
  goto :end
)

rem ── 2. Установка зависимостей, если их нет ─────────────────
if not exist "node_modules\wrangler" (
  echo [0/5] Установка зависимостей ^(первый прогон, минута-две^)...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo [ОШИБКА] Не удалось install зависимости. Проверьте интернет и перезапустите.
    goto :end
  )
  echo.
)

rem ── 3. Проверка авторизации на Cloudflare ──────────────────
echo [1/5] Проверка авторизации на Cloudflare...
%WR% whoami >nul 2>nul
if errorlevel 1 (
  echo.
  echo [ОШИБКА] Не авторизованы в Cloudflare ^(КФ^).
  echo.
  echo Сначала выполните один раз:
  echo     npx wrangler login
  echo ^(откроется браузер — войдите и нажмите Allow^).
  echo.
  goto :end
)
for /f "tokens=*" %%A in ('%WR% whoami 2^>nul ^| findstr /i "account"') do echo      %%A
echo.

rem ── 4. Токен и секрет (из аргументов или ввода) ─────────────
set "TOKEN=%~1"
set "SECRET=%~2"
if not defined TOKEN (
  set /p "TOKEN=Введите BOT_TOKEN: "
)
if "!TOKEN!"=="" (
  echo [ОШИБКА] BOT_TOKEN не введён.
  goto :end
)
if not defined SECRET (
  set /p "SECRET=Введите WEBHOOK_SECRET ^(произвольное слово, запомните^): "
)
if "!SECRET!"=="" (
  echo [ОШИБКА] WEBHOOK_SECRET не введён.
  goto :end
)

rem ── 5. Запись секретов на Cloudflare ───────────────────────
echo [2/5] Запись секретов на Cloudflare...
echo(%TOKEN%| %WR% secret put BOT_TOKEN >nul 2>&1
if errorlevel 1 (
  echo [ОШИБКА] Не удалось записать BOT_TOKEN.
  echo Проверьте токен и интернет. Полный вывод — в %LOG%.
  goto :end
)
echo(%SECRET%| %WR% secret put WEBHOOK_SECRET >nul 2>&1
if errorlevel 1 (
  echo [ОШИБКА] Не удалось записать WEBHOOK_SECRET.
  echo Используйте слово без специальных символов.
  goto :end
)
echo      OK — BOT_TOKEN и WEBHOOK_SECRET записаны.
echo.

rem ── 6. Деплой ──────────────────────────────────────────────
echo [3/5] Деплой на Cloudflare...
echo.
%WR% deploy > "%LOG%" 2>&1
set "RC=!ERRORLEVEL!"
type "%LOG%"
echo.
if not "!RC!"=="0" (
  echo [ОШИБКА] Деплой завершился с кодом !RC!.
  echo Полный вывод сохранён в файл: %LOG%
  echo Откройте его, чтобы прочитать причину.
  goto :end
)
echo [4/5] Деплой выполнен.
echo.

rem ── 7. Вебхук + кнопка «Играть» ───────────────────────────
set "SETUP_SECRET=%SECRET%"
echo [5/5] Настройка вебхука и кнопки «Играть»...
if exist "%~dp0setup.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
) else (
  echo [предупреждение] setup.ps1 не найден. Введите вручную в браузере:
  echo   https://durak-club.^(поддомен^).workers.dev/setup?key=!SECRET!
)
echo.

rem ── Итог ────────────────────────────────────────────────────
echo ------------------------------------------------------------
echo [ГОТОВО] Деплой и настройка вебхука завершены.
echo.
echo СЛЕДУЮЩЕЕ:
echo   1. Возьмите miniAppUrl из вывода выше.
echo   2. BotFather -^> ваш бот -^> Bot Settings -^> Configure Mini App -^>
echo      Enable Mini App -^> вставьте miniAppUrl -^> Apply.
echo   3. Обновите игру в Telegram: Ctrl+F5.
echo ------------------------------------------------------------

:end
echo.
echo [Завершение] Нажмите Enter, чтобы закрыть окно...
pause >nul
endlocal
