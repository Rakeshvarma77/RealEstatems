import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import type { ListingMediaItem, ListingMediaType, StorageProvider } from '../../../shared/types.ts';
import { query } from '../db/pool.ts';
import { optionalAuth, requireAuth, requireRole } from '../middleware/auth.ts';
import {
  deleteMediaFile,
  MAX_PROOF_BYTES,
  readMediaFile,
  storeMediaFile,
  validateUploadFile,
} from '../services/storage.ts';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PROOF_BYTES,
    files: 1,
  },
});

const VALID_MEDIA_TYPES = new Set<ListingMediaType>([
  'photo',
  'ownership_proof',
  'address_proof',
]);

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function mapMediaRow(row: Record<string, unknown>): ListingMediaItem {
  const id = String(row.id);
  return {
    id,
    listingKind: row.listing_kind ? (String(row.listing_kind) as 'sale' | 'rental') : null,
    listingId: row.listing_id ? String(row.listing_id) : null,
    ownerId: String(row.owner_id),
    mediaType: String(row.media_type) as ListingMediaType,
    storageProvider: String(row.storage_provider) as StorageProvider,
    bucket: String(row.bucket),
    objectPath: String(row.object_path),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes),
    originalName: String(row.original_name),
    url: `/api/media/${id}`,
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

router.post(
  '/upload',
  requireAuth,
  requireRole('owner', 'admin'),
  (req: Request, res: Response, next) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        const msg =
          (err as { code?: string })?.code === 'LIMIT_FILE_SIZE'
            ? 'File exceeds maximum allowed size (10 MB).'
            : err instanceof Error
              ? err.message
              : 'Invalid file upload.';
        res.status(400).json({ error: msg });
        return;
      }
      next();
    });
  },
  async (req: Request, res: Response, next) => {
    try {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please select a file to upload.' });
        return;
      }

      const rawType = String(
        (req.body as { mediaType?: string } | undefined)?.mediaType ?? '',
      ).trim() as ListingMediaType;
      if (!VALID_MEDIA_TYPES.has(rawType)) {
        res.status(400).json({
          error: 'mediaType must be photo, ownership_proof, or address_proof.',
        });
        return;
      }

      const validation = validateUploadFile(rawType, file.mimetype, file.buffer);
      if (!validation.ok) {
        res.status(400).json({ error: validation.error });
        return;
      }

      const stored = await storeMediaFile({
        mediaType: rawType,
        ownerId: req.user!.id,
        buffer: file.buffer,
        mimeType: validation.mimeType,
        ext: validation.ext,
      });

      const safeOriginalName = (file.originalname || `upload.${validation.ext}`)
        .replace(/[^\w.\- ]+/g, '_')
        .slice(0, 180);

      const inserted = await query(
        `INSERT INTO listing_media (
           owner_id, media_type, storage_provider, bucket, object_path,
           mime_type, size_bytes, original_name
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING *`,
        [
          req.user!.id,
          rawType,
          stored.storageProvider,
          stored.bucket,
          stored.objectPath,
          validation.mimeType,
          file.buffer.length,
          safeOriginalName,
        ],
      );

      res.status(201).json({ media: mapMediaRow(inserted.rows[0]) });
    } catch (err) {
      next(err);
    }
  },
);

router.get('/:id', optionalAuth, async (req: Request, res: Response, next) => {
  try {
    const id = req.params.id;
    if (!isUuid(id)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const found = await query('SELECT * FROM listing_media WHERE id = $1', [id]);
    const row = found.rows[0];
    if (!row) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const mediaType = String(row.media_type) as ListingMediaType;
    const ownerId = String(row.owner_id);
    const isOwner = req.user?.id === ownerId;
    const isAdmin = req.user?.role === 'admin';

    // Private verification proof documents: strictly owner or admin only
    if (mediaType === 'ownership_proof' || mediaType === 'address_proof') {
      if (!req.user) {
        res.status(401).json({ error: 'Authentication required to view verification proofs.' });
        return;
      }
      if (!isOwner && !isAdmin) {
        res.status(403).json({ error: 'You do not have permission to view this document.' });
        return;
      }
    } else if (!isOwner && !isAdmin) {
      // Listing photos are only public once the attached listing is approved & active
      if (!row.listing_kind || !row.listing_id) {
        res.status(403).json({ error: 'Draft photo is not publicly visible.' });
        return;
      }
      const table = row.listing_kind === 'sale' ? 'property_sales' : 'rental_listings';
      const statusRes = await query<{ verification_status: string; is_active: boolean }>(
        `SELECT verification_status, is_active FROM ${table} WHERE id = $1`,
        [row.listing_id],
      );
      const listing = statusRes.rows[0];
      if (!listing || listing.verification_status !== 'approved' || !listing.is_active) {
        res.status(404).json({ error: 'Listing photo is not available.' });
        return;
      }
    }

    const bytes = await readMediaFile({
      storageProvider: String(row.storage_provider) as StorageProvider,
      bucket: String(row.bucket),
      objectPath: String(row.object_path),
    });
    if (!bytes) {
      res.status(404).json({ error: 'Stored file could not be retrieved.' });
      return;
    }

    res.setHeader('Content-Type', String(row.mime_type));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${String(row.original_name).replace(/"/g, '')}"`,
    );
    res.setHeader(
      'Cache-Control',
      mediaType === 'photo' ? 'public, max-age=300' : 'private, no-store',
    );
    res.send(bytes);
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireAuth, async (req: Request, res: Response, next) => {
  try {
    const id = req.params.id;
    if (!isUuid(id)) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const found = await query('SELECT * FROM listing_media WHERE id = $1', [id]);
    const row = found.rows[0];
    if (!row) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    if (String(row.owner_id) !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'You can only delete your own uploads.' });
      return;
    }

    await query('DELETE FROM listing_media WHERE id = $1', [id]);
    await deleteMediaFile({
      storageProvider: String(row.storage_provider) as StorageProvider,
      bucket: String(row.bucket),
      objectPath: String(row.object_path),
    });
    res.json({ ok: true, id });
  } catch (err) {
    next(err);
  }
});

export default router;
