import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const S3_HOST = 'storage.yandexcloud.net';
const S3_REGION = 'ru-central1';
const S3_SERVICE = 's3';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function getContentType(relativeKey) {
  const ext = path.extname(relativeKey).toLowerCase();
  return MIME_TYPES[ext] || 'application/octet-stream';
}

function getCacheControl(relativeKey) {
  if (relativeKey.startsWith('assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  if (
    relativeKey === 'index.html' ||
    relativeKey === 'sw.js' ||
    relativeKey === 'push-sw.js' ||
    relativeKey === 'registerSW.js' ||
    relativeKey === 'manifest.json' ||
    relativeKey.startsWith('workbox-')
  ) {
    return 'no-cache, no-store, must-revalidate';
  }
  return 'public, max-age=3600';
}

function walkDir(rootDir, currentDir = rootDir) {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkDir(rootDir, fullPath));
    } else if (entry.isFile()) {
      const lower = entry.name.toLowerCase();
      if (lower.endsWith('.map') || lower.endsWith('.log')) continue;
      const relativeKey = path.relative(rootDir, fullPath).split(path.sep).join('/');
      files.push({ fullPath, relativeKey });
    }
  }
  return files;
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function formatAmzDates(date = new Date()) {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function encodeObjectKey(key) {
  return key
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function signS3Put({ bucket, key, contentType, cacheControl, body, accessKeyId, secretAccessKey }) {
  const { amzDate, dateStamp } = formatAmzDates();
  const payloadHash = sha256Hex(body);
  const canonicalUri = `/${encodeURIComponent(bucket)}/${encodeObjectKey(key)}`;

  const canonicalHeaders =
    `cache-control:${cacheControl}\n` +
    `content-type:${contentType}\n` +
    `host:${S3_HOST}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;

  const signedHeaders = 'cache-control;content-type;host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = [
    'PUT',
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${S3_REGION}/${S3_SERVICE}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, S3_REGION);
  const kService = hmacSha256(kRegion, S3_SERVICE);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: `https://${S3_HOST}${canonicalUri}`,
    headers: {
      'Cache-Control': cacheControl,
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
  };
}

async function uploadFile(file, config) {
  const body = fs.readFileSync(file.fullPath);
  const contentType = getContentType(file.relativeKey);
  const cacheControl = getCacheControl(file.relativeKey);

  const signed = signS3Put({
    bucket: config.bucket,
    key: file.relativeKey,
    contentType,
    cacheControl,
    body,
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
  });

  const response = await fetch(signed.url, {
    method: 'PUT',
    headers: signed.headers,
    body,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(
      `Ошибка загрузки ${file.relativeKey} (${response.status}): ${errText.slice(0, 200)}`
    );
  }
  return { key: file.relativeKey, contentType, bytes: body.length };
}

async function main() {
  const isOptional = process.argv.includes('--optional');
  const accessKeyId = process.env.YC_S3_ACCESS_KEY_ID?.trim() ?? '';
  const secretAccessKey = process.env.YC_S3_SECRET_ACCESS_KEY?.trim() ?? '';
  const bucket = process.env.YC_S3_BUCKET?.trim() ?? '';
  const distDir = path.resolve(process.cwd(), process.env.YC_S3_DIST_DIR?.trim() || 'dist');

  if (!accessKeyId || !secretAccessKey || !bucket) {
    const msg =
      'Переменные YC_S3_ACCESS_KEY_ID, YC_S3_SECRET_ACCESS_KEY или YC_S3_BUCKET не заданы.';
    if (isOptional) {
      console.log(`[yandex-s3] Пропуск загрузки: ${msg}`);
      process.exit(0);
    }
    console.error(`[yandex-s3] Ошибка: ${msg}`);
    process.exit(1);
  }

  if (!fs.existsSync(distDir)) {
    console.error(`[yandex-s3] Каталог сборки не найден: ${distDir}`);
    process.exit(1);
  }

  const files = walkDir(distDir);
  if (files.length === 0) {
    console.error(`[yandex-s3] В каталоге ${distDir} нет файлов для загрузки.`);
    process.exit(1);
  }

  // Upload hashed assets first, then index.html / sw.js so clients never see stale manifest references.
  files.sort((a, b) => {
    const isLate = (k) => k === 'index.html' || k === 'sw.js' || k === 'push-sw.js';
    const aLate = isLate(a.relativeKey) ? 1 : 0;
    const bLate = isLate(b.relativeKey) ? 1 : 0;
    return aLate - bLate;
  });

  console.log(`[yandex-s3] Загрузка ${files.length} файлов в бакет "${bucket}"...`);

  const concurrency = 4;
  let index = 0;
  let uploadedCount = 0;

  async function worker() {
    while (index < files.length) {
      const current = files[index++];
      const res = await uploadFile(current, { accessKeyId, secretAccessKey, bucket });
      uploadedCount += 1;
      console.log(`  [${uploadedCount}/${files.length}] ${res.key} (${res.contentType}, ${res.bytes} B)`);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, () => worker()));
  console.log(`[yandex-s3] Готово: загружено ${uploadedCount} файлов.`);
}

main().catch((err) => {
  console.error('[yandex-s3] Сбой загрузки:', err instanceof Error ? err.message : err);
  process.exit(1);
});
