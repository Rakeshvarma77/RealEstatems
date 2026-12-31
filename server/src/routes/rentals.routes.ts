import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { mapRentalPrivate, mapRentalPublic } from '../services/mappers.ts';
import {
  attachOwnerMediaToListing,
  fetchPublicPhotosMap,
} from '../services/listingExtras.ts';
import { runAutomatedVerificationCheck } from '../services/verification.ts';

const router = Router();

const sharingOptions = [
  'single',
  'double',
  'triple',
  'quad_dorm',
  'shared_flat',
] as const;

const createRentalSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().min(10).max(4000),
  city: z.string().trim().min(2).max(100),
  area: z.string().trim().min(2).max(120),
  addressLine: z.string().trim().min(4).max(300),
  nearbyHub: z.string().trim().max(200).nullable().optional(),
  latitude: z.number().finite().min(-90).max(90).nullable().optional(),
  longitude: z.number().finite().min(-180).max(180).nullable().optional(),
  roomCount: z.number().int().min(1).max(50),
  sharingOption: z.enum(sharingOptions),
  rentBasis: z.enum(['per_room', 'per_bed']),
  maxOccupants: z.number().int().min(1).max(50).optional(),
  monthlyRent: z.number().finite().positive(),
  securityDeposit: z.number().finite().min(0).default(0),
  utilitiesMonthly: z.number().finite().min(0).default(0),
  messIncluded: z.boolean().default(false),
  messFeeMonthly: z.number().finite().min(0).default(0),
  genderPreference: z.enum(['boys', 'girls', 'any']).default('any'),
  bachelorAllowed: z.boolean().default(true),
  studentAllowed: z.boolean().default(true),
  furnishedStatus: z
    .enum(['unfurnished', 'semi_furnished', 'fully_furnished'])
    .default('semi_furnished'),
  amenities: z.array(z.string().trim().min(1).max(80)).max(25).default([]),
  documentNumber: z.string().trim().min(4).max(120),
  ownershipProofType: z.string().trim().min(2).max(120),
  ownershipProofRef: z.string().trim().min(3).max(200),
  addressProofRef: z.string().trim().min(3).max(200),
  noBrokerAttestation: z.literal(true),
});

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

router.get('/', async (req, res, next) => {
  try {
    const conditions: string[] = [
      `rl.verification_status = 'approved'`,
      `rl.is_active = TRUE`,
    ];
    const params: unknown[] = [];

    const addParam = (val: unknown): string => {
      params.push(val);
      return `$${params.length}`;
    };

    if (typeof req.query.city === 'string' && req.query.city.trim()) {
      conditions.push(`LOWER(rl.city) = ${addParam(req.query.city.trim().toLowerCase())}`);
    }
    if (typeof req.query.area === 'string' && req.query.area.trim()) {
      conditions.push(
        `LOWER(rl.area) LIKE ${addParam(`%${req.query.area.trim().toLowerCase()}%`)}`,
      );
    }
    if (typeof req.query.sharingOption === 'string' && req.query.sharingOption.trim()) {
      const so = req.query.sharingOption.trim();
      if (sharingOptions.includes(so as (typeof sharingOptions)[number])) {
        conditions.push(`rl.sharing_option = ${addParam(so)}::rental_sharing_option`);
      } else {
        res.json({ items: [], total: 0, page: 1, limit: 20 });
        return;
      }
    }
    if (
      typeof req.query.rentBasis === 'string' &&
      (req.query.rentBasis === 'per_room' || req.query.rentBasis === 'per_bed')
    ) {
      conditions.push(`rl.rent_basis = ${addParam(req.query.rentBasis)}`);
    }
    if (
      typeof req.query.genderPreference === 'string' &&
      ['boys', 'girls', 'any'].includes(req.query.genderPreference)
    ) {
      conditions.push(`rl.gender_preference = ${addParam(req.query.genderPreference)}`);
    }
    if (
      typeof req.query.furnishedStatus === 'string' &&
      ['unfurnished', 'semi_furnished', 'fully_furnished'].includes(req.query.furnishedStatus)
    ) {
      conditions.push(`rl.furnished_status = ${addParam(req.query.furnishedStatus)}`);
    }
    if (req.query.bachelorAllowed === 'true') conditions.push('rl.bachelor_allowed = TRUE');
    if (req.query.studentAllowed === 'true') conditions.push('rl.student_allowed = TRUE');
    if (req.query.messIncluded === 'true') {
      conditions.push('rl.mess_included = TRUE');
    } else if (req.query.messIncluded === 'false') {
      conditions.push('rl.mess_included = FALSE');
    }

    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const like = `%${req.query.q.trim().toLowerCase()}%`;
      const p = addParam(like);
      conditions.push(
        `(LOWER(rl.title) LIKE ${p} OR LOWER(rl.description) LIKE ${p} OR LOWER(rl.city) LIKE ${p} OR LOWER(rl.area) LIKE ${p} OR LOWER(COALESCE(rl.nearby_hub, '')) LIKE ${p})`,
      );
    }

    const parseNum = (v: unknown): number | null => {
      if (typeof v !== 'string' || v.trim() === '') return null;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };

    const rawRooms = req.query.minRooms ?? req.query.roomCount;
    if (typeof rawRooms === 'string' && rawRooms.trim() !== '') {
      const parsedRooms = Number(rawRooms);
      if (!Number.isFinite(parsedRooms) || parsedRooms < 1) {
        res.json({ items: [], total: 0, page: 1, limit: 20 });
        return;
      }
      conditions.push(`rl.room_count >= ${addParam(parsedRooms)}`);
    }
    const minBudget = parseNum(req.query.minBudget);
    const maxBudget = parseNum(req.query.maxBudget ?? req.query.maxRent);

    if (minBudget !== null) conditions.push(`rl.monthly_rent >= ${addParam(minBudget)}`);
    if (maxBudget !== null) conditions.push(`rl.monthly_rent <= ${addParam(maxBudget)}`);

    const sortMap: Record<string, string> = {
      newest: 'rl.verified_at DESC NULLS LAST, rl.created_at DESC',
      rent_asc: 'rl.monthly_rent ASC, rl.created_at DESC',
      rent_desc: 'rl.monthly_rent DESC, rl.created_at DESC',
    };
    const sortKey = typeof req.query.sort === 'string' ? req.query.sort : 'newest';
    const orderBy = sortMap[sortKey] ?? sortMap.newest;

    const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1);
    const limit = Math.min(
      100,
      Math.max(1, Number.parseInt(String(req.query.limit ?? '20'), 10) || 20),
    );
    const offset = (page - 1) * limit;

    const where = `WHERE ${conditions.join(' AND ')}`;
    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM rental_listings rl ${where}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);

    const limitParam = addParam(limit);
    const offsetParam = addParam(offset);
    const rowsRes = await query(
      `SELECT rl.*, u.full_name AS owner_name, u.city AS owner_city
       FROM rental_listings rl
       JOIN users u ON u.id = rl.owner_id
       ${where}
       ORDER BY ${orderBy}
       LIMIT ${limitParam} OFFSET ${offsetParam}`,
      params,
    );

    const photosMap = await fetchPublicPhotosMap(
      'rental',
      rowsRes.rows.map((r) => String(r.id)),
    );
    res.json({
      items: rowsRes.rows.map((r) => {
        const id = String(r.id);
        return {
          ...mapRentalPublic(r),
          photos: photosMap.get(id) ?? [],
        };
      }),
      total,
      page,
      limit,
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!isUuid(id)) {
      res.status(404).json({ error: 'Rental listing not found.' });
      return;
    }
    const rowRes = await query(
      `SELECT rl.*, u.full_name AS owner_name, u.city AS owner_city
       FROM rental_listings rl
       JOIN users u ON u.id = rl.owner_id
       WHERE rl.id = $1 AND rl.verification_status = 'approved' AND rl.is_active = TRUE`,
      [id],
    );
    const row = rowRes.rows[0];
    if (!row) {
      res.status(404).json({ error: 'Rental listing not found.' });
      return;
    }
    const photosMap = await fetchPublicPhotosMap('rental', [id]);
    res.json({
      rental: {
        ...mapRentalPublic(row),
        photos: photosMap.get(id) ?? [],
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireAuth, requireRole('owner'), async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const parsed = createRentalSchema.safeParse({
      ...body,
      roomCount: body.roomCount !== undefined ? Number(body.roomCount) : undefined,
      maxOccupants:
        body.maxOccupants !== undefined ? Number(body.maxOccupants) : undefined,
      monthlyRent:
        body.monthlyRent !== undefined ? Number(body.monthlyRent) : undefined,
      securityDeposit:
        body.securityDeposit !== undefined ? Number(body.securityDeposit) : 0,
      utilitiesMonthly:
        body.utilitiesMonthly !== undefined ? Number(body.utilitiesMonthly) : 0,
      messFeeMonthly:
        body.messFeeMonthly !== undefined ? Number(body.messFeeMonthly) : 0,
      latitude:
        body.latitude === undefined || body.latitude === null || body.latitude === ''
          ? null
          : Number(body.latitude),
      longitude:
        body.longitude === undefined || body.longitude === null || body.longitude === ''
          ? null
          : Number(body.longitude),
    });
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid rental listing submission.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const d = parsed.data;
    const maxOccupants = d.maxOccupants ?? Math.max(1, d.roomCount);

    // Anti-fake gate: ALWAYS force verification_status = 'pending' regardless of client payload.
    const inserted = await query(
      `INSERT INTO rental_listings (
         owner_id, title, description, city, area, address_line, nearby_hub,
         latitude, longitude, room_count, sharing_option, rent_basis, max_occupants,
         monthly_rent, security_deposit, utilities_monthly, mess_included, mess_fee_monthly,
         gender_preference, bachelor_allowed, student_allowed, furnished_status, amenities,
         document_number, ownership_proof_type, ownership_proof_ref, address_proof_ref,
         no_broker_attestation, verification_status, verified_by, verified_at,
         rejection_reason, admin_notes, is_active
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11::rental_sharing_option, $12, $13,
         $14, $15, $16, $17, $18,
         $19, $20, $21, $22, $23,
         $24, $25, $26, $27,
         TRUE, 'pending', NULL, NULL,
         NULL, NULL, TRUE
       )
       RETURNING *`,
      [
        req.user!.id,
        d.title,
        d.description,
        d.city,
        d.area,
        d.addressLine,
        d.nearbyHub ?? null,
        d.latitude ?? null,
        d.longitude ?? null,
        d.roomCount,
        d.sharingOption,
        d.rentBasis,
        maxOccupants,
        d.monthlyRent,
        d.securityDeposit,
        d.utilitiesMonthly,
        d.messIncluded,
        d.messIncluded ? 0 : d.messFeeMonthly,
        d.genderPreference,
        d.bachelorAllowed,
        d.studentAllowed,
        d.furnishedStatus,
        d.amenities,
        d.documentNumber,
        d.ownershipProofType,
        d.ownershipProofRef,
        d.addressProofRef,
      ],
    );

    const rentalId = String(inserted.rows[0].id);
    const mediaIds = Array.isArray(body.mediaIds)
      ? body.mediaIds.filter((v): v is string => typeof v === 'string')
      : [];
    const attachedMedia = await attachOwnerMediaToListing({
      mediaIds,
      ownerId: req.user!.id,
      listingKind: 'rental',
      listingId: rentalId,
    });
    const latestVerification = await runAutomatedVerificationCheck({
      listingKind: 'rental',
      listingId: rentalId,
      ownerId: req.user!.id,
      documentNumber: d.documentNumber,
      ownershipProofRef: d.ownershipProofRef,
      addressProofRef: d.addressProofRef,
      noBrokerAttestation: true,
      city: d.city,
    });

    const rental = {
      ...mapRentalPrivate({
        ...inserted.rows[0],
        owner_name: req.user!.fullName,
        owner_city: req.user!.city,
      }),
      media: attachedMedia,
      autoVerification: latestVerification,
    };
    res.status(201).json({ rental });
  } catch (err) {
    next(err);
  }
});

export default router;
