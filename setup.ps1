# setup.ps1 — настраивает вебхук и кнопку «Играть» после deployа.
# Вызывается из deploy.cmd. Передаёт WEBHOOK_SECRET через переменную окружения SETUP_SECRET.
$ErrorActionPreference = 'Continue'
$secret = $env:SETUP_SECRET
if (-not $secret) { Write-Host "  [предупреждение] SETUP_SECRET не задан. Пропустим настройку вебхука."; exit 0 }

# Ищем deployed-URL в deploy.log (строка вроде "Deployed to https://durak-club.xxx.workers.dev")
$log = ''
if (Test-Path (Join-Path $PSScriptRoot 'deploy.log')) {
    $log = Get-Content (Join-Path $PSScriptRoot 'deploy.log') -Raw -ErrorAction SilentlyContinue
}
$m = [regex]::Matches($log, 'https://[^\s]+\.workers\.dev')
if ($m.Count -eq 0) {
    Write-Host "  [предупреждение] URL бота не найден в deploy.log."
    Write-Host "    Откройте вручную: https://durak-club.^(поддомен^).workers.dev/setup?key=$secret"
    exit 0
}
$url = $m[0].Value.TrimEnd('/')
Write-Host "  URL бота: $url"

try {
    Write-Host "  Вызов /setup?key=..."
    $r = Invoke-WebRequest -Uri "$url/setup?key=$secret" -UseBasicParsing -TimeoutSec 40
    $j = $r.Content | ConvertFrom-Json
    Write-Host ''
    Write-Host "  getMe:        $($j.getMe.ok)"
    Write-Host "  webhook:      $($j.setWebhook.ok)"
    Write-Host "  menuButton:   $($j.setChatMenuButton.ok)"
    Write-Host "  commands:     $($j.setMyCommands.ok)"
    Write-Host "  miniAppUrl:   $($j.miniAppUrl)"
    Write-Host ''
    Write-Host "  СЛЕДУЮЩЕЕ: BotFather -^> ваш бот -^> Bot Settings -^> Configure Mini App -^>"
    Write-Host "             Enable Mini App -^> вставьте miniAppUrl -^> Apply."
} catch {
    Write-Host "  [предупреждение] /setup не отвечает: $($_.Exception.Message)"
    Write-Host "    Проверьте URL и secret. Откройте вручную:"
    Write-Host "    $url/setup?key=$secret"
}
