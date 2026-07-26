const { createWriteStream } = require('fs');
const { pipeline } = require('stream');
const { promisify } = require('util');
const https = require('https');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const streamPipeline = promisify(pipeline);

const SCRCPY_VERSION = '4.1';
const SCRCPY_URL = `https://github.com/Genymobile/scrcpy/releases/download/v${SCRCPY_VERSION}/scrcpy-win64-v${SCRCPY_VERSION}.zip`;
const DOWNLOAD_PATH = path.join(__dirname, 'scrcpy.zip');
const EXTRACT_PATH = path.join(__dirname, 'resources', 'scrcpy');

console.log('========================================');
console.log('  Downloading scrcpy for WAM');
console.log('========================================');
console.log(`Version: ${SCRCPY_VERSION}`);
console.log(`URL: ${SCRCPY_URL}`);
console.log(`Extract to: ${EXTRACT_PATH}`);
console.log('');

async function downloadFile(url, destination) {
  return new Promise((resolve, reject) => {
    https.get(url, (response) => {
      if (response.statusCode === 302 || response.statusCode === 301) {
        // Handle redirect
        downloadFile(response.headers.location, destination)
          .then(resolve)
          .catch(reject);
        return;
      }

      if (response.statusCode !== 200) {
        reject(new Error(`Failed to download: ${response.statusCode}`));
        return;
      }

      const totalBytes = parseInt(response.headers['content-length'], 10);
      let downloadedBytes = 0;

      response.on('data', (chunk) => {
        downloadedBytes += chunk.length;
        const percent = ((downloadedBytes / totalBytes) * 100).toFixed(1);
        process.stdout.write(`\rDownloading: ${percent}% (${(downloadedBytes / 1024 / 1024).toFixed(2)} MB / ${(totalBytes / 1024 / 1024).toFixed(2)} MB)`);
      });

      const fileStream = createWriteStream(destination);
      streamPipeline(response, fileStream)
        .then(() => {
          console.log('\n✓ Download completed!');
          resolve();
        })
        .catch(reject);
    }).on('error', reject);
  });
}

async function extractZip(zipPath, extractTo) {
  console.log('\nExtracting files...');

  const zip = new AdmZip(zipPath);
  zip.extractAllTo(extractTo, true);

  console.log('✓ Extraction completed!');
}

async function setup() {
  try {
    // Check if already exists
    if (fs.existsSync(EXTRACT_PATH) && fs.readdirSync(EXTRACT_PATH).length > 0) {
      console.log('✓ scrcpy already exists in resources/scrcpy');
      console.log('\nIf you want to re-download, delete the resources/scrcpy directory first.');
      return;
    }

    // Create directories
    if (!fs.existsSync(EXTRACT_PATH)) {
      fs.mkdirSync(EXTRACT_PATH, { recursive: true });
    }

    // Download
    console.log('Downloading scrcpy...');
    await downloadFile(SCRCPY_URL, DOWNLOAD_PATH);

    // Extract
    await extractZip(DOWNLOAD_PATH, EXTRACT_PATH);

    // Cleanup
    console.log('\nCleaning up...');
    fs.unlinkSync(DOWNLOAD_PATH);

    console.log('\n========================================');
    console.log('✓ scrcpy setup completed successfully!');
    console.log('========================================');
    console.log('\nscrcpy has been installed to:');
    console.log(`  ${EXTRACT_PATH}`);
    console.log('\nYou can now build the application with scrcpy bundled.');

  } catch (error) {
    console.error('\n✗ Setup failed:', error.message);

    // Cleanup on error
    if (fs.existsSync(DOWNLOAD_PATH)) {
      fs.unlinkSync(DOWNLOAD_PATH);
    }

    process.exit(1);
  }
}

setup();
