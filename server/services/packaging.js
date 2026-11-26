import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../db.js';
import { notFound } from '../http.js';

export const UPLOADS = path.join(DATA_DIR, 'uploads');

// Confere o tipo real pelo conteúdo (não pela extensão enviada).
export function sniffImage(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG') return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export function servePackaging(db, productId) {
  const p = db.prepare('SELECT packaging_image FROM products WHERE id = ?').get(Number(productId));
  if (!p || !p.packaging_image) throw notFound('Sem imagem de embalagem.');
  const file = path.join(UPLOADS, path.basename(p.packaging_image));
  if (!fs.existsSync(file)) throw notFound('Imagem não encontrada.');
  const ext = path.extname(file).slice(1);
  return { __raw: true, body: fs.readFileSync(file), contentType: ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, headers: { 'Cache-Control': 'private, max-age=300' } };
}
