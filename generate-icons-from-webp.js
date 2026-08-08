import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import fs from 'fs';
import path from 'path';

// 源webp图标路径
const sourceWebp = 'D:\\AWorkProject\\robot\\abbp-app-bridge\\app\\src\\main\\res\\mipmap-hdpi\\icon-BGS40L3i.webp';

async function generateAllIcons() {
  try {
    console.log('开始从 WebP 生成所有图标...\n');

    // 验证源文件存在
    if (!fs.existsSync(sourceWebp)) {
      console.error('错误：找不到源 WebP 文件:', sourceWebp);
      process.exit(1);
    }

    // 0. 先生成一个完整尺寸的PNG作为主图标
    console.log('1. 生成主PNG图标 (512x512)...');
    const mainIconPath = 'build/icon.png';
    await sharp(sourceWebp)
      .resize(512, 512, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      })
      .png()
      .toFile(mainIconPath);
    console.log('   ✓ build/icon.png (512x512)');

    // 复制到 src/assets
    fs.copyFileSync(mainIconPath, 'src/assets/icon.png');
    console.log('   ✓ src/assets/icon.png (512x512)\n');

    // 1. 生成不同尺寸的 PNG（用于 ICO 转换）
    console.log('2. 生成多尺寸图标用于ICO...');
    const sizes = [16, 32, 48, 64, 128, 256];
    const pngFiles = [];

    for (const size of sizes) {
      const outputPath = `build/icon-${size}.png`;
      await sharp(sourceWebp)
        .resize(size, size, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .png()
        .toFile(outputPath);
      pngFiles.push(outputPath);
      console.log(`   ✓ ${size}x${size}`);
    }

    // 2. 转换为 ICO（包含多个尺寸）
    console.log('\n3. 生成 Windows ICO 文件...');
    const buf = await pngToIco(pngFiles);
    fs.writeFileSync('build/icon.ico', buf);
    console.log('   ✓ build/icon.ico (多尺寸)\n');

    // 3. 清理临时文件
    console.log('4. 清理临时文件...');
    for (const file of pngFiles) {
      fs.unlinkSync(file);
    }
    console.log('   ✓ 已清理\n');

    console.log('=================================');
    console.log('✓ 图标生成完成！');
    console.log('=================================');
    console.log('\n生成的文件：');
    console.log('  - build/icon.png (512x512 PNG)');
    console.log('  - build/icon.ico (多尺寸 ICO)');
    console.log('  - src/assets/icon.png (512x512 PNG)');
    console.log('\n格式说明：');
    console.log('  ✗ Electron .ico 文件不支持 WebP');
    console.log('  ✗ Electron Builder 配置不支持 WebP');
    console.log('  ✓ Vue 组件中可以使用 WebP（但为统一使用了 PNG）');
    console.log('\n下一步操作：');
    console.log('1. 如果应用正在运行，请重启应用');
    console.log('2. 运行 npm run electron:build 重新打包');
    console.log('3. 删除旧的桌面快捷方式，重新创建');
    console.log('4. 或者运行以下命令刷新图标缓存：');
    console.log('   ie4uinit.exe -show\n');

  } catch (error) {
    console.error('生成图标时出错:', error);
    process.exit(1);
  }
}

generateAllIcons();
