@echo off
chcp 65001 >nul
title MineMesh - Serveur P2P Minecraft
cd /d "%~dp0\minemesh-client"
if not exist node_modules call npm install
start http://localhost:8080
npm run start
