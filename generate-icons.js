import sharp from 'sharp';
import pngToIco from 'png-to-ico';
import fs from 'fs';
import path from 'path';

const sourceIcon = 'D:\\Download\\icon-BGS40L3i.png';

async function generateAllIcons() {
  try {
    console.log('开始生成所有图标...\n');

    // 1. 复制原图到 build 和 src/assets
    console.log('1. 复制原始图标...');
    fs.copyFileSync(sourceIcon, 'build/icon.png');
    fs.copyFileSync(sourceIcon, 'src/assets/icon.png');
    console.log('   ✓ build/icon.png');
    console.log('   ✓ src/assets/icon.png\n');

    // 2. 生成不同尺寸的 PNG（用于 ICO 转换）
    console.log('2. 生成多尺寸图标...');
    const sizes = [16, 32, 48, 64, 128, 256];
    const pngFiles = [];

    for (const size of sizes) {
      const outputPath = `build/icon-${size}.png`;
      await sharp(sourceIcon)
        .resize(size, size, {
          fit: 'contain',
          background: { r: 0, g: 0, b: 0, alpha: 0 }
        })
        .png()
        .toFile(outputPath);
      pngFiles.push(outputPath);
      console.log(`   ✓ ${size}x${size}`);
    }

    // 3. 转换为 ICO（包含多个尺寸）
    console.log('\n3. 生成 Windows ICO 文件...');
    const buf = await pngToIco(pngFiles);
    fs.writeFileSync('build/icon.ico', buf);
    console.log('   ✓ build/icon.ico (多尺寸)\n');

    // 4. 清理临时文件
    console.log('4. 清理临时文件...');
    for (const file of pngFiles) {
      fs.unlinkSync(file);
    }
    console.log('   ✓ 已清理\n');

    console.log('=================================');
    console.log('✓ 图标生成完成！');
    console.log('=================================');
    console.log('\n下一步操作：');
    console.log('1. 如果应用正在运行，请重启应用');
    console.log('2. 运行 npm run build:win 重新打包');
    console.log('3. 删除旧的桌面快捷方式，重新创建');
    console.log('4. 或者运行以下命令刷新图标缓存：');
    console.log('   ie4uinit.exe -show\n');

  } catch (error) {
    console.error('生成图标时出错:', error);
    process.exit(1);
  }
}

generateAllIcons();
