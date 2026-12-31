import type {
  ListingKind,
  ListingMediaItem,
  VerificationCheckDetail,
  VerificationCheckResult,
  VerificationCheckStatus,
} from '../../../shared/types.ts';
import { query } from '../db/pool.ts';
import { mapMediaRow } from '../routes/media.routes.ts';

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export async function attachOwnerMediaToListing(params: {
  mediaIds: string[];
  ownerId: string;
  listingKind: ListingKind;
  listingId: string;
}): Promise<ListingMediaItem[]> {
  const validIds = params.mediaIds.filter((id) => typeof id === 'string' && isUuid(id));
  if (validIds.length === 0) return [];

  const updated = await query(
    `UPDATE listing_media
     SET listing_kind = $1::listing_kind, listing_id = $2
     WHERE id = ANY($3::uuid[])
       AND owner_id = $4
       AND listing_id IS NULL
     RETURNING *`,
    [params.listingKind, params.listingId, validIds, params.ownerId],
  );
  return updated.rows.map(mapMediaRow);
}

function mapVerificationRow(row: Record<string, unknown>): VerificationCheckResult {
  return {
    id: String(row.id),
    listingKind: row.listing_kind as ListingKind,
    listingId: String(row.listing_id),
    provider: String(row.provider),
    status: row.status as VerificationCheckStatus,
    score: Number(row.score),
    summary: String(row.summary),
    checks: (row.checks as VerificationCheckDetail[]) ?? [],
    createdAt:
      row.created_at instanceof Date
        ? row.created_at.toISOString()
        : String(row.created_at),
  };
}

export async function fetchPublicPhotosMap(
  listingKind: ListingKind,
  listingIds: string[],
): Promise<Map<string, ListingMediaItem[]>> {
  const photosByListing = new Map<string, ListingMediaItem[]>();
  if (listingIds.length === 0) return photosByListing;

  const photoRes = await query(
    `SELECT * FROM listing_media
     WHERE listing_kind = $1::listing_kind
       AND listing_id = ANY($2::uuid[])
       AND media_type = 'photo'
     ORDER BY created_at ASC`,
    [listingKind, listingIds],
  );
  for (const row of photoRes.rows) {
    const item = mapMediaRow(row);
    if (!item.listingId) continue;
    const list = photosByListing.get(item.listingId) ?? [];
    list.push(item);
    photosByListing.set(item.listingId, list);
  }
  return photosByListing;
}

export async function fetchListingExtrasMap(
  listingKind: ListingKind,
  listingIds: string[],
): Promise<{
  mediaByListing: Map<string, ListingMediaItem[]>;
  verificationByListing: Map<string, VerificationCheckResult>;
}> {
  const mediaByListing = new Map<string, ListingMediaItem[]>();
  const verificationByListing = new Map<string, VerificationCheckResult>();
  if (listingIds.length === 0) {
    return { mediaByListing, verificationByListing };
  }

  const [mediaRes, checkRes] = await Promise.all([
    query(
      `SELECT * FROM listing_media
       WHERE listing_kind = $1::listing_kind AND listing_id = ANY($2::uuid[])
       ORDER BY created_at ASC`,
      [listingKind, listingIds],
    ),
    query(
      `SELECT DISTINCT ON (listing_id) *
       FROM verification_checks
       WHERE listing_kind = $1::listing_kind AND listing_id = ANY($2::uuid[])
       ORDER BY listing_id, created_at DESC`,
      [listingKind, listingIds],
    ),
  ]);

  for (const row of mediaRes.rows) {
    const item = mapMediaRow(row);
    if (!item.listingId) continue;
    const list = mediaByListing.get(item.listingId) ?? [];
    list.push(item);
    mediaByListing.set(item.listingId, list);
  }

  for (const row of checkRes.rows) {
    const rec = mapVerificationRow(row);
    verificationByListing.set(rec.listingId, rec);
  }

  return { mediaByListing, verificationByListing };
}
