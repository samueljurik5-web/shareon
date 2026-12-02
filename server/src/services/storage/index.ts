import path from 'node:path';
import { env } from '../../config/env.js';
import { DatabaseStorageProvider } from './DatabaseStorageProvider.js';
import { LocalStorageProvider } from './LocalStorageProvider.js';
import type { StorageProvider } from './StorageProvider.js';

export const uploadDir = path.resolve(process.cwd(), env.UPLOAD_DIR);

/** Database storage by default (Render's disk is wiped on every deploy); 'local' writes files to UPLOAD_DIR. */
export const dbStorage = new DatabaseStorageProvider();
export const storage: StorageProvider = env.STORAGE_PROVIDER === 'local' ? new LocalStorageProvider(uploadDir) : dbStorage;

export type { StorageProvider };
