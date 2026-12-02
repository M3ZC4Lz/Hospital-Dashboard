import { existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

/** ตัดสินใจว่าจะส่งไฟล์ใดสำหรับ path ที่ไม่ใช่ /api — คืน null เมื่อไม่มีไฟล์ build */
export function resolveStatic(distDir, pathname) {
  const root = resolve(distDir);
  if (!existsSync(root)) return null;

  let rel;
  try {
    rel = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, '');
  } catch {
    return { status: 400, file: null };
  }
  const target = resolve(join(root, rel));
  if (target !== root && !target.startsWith(root + sep)) return { status: 403, file: null };

  const hasExtension = extname(rel) !== '';
  const file = target === root || !hasExtension ? join(root, 'index.html') : target;
  if (!existsSync(file) || !statSync(file).isFile()) {
    // SPA fallback: เส้นทางที่ไม่มีนามสกุลให้ index.html
    const fallback = join(root, 'index.html');
    if (!hasExtension && existsSync(fallback)) {
      return { status: 200, file: fallback, type: TYPES['.html'], cache: 'no-cache' };
    }
    return { status: 404, file: null };
  }
  const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
  const immutable = rel.startsWith(`assets${sep}`) || rel.startsWith('assets/');
  return { status: 200, file, type, cache: immutable ? 'public, max-age=31536000, immutable' : 'no-cache' };
}
