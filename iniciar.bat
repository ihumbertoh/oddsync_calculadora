@echo off
title OddSync - Calculadora de Surebet
cd /d "%~dp0"
set PATH=C:\Program Files\nodejs;%PATH%
echo Iniciando servidor local do OddSync...
start "" http://localhost:5173
npm.cmd run dev -- --port 5173
pause
