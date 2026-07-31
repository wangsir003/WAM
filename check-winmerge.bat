@echo off
chcp 65001 >nul
echo ========================================
echo    WinMerge 配置检查工具
echo ========================================
echo.

set "TARGET_DIR=resources\winmerge"
set "WINMERGE_EXE=%TARGET_DIR%\WinMergeU.exe"

echo [检查1] 检查目录是否存在...
if exist "%TARGET_DIR%" (
    echo ✓ 目录存在: %TARGET_DIR%
) else (
    echo ✗ 目录不存在: %TARGET_DIR%
    echo.
    echo 请运行 setup-winmerge.bat 进行配置
    pause
    exit /b 1
)

echo.
echo [检查2] 检查 WinMergeU.exe 是否存在...
if exist "%WINMERGE_EXE%" (
    echo ✓ WinMergeU.exe 存在

    REM 显示文件信息
    for %%F in ("%WINMERGE_EXE%") do (
        set size=%%~zF
        set /a sizeMB=!size! / 1048576
        echo   路径: %%~fF
        echo   大小: %%~zF 字节
        echo   修改时间: %%~tF
    )
) else (
    echo ✗ WinMergeU.exe 不存在
    echo.
    echo 请运行 setup-winmerge.bat 进行配置
    pause
    exit /b 1
)

echo.
echo [检查3] 列出目录内容...
dir /b "%TARGET_DIR%"

echo.
echo [检查4] 检查系统已安装的比对工具...

REM 检查系统 WinMerge
if exist "C:\Program Files\WinMerge\WinMergeU.exe" (
    echo ✓ 检测到系统安装的 WinMerge: C:\Program Files\WinMerge\WinMergeU.exe
)
if exist "C:\Program Files (x86)\WinMerge\WinMergeU.exe" (
    echo ✓ 检测到系统安装的 WinMerge: C:\Program Files (x86)\WinMerge\WinMergeU.exe
)

REM 检查 VSCode
where code >nul 2>&1
if %errorlevel% equ 0 (
    echo ✓ 检测到 VSCode
) else (
    echo ℹ 未检测到 VSCode
)

echo.
echo [检查5] 测试运行 WinMerge...
echo.
choice /C YN /M "是否启动 WinMerge 进行测试"
if errorlevel 2 goto :skip_test

echo.
echo 正在启动 WinMerge...
start "" "%WINMERGE_EXE%"
timeout /t 2 >nul

echo.
echo 如果 WinMerge 成功启动，说明配置正确！
echo 你可以关闭 WinMerge 窗口。

:skip_test
echo.
echo ========================================
echo    检查完成！
echo ========================================
echo.
echo 配置状态: 正常
echo.
echo 现在你可以在应用中使用代码比对功能了。
echo.
pause
