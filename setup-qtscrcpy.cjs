/**
 * QtScrcpy 自动下载和安装脚本
 * 用于在安装或构建时自动下� QtScrcpy
 */

const https = require('https');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

// QtScrcpy 下载信息
const QTSCRCPY_VERSION = '3.3.3';
const QTSCRCPY_URL = `https://github.com/barry-ran/QtScrcpy/releases/download/v${QTSCRCPY_VERSION}/QtScrcpy-win-x64-v${QTSCRCPY_VERSION}.zip`;
const RESOURCES_DIR = path.join(__dirname, 'resources');
const QTSCRCPY_DIR = path.join(RESOURCES_DIR, 'qtscrcpy');
const DOWNLOAD_FILE = path.join(RESOURCES_DIR, 'qtscrcpy.zip');

console.log('========================================');
console.log('QtScrcpy 安装工具');
console.log('========================================\n');

// 确保 resources 目录存在
if (!fs.existsSync(RESOURCES_DIR)) {
  fs.mkdirSync(RESOURCES_DIR, { recursive: true });
  console.log('✓ 创建 resources 目录');
}

// 检查是否已安装
if (fs.existsSync(QTSCRCPY_DIR) && fs.existsSync(path.join(QTSCRCPY_DIR, 'QtScrcpy.exe'))) {
  console.log('✓ QtScrcpy 已安装');
  console.log('  路径:', QTSCRCPY_DIR);
  console.log('\n如需重新安装，请删除 resources/qtscrcpy 目录后重新运行。\n');
  process.exit(0);
}

console.log('正在下载 QtScrcpy...');
console.log('版本:', QTSCRCPY_VERSION);
console.log('URL:', QTSCRCPY_URL);
console.log('');

/**
 * 下载文件
 */
function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    let receivedBytes = 0;
    let totalBytes = 0;

    const request = https.get(url, (response) => {
      // 处理重定向
      if (response.statusCode === 302 || response.statusCode === 301) {
        file.close();
        fs.unlinkSync(dest);
        console.log('处理重定向...');
        return downloadFile(response.headers.location, dest).then(resolve).catch(reject);
      }

      if (response.statusCode !== 200) {
        file.close();
        fs.unlinkSync(dest);
        reject(new Error(`下载失败，HTTP 状态码: ${response.statusCode}`));
        return;
      }

      totalBytes = parseInt(response.headers['content-length'], 10);
      console.log(`文件大小: ${(totalBytes / 1024 / 1024).toFixed(2)} MB\n`);

      response.on('data', (chunk) => {
        receivedBytes += chunk.length;
        const progress = ((receivedBytes / totalBytes) * 100).toFixed(1);
        const downloaded = (receivedBytes / 1024 / 1024).toFixed(2);
        const total = (totalBytes / 1024 / 1024).toFixed(2);

        process.stdout.write(`\r下载进度: ${progress}% (${downloaded}/${total} MB)`);
      });

      response.pipe(file);

      file.on('finish', () => {
        file.close();
        console.log('\n✓ 下载完成\n');
        resolve();
      });
    });

    request.on('error', (err) => {
      file.close();
      fs.unlinkSync(dest);
      reject(err);
    });

    file.on('error', (err) => {
      file.close();
      fs.unlinkSync(dest);
      reject(err);
    });
  });
}

/**
 * 解压文件
 */
function extractZip(zipPath, extractTo) {
  return new Promise((resolve, reject) => {
    try {
      console.log('正在解压...');
      const zip = new AdmZip(zipPath);
      zip.extractAllTo(extractTo, true);
      console.log('✓ 解压完成\n');
      resolve();
    } catch (error) {
      reject(error);
    }
  });
}

/**
 * 主函数
 */
async function main() {
  try {
    // 下载 QtScrcpy
    await downloadFile(QTSCRCPY_URL, DOWNLOAD_FILE);

    // 解压
    await extractZip(DOWNLOAD_FILE, RESOURCES_DIR);

    // 重命名解压后的目录（如果需要）
    const extractedDir = path.join(RESOURCES_DIR, `QtScrcpy-win-x64-v${QTSCRCPY_VERSION}`);
    if (fs.existsSync(extractedDir)) {
      if (fs.existsSync(QTSCRCPY_DIR)) {
        // 删除旧的目录
        fs.rmSync(QTSCRCPY_DIR, { recursive: true, force: true });
      }
      fs.renameSync(extractedDir, QTSCRCPY_DIR);
      console.log('✓ 目录重命名完成');
    }

    // 验证安装
    const qtscrcpyExe = path.join(QTSCRCPY_DIR, 'QtScrcpy.exe');
    if (fs.existsSync(qtscrcpyExe)) {
      console.log('✓ QtScrcpy 安装成功');
      console.log('  路径:', QTSCRCPY_DIR);
    } else {
      throw new Error('安装验证失败：找不到 QtScrcpy.exe');
    }

    // 清理下载的 ZIP 文件
    if (fs.existsSync(DOWNLOAD_FILE)) {
      fs.unlinkSync(DOWNLOAD_FILE);
      console.log('✓ 清理临时文件\n');
    }

    console.log('========================================');
    console.log('✓ QtScrcpy 安装完成！');
    console.log('========================================\n');

  } catch (error) {
    console.error('\n✗ 安装失败:', error.message);
    console.error('\n手动安装步骤：');
    console.error('1. 访问 https://github.com/barry-ran/QtScrcpy/releases');
    console.error(`2. 下载 QtScrcpy-win-x64-v${QTSCRCPY_VERSION}.zip`);
    console.error('3. 解压到 resources/qtscrcpy 目录\n');
    process.exit(1);
  }
}

main();
