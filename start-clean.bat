@echo off
chcp 65001 >nul
echo ========================================
echo   WAM Cleanup and Start Tool
echo ========================================
echo.

:: Check if Node.js is installed
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed or not in PATH
    echo Please install Node.js from https://nodejs.org/
    pause
    exit /b 1
)

:: Configure npm to allow remote packages
echo [*] Configuring npm...
call npm config set allow-remote all >nul 2>nul

:: Check if node_modules exists or is incomplete
if not exist "node_modules" (
    set NEED_INSTALL=1
) else (
    if not exist "node_modules\concurrently" (
        set NEED_INSTALL=1
    ) else (
        set NEED_INSTALL=0
    )
)

if %NEED_INSTALL%==1 (
    echo [!] Dependencies missing or incomplete
    echo [+] Cleaning and installing dependencies...
    echo.

    :: Clean up any partial installation
    if exist "node_modules" (
        echo [*] Removing incomplete node_modules...
        rmdir /s /q node_modules 2>nul
    )
    if exist "package-lock.json" (
        del /f /q package-lock.json 2>nul
    )

    :: Install dependencies
    call npm install
    if %errorlevel% neq 0 (
        echo.
        echo [ERROR] Failed to install dependencies
        echo Please check your internet connection and npm configuration
        pause
        exit /b 1
    )
    echo [OK] Dependencies installed successfully
    echo.
)

:: Check if electron binary exists
if not exist "node_modules\electron\dist\electron.exe" (
    echo [!] Electron binary not found
    echo [+] Installing Electron binary...
    echo This may take a few minutes, please wait...
    echo.
    call node node_modules\electron\install.js
    if %errorlevel% neq 0 (
        echo.
        echo [ERROR] Failed to install Electron binary
        echo Please check your internet connection
        pause
        exit /b 1
    )
    echo [OK] Electron binary installed successfully
    echo.
)

echo [1] Cleaning up processes...
echo.

:: Clean Node.js processes
tasklist | findstr node.exe >nul 2>nul
if %errorlevel% equ 0 (
    echo [+] Found Node.js processes, cleaning...
    taskkill /F /IM node.exe >nul 2>nul
    echo [OK] Node.js processes cleaned
) else (
    echo [OK] No Node.js processes to clean
)

echo.

:: Clean Electron processes
tasklist | findstr electron.exe >nul 2>nul
if %errorlevel% equ 0 (
    echo [+] Found Electron processes, cleaning...
    taskkill /F /IM electron.exe >nul 2>nul
    echo [OK] Electron processes cleaned
) else (
    echo [OK] No Electron processes to clean
)

echo.
echo [2] Checking scrcpy installation...
echo.

:: Check if scrcpy exists
if not exist "resources\scrcpy\scrcpy-win64-v4.1\scrcpy.exe" (
    if not exist "resources\scrcpy\scrcpy-win64-v2.7\scrcpy.exe" (
        echo [!] scrcpy not found, downloading...
        call node setup-scrcpy.cjs
        if %errorlevel% neq 0 (
            echo.
            echo [WARNING] Failed to download scrcpy
            echo Screen mirroring feature may not work
            echo You can manually run: npm run setup-scrcpy
            echo.
        ) else (
            echo [OK] scrcpy installed successfully
        )
    ) else (
        echo [OK] scrcpy v2.7 found
    )
) else (
    echo [OK] scrcpy v4.1 found
)

echo.
echo [3] Waiting for ports to release...
timeout /t 3 /nobreak >nul

echo.
echo [4] Starting WAM application...
echo.

:: Start the application using npm run
start "WAM Application" cmd /c "npm run electron:dev"

echo [OK] Application started in new window
echo You can close this window safely
echo.
pause
