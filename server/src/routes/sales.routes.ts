import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import {
  mapReferenceRate,
  mapSalePrivate,
  mapSalePublic,
} from '../services/mappers.ts';
import {
  attachOwnerMediaToListing,
  fetchPublicPhotosMap,
} from '../services/listingExtras.ts';
import { runAutomatedVerificationCheck } from '../services/verification.ts';

const router = Router();

const salePropertyTypes = [
  '1BHK',
  '2BHK',
  '3BHK',
  '4BHK',
  'villa',
  'plot',
  'land',
  'commercial',
] as const;

const createSaleSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().min(10).max(4000),
  city: z.string().trim().min(2).max(100),
  area: z.string().trim().min(2).max(120),
  addressLine: z.string().trim().min(4).max(300),
  latitude: z.number().finite().min(-90).max(90).nullable().optional(),
  longitude: z.number().finite().min(-180).max(180).nullable().optional(),
  propertyType: z.enum(salePropertyTypes),
  propertyCategory: z.enum(['property', 'land']).optional(),
  configuration: z.string().trim().min(1).max(80).optional(),
  sizeSqft: z.number().finite().positive(),
  askingPrice: z.number().finite().positive(),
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
      `ps.verification_status = 'approved'`,
      `ps.is_active = TRUE`,
    ];
    const params: unknown[] = [];

    const addParam = (val: unknown): string => {
      params.push(val);
      return `$${params.length}`;
    };

    if (typeof req.query.city === 'string' && req.query.city.trim()) {
      conditions.push(`LOWER(ps.city) = ${addParam(req.query.city.trim().toLowerCase())}`);
    }
    if (typeof req.query.area === 'string' && req.query.area.trim()) {
      conditions.push(
        `LOWER(ps.area) LIKE ${addParam(`%${req.query.area.trim().toLowerCase()}%`)}`,
      );
    }
    if (typeof req.query.propertyType === 'string' && req.query.propertyType.trim()) {
      const pt = req.query.propertyType.trim();
      if (salePropertyTypes.includes(pt as (typeof salePropertyTypes)[number])) {
        conditions.push(`ps.property_type = ${addParam(pt)}::sale_property_type`);
      } else {
        res.json({ items: [], total: 0, page: 1, limit: 20 });
        return;
      }
    }
    if (
      typeof req.query.propertyCategory === 'string' &&
      (req.query.propertyCategory === 'property' || req.query.propertyCategory === 'land')
    ) {
      conditions.push(`ps.property_category = ${addParam(req.query.propertyCategory)}`);
    }
    if (typeof req.query.configuration === 'string' && req.query.configuration.trim()) {
      conditions.push(
        `LOWER(ps.configuration) LIKE ${addParam(`%${req.query.configuration.trim().toLowerCase()}%`)}`,
      );
    }
    if (typeof req.query.q === 'string' && req.query.q.trim()) {
      const like = `%${req.query.q.trim().toLowerCase()}%`;
      const p = addParam(like);
      conditions.push(
        `(LOWER(ps.title) LIKE ${p} OR LOWER(ps.description) LIKE ${p} OR LOWER(ps.city) LIKE ${p} OR LOWER(ps.area) LIKE ${p} OR LOWER(ps.configuration) LIKE ${p})`,
      );
    }

    const parseNum = (v: unknown): number | null => {
      if (typeof v !== 'string' || v.trim() === '') return null;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };

    const minSize = parseNum(req.query.minSizeSqft);
    const maxSize = parseNum(req.query.maxSizeSqft);
    const minBudget = parseNum(req.query.minBudget);
    const maxBudget = parseNum(req.query.maxBudget);

    if (minSize !== null) conditions.push(`ps.size_sqft >= ${addParam(minSize)}`);
    if (maxSize !== null) conditions.push(`ps.size_sqft <= ${addParam(maxSize)}`);
    if (minBudget !== null) conditions.push(`ps.asking_price >= ${addParam(minBudget)}`);
    if (maxBudget !== null) conditions.push(`ps.asking_price <= ${addParam(maxBudget)}`);

    const sortMap: Record<string, string> = {
      newest: 'ps.verified_at DESC NULLS LAST, ps.created_at DESC',
      price_asc: 'ps.asking_price ASC, ps.created_at DESC',
      price_desc: 'ps.asking_price DESC, ps.created_at DESC',
      ppsf_asc: 'ps.price_per_sqft ASC, ps.created_at DESC',
      size_desc: 'ps.size_sqft DESC, ps.created_at DESC',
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
      `SELECT COUNT(*)::text AS count FROM property_sales ps ${where}`,
      params,
    );
    const total = Number(countRes.rows[0]?.count ?? 0);

    const limitParam = addParam(limit);
    const offsetParam = addParam(offset);
    const [rowsRes, ratesRes] = await Promise.all([
      query(
        `SELECT ps.*, u.full_name AS owner_name, u.city AS owner_city
         FROM property_sales ps
         JOIN users u ON u.id = ps.owner_id
         ${where}
         ORDER BY ${orderBy}
         LIMIT ${limitParam} OFFSET ${offsetParam}`,
        params,
      ),
      query('SELECT * FROM reference_rates'),
    ]);

    const rates = ratesRes.rows.map(mapReferenceRate);
    const photosMap = await fetchPublicPhotosMap(
      'sale',
      rowsRes.rows.map((r) => String(r.id)),
    );
    const items = rowsRes.rows.map((r) => {
      const id = String(r.id);
      return {
        ...mapSalePublic(r, rates),
        photos: photosMap.get(id) ?? [],
      };
    });
    res.json({ items, total, page, limit });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!isUuid(id)) {
      res.status(404).json({ error: 'Sale listing not found.' });
      return;
    }
    const [rowRes, ratesRes] = await Promise.all([
      query(
        `SELECT ps.*, u.full_name AS owner_name, u.city AS owner_city
         FROM property_sales ps
         JOIN users u ON u.id = ps.owner_id
         WHERE ps.id = $1 AND ps.verification_status = 'approved' AND ps.is_active = TRUE`,
        [id],
      ),
      query('SELECT * FROM reference_rates'),
    ]);
    const row = rowRes.rows[0];
    if (!row) {
      res.status(404).json({ error: 'Sale listing not found.' });
      return;
    }
    const rates = ratesRes.rows.map(mapReferenceRate);
    const photosMap = await fetchPublicPhotosMap('sale', [id]);
    res.json({
      sale: {
        ...mapSalePublic(row, rates),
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
    const parsed = createSaleSchema.safeParse({
      ...body,
      sizeSqft: body.sizeSqft !== undefined ? Number(body.sizeSqft) : undefined,
      askingPrice: body.askingPrice !== undefined ? Number(body.askingPrice) : undefined,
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
        error: 'Invalid sale listing submission.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const d = parsed.data;
    const category =
      d.propertyCategory ??
      (d.propertyType === 'plot' || d.propertyType === 'land' ? 'land' : 'property');
    const config = d.configuration ?? d.propertyType;

    // Anti-fake gate: ALWAYS force verification_status = 'pending' regardless of client payload.
    const inserted = await query(
      `INSERT INTO property_sales (
         owner_id, title, description, city, area, address_line,
         latitude, longitude, property_type, property_category, configuration,
         size_sqft, asking_price, document_number, ownership_proof_type,
         ownership_proof_ref, address_proof_ref, no_broker_attestation,
         verification_status, verified_by, verified_at, rejection_reason, admin_notes, is_active
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8, $9::sale_property_type, $10, $11,
         $12, $13, $14, $15,
         $16, $17, TRUE,
         'pending', NULL, NULL, NULL, NULL, TRUE
       )
       RETURNING *`,
      [
        req.user!.id,
        d.title,
        d.description,
        d.city,
        d.area,
        d.addressLine,
        d.latitude ?? null,
        d.longitude ?? null,
        d.propertyType,
        category,
        config,
        d.sizeSqft,
        d.askingPrice,
        d.documentNumber,
        d.ownershipProofType,
        d.ownershipProofRef,
        d.addressProofRef,
      ],
    );

    const saleId = String(inserted.rows[0].id);
    const mediaIds = Array.isArray(body.mediaIds)
      ? body.mediaIds.filter((v): v is string => typeof v === 'string')
      : [];
    const attachedMedia = await attachOwnerMediaToListing({
      mediaIds,
      ownerId: req.user!.id,
      listingKind: 'sale',
      listingId: saleId,
    });
    const latestVerification = await runAutomatedVerificationCheck({
      listingKind: 'sale',
      listingId: saleId,
      ownerId: req.user!.id,
      documentNumber: d.documentNumber,
      ownershipProofRef: d.ownershipProofRef,
      addressProofRef: d.addressProofRef,
      noBrokerAttestation: true,
      city: d.city,
    });

    const ratesRes = await query('SELECT * FROM reference_rates');
    const rates = ratesRes.rows.map(mapReferenceRate);
    const sale = {
      ...mapSalePrivate(
        { ...inserted.rows[0], owner_name: req.user!.fullName, owner_city: req.user!.city },
        rates,
      ),
      media: attachedMedia,
      autoVerification: latestVerification,
    };
    res.status(201).json({ sale });
  } catch (err) {
    next(err);
  }
});

export default router;
