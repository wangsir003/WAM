import pngToIco from 'png-to-ico';
import fs from 'fs';

async function convertIcon() {
  try {
    console.log('正在转换 PNG 到 ICO 格式...');

    const buf = await pngToIco('build/icon.png');

    fs.writeFileSync('build/icon.ico', buf);

    console.log('✓ 图标转换完成！');
    console.log('  - build/icon.png ✓');
    console.log('  - build/icon.ico ✓');
    console.log('  - src/assets/icon.png ✓');
  } catch (error) {
    console.error('转换图标时出错:', error);
    process.exit(1);
  }
}

convertIcon();
