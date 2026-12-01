@echo off
chcp 65001 >nul
cd /d "%~dp0"

title Заявки на закупку — Сервер разработки
echo Запуск трекера заявок из: "%cd%"

if not exist "node_modules" (
  echo Зависимости не найдены, выполняем npm install...
  call npm install
  if errorlevel 1 (
    echo Ошибка установки зависимостей.
    pause
    exit /b 1
  )
)

echo Запускаем Vite dev-сервер и открываем браузер...
echo Все изменения в коде будут подхватываться автоматически.
echo Для остановки нажмите Ctrl+C или закройте это окно.
echo.

call npm run dev -- --open
if errorlevel 1 (
  echo.
  echo Не удалось запустить сервер.
  pause
  exit /b 1
)
