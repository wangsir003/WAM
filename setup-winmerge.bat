@echo off
chcp 65001 >nul
echo ========================================
echo    WinMerge 自动下载和配置工具
echo ========================================
echo.

REM 设置变量
set "DOWNLOAD_URL=https://github.com/WinMerge/winmerge/releases/download/v2.16.44/winmerge-2.16.44-x64-exe.zip"
set "ZIP_FILE=winmerge-temp.zip"
set "TARGET_DIR=resources\winmerge"

REM 检查目标目录是否已存在
if exist "%TARGET_DIR%\WinMergeU.exe" (
    echo [信息] WinMerge 已存在于 %TARGET_DIR%
    echo.
    choice /C YN /M "是否重新下载并覆盖"
    if errorlevel 2 goto :end
    echo.
)

REM 创建目标目录
if not exist "%TARGET_DIR%" (
    echo [步骤1] 创建目录: %TARGET_DIR%
    mkdir "%TARGET_DIR%"
) else (
    echo [步骤1] 目录已存在: %TARGET_DIR%
)

echo [步骤2] 正在下载 WinMerge (约 15-20 MB)...
echo 下载地址: %DOWNLOAD_URL%
echo.

REM 使用 PowerShell 下载
powershell -Command "& { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; $ProgressPreference = 'SilentlyContinue'; Invoke-WebRequest -Uri '%DOWNLOAD_URL%' -OutFile '%ZIP_FILE%' -UseBasicParsing }"

if not exist "%ZIP_FILE%" (
    echo [错误] 下载失败！
    echo.
    echo 请手动下载并配置，参考 WINMERGE_SETUP.md
    pause
    exit /b 1
)

echo [步骤3] 下载完成！正在解压...

REM 使用 PowerShell 解压
powershell -Command "& { Expand-Archive -Path '%ZIP_FILE%' -DestinationPath '%TARGET_DIR%' -Force }"

if exist "%TARGET_DIR%\WinMergeU.exe" (
    echo [步骤4] 解压完成！
    echo.
    echo [成功] WinMerge 配置完成！
    echo 位置: %CD%\%TARGET_DIR%
    echo.

    REM 显示文件大小
    for %%F in ("%TARGET_DIR%\WinMergeU.exe") do (
        set size=%%~zF
        set /a sizeMB=!size! / 1048576
        echo WinMergeU.exe 大小: %%~zF 字节 ^(约 !sizeMB! MB^)
    )
) else (
    echo [错误] 解压失败！
    echo.
    echo 请手动解压 %ZIP_FILE% 到 %TARGET_DIR% 目录
    pause
    exit /b 1
)

echo.
echo [步骤5] 清理临时文件...
del /f /q "%ZIP_FILE%" 2>nul

echo.
echo ========================================
echo    配置完成！
echo ========================================
echo.
echo 现在你可以：
echo 1. 运行 npm run dev 启动应用
echo 2. 在 Git Tab 中点击文件的比对按钮测试
echo.

:end
pause
