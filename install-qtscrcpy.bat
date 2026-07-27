@echo off
echo ========================================
echo QtScrcpy 快速安装脚本
echo ========================================
echo.

cd /d "%~dp0"

echo 正在下载 QtScrcpy v3.3.3 (最新版)...
echo 文件大小约 35MB，请耐心等待...
echo.

powershell -Command "& {[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $webClient = New-Object System.Net.WebClient; $webClient.DownloadFile('https://github.com/barry-ran/QtScrcpy/releases/download/v3.3.3/QtScrcpy-win-x64-v3.3.3.zip', 'resources\qtscrcpy-download.zip')}"

if errorlevel 1 (
    echo.
    echo [错误] 下载失败！
    echo.
    echo 请手动下载：
    echo 1. 访问: https://github.com/barry-ran/QtScrcpy/releases/tag/v2.2.1
    echo 2. 下载: QtScrcpy-win-x64-v2.2.1.zip
    echo 3. 解压到: resources\qtscrcpy\
    echo.
    pause
    exit /b 1
)

echo.
echo 下载完成！正在解压...
echo.

powershell -Command "Expand-Archive -Path 'resources\qtscrcpy-download.zip' -DestinationPath 'resources\qtscrcpy-temp' -Force"

echo 正在整理文件...

for /d %%i in (resources\qtscrcpy-temp\QtScrcpy-win-x64*) do (
    xcopy "%%i\*" "resources\qtscrcpy\" /E /I /Y >nul
    rd /s /q "%%i"
)

rd /s /q "resources\qtscrcpy-temp"
del "resources\qtscrcpy-download.zip"

echo.
echo ========================================
echo 安装完成！
echo ========================================
echo.
echo 验证: resources\qtscrcpy\QtScrcpy.exe
if exist "resources\qtscrcpy\QtScrcpy.exe" (
    echo [✓] QtScrcpy.exe 已找到
    echo.
    echo 现在可以在应用中选择 QtScrcpy 投屏了！
) else (
    echo [✗] QtScrcpy.exe 未找到
    echo 请检查安装过程
)

echo.
pause
