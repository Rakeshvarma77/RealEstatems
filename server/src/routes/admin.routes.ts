import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/pool.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import {
  mapAuditLog,
  mapReferenceRate,
  mapRentalPrivate,
  mapSalePrivate,
} from '../services/mappers.ts';
import { fetchListingExtrasMap } from '../services/listingExtras.ts';
import { createNotification } from '../services/notifications.ts';

const router = Router();
router.use(requireAuth, requireRole('admin'));

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

router.get('/listings', async (req, res, next) => {
  try {
    const status =
      typeof req.query.status === 'string' &&
      ['pending', 'approved', 'rejected'].includes(req.query.status)
        ? req.query.status
        : null;
    const kind =
      typeof req.query.kind === 'string' &&
      ['sale', 'rental'].includes(req.query.kind)
        ? req.query.kind
        : null;
    const city =
      typeof req.query.city === 'string' && req.query.city.trim()
        ? req.query.city.trim().toLowerCase()
        : null;

    const buildFilter = (alias: string) => {
      const conds: string[] = [];
      const params: unknown[] = [];
      if (status) {
        params.push(status);
        conds.push(`${alias}.verification_status = $${params.length}::verification_status`);
      }
      if (city) {
        params.push(city);
        conds.push(`LOWER(${alias}.city) = $${params.length}`);
      }
      return {
        where: conds.length ? `WHERE ${conds.join(' AND ')}` : '',
        params,
      };
    };

    const ratesRes = await query('SELECT * FROM reference_rates');
    const rates = ratesRes.rows.map(mapReferenceRate);

    let sales: ReturnType<typeof mapSalePrivate>[] = [];
    let rentals: ReturnType<typeof mapRentalPrivate>[] = [];

    if (!kind || kind === 'sale') {
      const { where, params } = buildFilter('ps');
      const sRes = await query(
        `SELECT ps.*, u.full_name AS owner_name, u.city AS owner_city
         FROM property_sales ps
         JOIN users u ON u.id = ps.owner_id
         ${where}
         ORDER BY CASE ps.verification_status WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END, ps.created_at DESC`,
        params,
      );
      const extras = await fetchListingExtrasMap(
        'sale',
        sRes.rows.map((r) => String(r.id)),
      );
      sales = sRes.rows.map((r) => {
        const id = String(r.id);
        return {
          ...mapSalePrivate(r, rates),
          media: extras.mediaByListing.get(id) ?? [],
          autoVerification: extras.verificationByListing.get(id) ?? null,
        };
      });
    }

    if (!kind || kind === 'rental') {
      const { where, params } = buildFilter('rl');
      const rRes = await query(
        `SELECT rl.*, u.full_name AS owner_name, u.city AS owner_city
         FROM rental_listings rl
         JOIN users u ON u.id = rl.owner_id
         ${where}
         ORDER BY CASE rl.verification_status WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END, rl.created_at DESC`,
        params,
      );
      const extras = await fetchListingExtrasMap(
        'rental',
        rRes.rows.map((r) => String(r.id)),
      );
      rentals = rRes.rows.map((r) => {
        const id = String(r.id);
        return {
          ...mapRentalPrivate(r),
          media: extras.mediaByListing.get(id) ?? [],
          autoVerification: extras.verificationByListing.get(id) ?? null,
        };
      });
    }

    res.json({
      sales,
      rentals,
      items: [
        ...sales.map((s) => ({ kind: 'sale' as const, ...s })),
        ...rentals.map((r) => ({ kind: 'rental' as const, ...r })),
      ],
    });
  } catch (err) {
    next(err);
  }
});

const verifySchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  rejectionReason: z.string().trim().max(500).optional(),
  adminNotes: z.string().trim().max(1000).optional(),
});

router.patch('/listings/:kind/:id/verify', async (req, res, next) => {
  try {
    const { kind, id } = req.params;
    if ((kind !== 'sale' && kind !== 'rental') || !isUuid(id)) {
      res.status(400).json({ error: 'Invalid listing kind or ID.' });
      return;
    }

    const parsed = verifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid verification decision payload.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    const { decision, rejectionReason, adminNotes } = parsed.data;
    if (decision === 'rejected' && (!rejectionReason || rejectionReason.length < 3)) {
      res.status(400).json({
        error: 'A rejection reason is required when rejecting a listing.',
      });
      return;
    }

    const table = kind === 'sale' ? 'property_sales' : 'rental_listings';
    const action = decision === 'approved' ? `approve_${kind}` : `reject_${kind}`;
    const targetType = kind === 'sale' ? 'property_sale' : 'rental_listing';

    const resultRow = await withTransaction<Record<string, unknown> | null>(async (client) => {
      const updated = await client.query(
        `UPDATE ${table}
         SET verification_status = $1::verification_status,
             verified_by = $2,
             verified_at = NOW(),
             rejection_reason = $3,
             admin_notes = COALESCE($4, admin_notes),
             updated_at = NOW()
         WHERE id = $5
         RETURNING *`,
        [
          decision,
          req.user!.id,
          decision === 'rejected' ? rejectionReason! : null,
          adminNotes ?? null,
          id,
        ],
      );
      if (updated.rows.length === 0) return null;

      await client.query(
        `INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, notes)
         VALUES ($1, $2, $3, $4, $5)`,
        [req.user!.id, action, targetType, id, rejectionReason ?? adminNotes ?? null],
      );

      const ownerRes = await client.query(
        'SELECT full_name, city FROM users WHERE id = $1',
        [updated.rows[0].owner_id],
      );
      return {
        ...updated.rows[0],
        owner_name: ownerRes.rows[0]?.full_name ?? 'Verified Owner',
        owner_city: ownerRes.rows[0]?.city ?? null,
      };
    });

    if (!resultRow) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    await createNotification({
      userId: String(resultRow.owner_id),
      category: decision === 'approved' ? 'listing_approved' : 'listing_rejected',
      title:
        decision === 'approved'
          ? `Your ${kind} listing is live!`
          : `Your ${kind} listing needs changes`,
      message:
        decision === 'approved'
          ? `"${String(resultRow.title)}" passed verification and is now visible publicly.`
          : `"${String(resultRow.title)}" was rejected: ${rejectionReason ?? 'See admin notes.'}`,
      listingKind: kind,
      listingId: id,
    });

    if (kind === 'sale') {
      const ratesRes = await query('SELECT * FROM reference_rates');
      res.json({
        sale: mapSalePrivate(resultRow, ratesRes.rows.map(mapReferenceRate)),
      });
      return;
    }
    res.json({ rental: mapRentalPrivate(resultRow) });
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', async (_req, res, next) => {
  try {
    const result = await query(
      `SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 100`,
    );
    res.json({ logs: result.rows.map(mapAuditLog) });
  } catch (err) {
    next(err);
  }
});

const referenceRateSchema = z.object({
  city: z.string().trim().min(2).max(100),
  area: z.string().trim().min(2).max(120),
  propertyCategory: z.enum(['residential', 'land']),
  marketRatePerSqft: z.number().finite().positive(),
  govtCircleRatePerSqft: z.number().finite().positive(),
  defaultStampDutyPct: z.number().finite().min(0).max(25).default(5),
  defaultRegistrationPct: z.number().finite().min(0).max(10).default(1),
  sourceLabel: z.string().trim().min(3).max(240),
  effectiveDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

router.post('/reference-rates', async (req, res, next) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const parsed = referenceRateSchema.safeParse({
      ...b,
      marketRatePerSqft: Number(b.marketRatePerSqft),
      govtCircleRatePerSqft: Number(b.govtCircleRatePerSqft),
      defaultStampDutyPct:
        b.defaultStampDutyPct !== undefined ? Number(b.defaultStampDutyPct) : 5,
      defaultRegistrationPct:
        b.defaultRegistrationPct !== undefined ? Number(b.defaultRegistrationPct) : 1,
    });
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid reference rate payload.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    const d = parsed.data;
    const areaVal = d.area.toLowerCase() === 'all' ? 'ALL' : d.area;
    const resDb = await query(
      `INSERT INTO reference_rates (
         city, area, property_category,
         market_rate_per_sqft, govt_circle_rate_per_sqft,
         default_stamp_duty_pct, default_registration_pct,
         source_label, effective_date, updated_by, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, COALESCE($9::date, CURRENT_DATE), $10, NOW())
       RETURNING *`,
      [
        d.city,
        areaVal,
        d.propertyCategory,
        d.marketRatePerSqft,
        d.govtCircleRatePerSqft,
        d.defaultStampDutyPct,
        d.defaultRegistrationPct,
        d.sourceLabel,
        d.effectiveDate ?? null,
        req.user!.id,
      ],
    );
    const rate = mapReferenceRate(resDb.rows[0]);
    res.status(201).json({ rate });
  } catch (err) {
    if ((err as { code?: string })?.code === '23505') {
      res.status(409).json({
        error:
          'A reference rate for this city, area, and property category already exists. Use PUT to update it.',
      });
      return;
    }
    next(err);
  }
});

router.put('/reference-rates/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!isUuid(id)) {
      res.status(404).json({ error: 'Reference rate not found.' });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    const parsed = referenceRateSchema.safeParse({
      ...b,
      marketRatePerSqft: Number(b.marketRatePerSqft),
      govtCircleRatePerSqft: Number(b.govtCircleRatePerSqft),
      defaultStampDutyPct:
        b.defaultStampDutyPct !== undefined ? Number(b.defaultStampDutyPct) : 5,
      defaultRegistrationPct:
        b.defaultRegistrationPct !== undefined ? Number(b.defaultRegistrationPct) : 1,
    });
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid reference rate payload.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    const d = parsed.data;
    const areaVal = d.area.toLowerCase() === 'all' ? 'ALL' : d.area;
    const updated = await query(
      `UPDATE reference_rates
       SET city = $1, area = $2, property_category = $3,
           market_rate_per_sqft = $4, govt_circle_rate_per_sqft = $5,
           default_stamp_duty_pct = $6, default_registration_pct = $7,
           source_label = $8, effective_date = COALESCE($9::date, effective_date),
           updated_by = $10, updated_at = NOW()
       WHERE id = $11
       RETURNING *`,
      [
        d.city,
        areaVal,
        d.propertyCategory,
        d.marketRatePerSqft,
        d.govtCircleRatePerSqft,
        d.defaultStampDutyPct,
        d.defaultRegistrationPct,
        d.sourceLabel,
        d.effectiveDate ?? null,
        req.user!.id,
        id,
      ],
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ error: 'Reference rate not found.' });
      return;
    }
    res.json({ rate: mapReferenceRate(updated.rows[0]) });
  } catch (err) {
    next(err);
  }
});

router.delete('/reference-rates/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!isUuid(id)) {
      res.status(404).json({ error: 'Reference rate not found.' });
      return;
    }
    const deleted = await query(
      'DELETE FROM reference_rates WHERE id = $1 RETURNING id',
      [id],
    );
    if (deleted.rows.length === 0) {
      res.status(404).json({ error: 'Reference rate not found.' });
      return;
    }
    res.json({ ok: true, id });
  } catch (err) {
    next(err);
  }
});

export default router;
