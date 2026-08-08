import sharp from 'sharp';

const imagePath = 'D:\\Download\\ChatGPT Image 2026年8月8日 15_04_48.png';

async function removeWhiteBackground() {
  try {
    // 读取图片
    const image = sharp(imagePath);
    const metadata = await image.metadata();

    console.log('正在处理图片...');
    console.log('图片尺寸:', metadata.width, 'x', metadata.height);

    // 使用 sharp 的 threshold 和 removeAlpha 功能
    // 先转换为原始像素数据
    const { data, info } = await image
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    // 处理每个像素
    const pixelArray = new Uint8Array(data);
    const whiteThreshold = 240;

    for (let i = 0; i < pixelArray.length; i += 4) {
      const r = pixelArray[i];
      const g = pixelArray[i + 1];
      const b = pixelArray[i + 2];

      // 如果像素接近白色，设为透明
      if (r > whiteThreshold && g > whiteThreshold && b > whiteThreshold) {
        pixelArray[i + 3] = 0; // 设置 alpha 为 0（透明）
      }
    }

    // 保存处理后的图片
    await sharp(pixelArray, {
      raw: {
        width: info.width,
        height: info.height,
        channels: 4
      }
    })
    .png()
    .toFile(imagePath);

    console.log('✓ 图片处理完成！白色背景已替换为透明色');
    console.log('保存路径:', imagePath);
  } catch (error) {
    console.error('处理图片时出错:', error);
    process.exit(1);
  }
}

removeWhiteBackground();
