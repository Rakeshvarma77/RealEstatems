import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ListingMediaType, StorageProvider } from '../../../shared/types.ts';
import { env } from '../config/env.ts';
import { getSupabaseAdminClient, isSupabaseConfigured } from './supabase.ts';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_PROOF_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_PHOTO_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_PROOF_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export function detectFileMimeFromBytes(buffer: Buffer): string | null {
  if (buffer.length >= 4) {
    // PDF: %PDF
    if (
      buffer[0] === 0x25 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x44 &&
      buffer[3] === 0x46
    ) {
      return 'application/pdf';
    }
    // PNG: 89 50 4E 47
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return 'image/png';
    }
  }
  // JPEG: FF D8 FF
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function validateUploadFile(
  mediaType: ListingMediaType,
  claimedMime: string,
  buffer: Buffer,
): { ok: true; mimeType: string; ext: string } | { ok: false; error: string } {
  if (!buffer || buffer.length === 0) {
    return { ok: false, error: 'Uploaded file is empty.' };
  }
  const maxBytes = mediaType === 'photo' ? MAX_PHOTO_BYTES : MAX_PROOF_BYTES;
  if (buffer.length > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return { ok: false, error: `File exceeds maximum allowed size (${maxMb} MB).` };
  }

  const detectedMime = detectFileMimeFromBytes(buffer);
  const normalizedClaimed = claimedMime.trim().toLowerCase();
  if (!detectedMime) {
    return {
      ok: false,
      error:
        mediaType === 'photo'
          ? 'Invalid image file. Upload a real JPG, PNG, or WEBP image.'
          : 'Invalid proof file. Upload a real PDF, JPG, or PNG document.',
    };
  }
  if (normalizedClaimed && normalizedClaimed !== detectedMime) {
    return {
      ok: false,
      error: 'File content does not match the declared file type.',
    };
  }

  const allowed = mediaType === 'photo' ? ALLOWED_PHOTO_MIMES : ALLOWED_PROOF_MIMES;
  if (!allowed.has(detectedMime)) {
    return {
      ok: false,
      error:
        mediaType === 'photo'
          ? 'Only JPG, PNG, and WEBP images are allowed for listing photos.'
          : 'Only PDF, JPG, and PNG files are allowed for verification proofs.',
    };
  }

  return {
    ok: true,
    mimeType: detectedMime,
    ext: MIME_TO_EXT[detectedMime] ?? 'bin',
  };
}

function sanitizeLocalPath(objectPath: string): string {
  const resolved = path.resolve(env.localUploadDir, objectPath);
  const base = path.resolve(env.localUploadDir);
  if (!resolved.startsWith(base + path.sep)) {
    throw new Error('Invalid storage object path.');
  }
  return resolved;
}

export async function storeMediaFile(params: {
  mediaType: ListingMediaType;
  ownerId: string;
  buffer: Buffer;
  mimeType: string;
  ext: string;
}): Promise<{ storageProvider: StorageProvider; bucket: string; objectPath: string }> {
  const fileName = `${crypto.randomUUID()}.${params.ext}`;
  const objectPath = `${params.mediaType}/${params.ownerId}/${fileName}`;
  const bucket = env.supabaseStorageBucket;

  // Prefer Supabase Storage when live credentials are configured and bucket accepts uploads
  if (isSupabaseConfigured() && env.nodeEnv !== 'test') {
    const client = getSupabaseAdminClient();
    if (client) {
      try {
        const { error } = await client.storage
          .from(bucket)
          .upload(objectPath, params.buffer, {
            contentType: params.mimeType,
            upsert: false,
          });
        if (!error) {
          return { storageProvider: 'supabase', bucket, objectPath };
        }
        console.warn(
          `[DirectEstate Storage] Supabase upload failed (${error.message}); using local fallback.`,
        );
      } catch (err) {
        console.warn(
          '[DirectEstate Storage] Supabase upload error; using local fallback:',
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  const fullPath = sanitizeLocalPath(objectPath);
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, params.buffer);
  return { storageProvider: 'local', bucket: 'local', objectPath };
}

export async function readMediaFile(params: {
  storageProvider: StorageProvider;
  bucket: string;
  objectPath: string;
}): Promise<Buffer | null> {
  if (params.storageProvider === 'supabase') {
    const client = getSupabaseAdminClient();
    if (!client) return null;
    try {
      const { data, error } = await client.storage
        .from(params.bucket)
        .download(params.objectPath);
      if (error || !data) return null;
      return Buffer.from(await data.arrayBuffer());
    } catch {
      return null;
    }
  }

  try {
    const fullPath = sanitizeLocalPath(params.objectPath);
    return await fs.readFile(fullPath);
  } catch {
    return null;
  }
}

export async function deleteMediaFile(params: {
  storageProvider: StorageProvider;
  bucket: string;
  objectPath: string;
}): Promise<void> {
  if (params.storageProvider === 'supabase') {
    const client = getSupabaseAdminClient();
    if (client) {
      await client.storage.from(params.bucket).remove([params.objectPath]).catch(() => {});
    }
    return;
  }
  try {
    const fullPath = sanitizeLocalPath(params.objectPath);
    await fs.unlink(fullPath);
  } catch {
    /* ignore missing file */
  }
}
