import { randomBytes } from 'node:crypto';
import { prisma } from '../../lib/prisma.js';
import type { StorageProvider, StoredFile } from './StorageProvider.js';

const NAME = /^\/uploads\/([a-f0-9]{32}\.(?:jpg|png|webp))$/;
export const MIME: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Images stored in PostgreSQL – survive redeploys (the server disk does not). */
export class DatabaseStorageProvider implements StorageProvider {
  async save(buffer: Buffer, extension: 'jpg' | 'png' | 'webp'): Promise<StoredFile> {
    // Never use the client-supplied filename: random name + validated extension only.
    const id = `${randomBytes(16).toString('hex')}.${extension}`;
    await prisma.storedImage.create({ data: { id, mime: MIME[extension]!, data: new Uint8Array(buffer), size: buffer.length } });
    return { url: `/uploads/${id}` };
  }

  async exists(url: string): Promise<boolean> {
    const m = NAME.exec(url);
    if (!m) return false;
    return (await prisma.storedImage.count({ where: { id: m[1] } })) > 0;
  }

  read(name: string) {
    if (!/^[a-f0-9]{32}\.(?:jpg|png|webp)$/.test(name)) return Promise.resolve(null);
    return prisma.storedImage.findUnique({ where: { id: name }, select: { mime: true, data: true } });
  }
}
