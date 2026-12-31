import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import {
  mapReferenceRate,
  mapRentalPrivate,
  mapSalePrivate,
} from '../services/mappers.ts';
import { fetchListingExtrasMap } from '../services/listingExtras.ts';
import { runAutomatedVerificationCheck } from '../services/verification.ts';

const router = Router();
router.use(requireAuth, requireRole('owner'));

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

router.get('/listings', async (req, res, next) => {
  try {
    const ownerId = req.user!.id;
    const [salesRes, rentalsRes, ratesRes] = await Promise.all([
      query(
        `SELECT ps.*, u.full_name AS owner_name, u.city AS owner_city
         FROM property_sales ps
         JOIN users u ON u.id = ps.owner_id
         WHERE ps.owner_id = $1
         ORDER BY ps.created_at DESC`,
        [ownerId],
      ),
      query(
        `SELECT rl.*, u.full_name AS owner_name, u.city AS owner_city
         FROM rental_listings rl
         JOIN users u ON u.id = rl.owner_id
         WHERE rl.owner_id = $1
         ORDER BY rl.created_at DESC`,
        [ownerId],
      ),
      query('SELECT * FROM reference_rates'),
    ]);

    const rates = ratesRes.rows.map(mapReferenceRate);
    const saleIds = salesRes.rows.map((r) => String(r.id));
    const rentalIds = rentalsRes.rows.map((r) => String(r.id));
    const [saleExtras, rentalExtras] = await Promise.all([
      fetchListingExtrasMap('sale', saleIds),
      fetchListingExtrasMap('rental', rentalIds),
    ]);
    const sales = salesRes.rows.map((r) => {
      const id = String(r.id);
      return {
        ...mapSalePrivate(r, rates),
        media: saleExtras.mediaByListing.get(id) ?? [],
        autoVerification: saleExtras.verificationByListing.get(id) ?? null,
      };
    });
    const rentals = rentalsRes.rows.map((r) => {
      const id = String(r.id);
      return {
        ...mapRentalPrivate(r),
        media: rentalExtras.mediaByListing.get(id) ?? [],
        autoVerification: rentalExtras.verificationByListing.get(id) ?? null,
      };
    });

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

const salePatchSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().trim().min(10).max(4000).optional(),
  city: z.string().trim().min(2).max(100).optional(),
  area: z.string().trim().min(2).max(120).optional(),
  addressLine: z.string().trim().min(4).max(300).optional(),
  sizeSqft: z.number().finite().positive().optional(),
  askingPrice: z.number().finite().positive().optional(),
  configuration: z.string().trim().min(1).max(80).optional(),
  documentNumber: z.string().trim().min(4).max(120).optional(),
  ownershipProofType: z.string().trim().min(2).max(120).optional(),
  ownershipProofRef: z.string().trim().min(3).max(200).optional(),
  addressProofRef: z.string().trim().min(3).max(200).optional(),
  isActive: z.boolean().optional(),
});

const rentalPatchSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().trim().min(10).max(4000).optional(),
  city: z.string().trim().min(2).max(100).optional(),
  area: z.string().trim().min(2).max(120).optional(),
  addressLine: z.string().trim().min(4).max(300).optional(),
  nearbyHub: z.string().trim().max(200).nullable().optional(),
  roomCount: z.number().int().min(1).max(50).optional(),
  monthlyRent: z.number().finite().positive().optional(),
  securityDeposit: z.number().finite().min(0).optional(),
  utilitiesMonthly: z.number().finite().min(0).optional(),
  messIncluded: z.boolean().optional(),
  messFeeMonthly: z.number().finite().min(0).optional(),
  documentNumber: z.string().trim().min(4).max(120).optional(),
  ownershipProofType: z.string().trim().min(2).max(120).optional(),
  ownershipProofRef: z.string().trim().min(3).max(200).optional(),
  addressProofRef: z.string().trim().min(3).max(200).optional(),
  isActive: z.boolean().optional(),
});

router.patch('/listings/:kind/:id', async (req, res, next) => {
  try {
    const { kind, id } = req.params;
    if ((kind !== 'sale' && kind !== 'rental') || !isUuid(id)) {
      res.status(400).json({ error: 'Invalid listing kind or ID.' });
      return;
    }

    const rawBody = (req.body ?? {}) as Record<string, unknown>;

    if (kind === 'sale') {
      const existing = await query('SELECT * FROM property_sales WHERE id = $1', [id]);
      if (existing.rows.length === 0) {
        res.status(404).json({ error: 'Sale listing not found.' });
        return;
      }
      if (existing.rows[0].owner_id !== req.user!.id) {
        res.status(403).json({ error: 'You can only edit your own listings.' });
        return;
      }
      const parsed = salePatchSchema.safeParse({
        ...rawBody,
        ...(rawBody.sizeSqft !== undefined ? { sizeSqft: Number(rawBody.sizeSqft) } : {}),
        ...(rawBody.askingPrice !== undefined
          ? { askingPrice: Number(rawBody.askingPrice) }
          : {}),
      });
      if (!parsed.success) {
        res.status(400).json({
          error: 'Invalid sale update payload.',
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const d = parsed.data;
      const columnMap: Array<[keyof typeof d, string]> = [
        ['title', 'title'],
        ['description', 'description'],
        ['city', 'city'],
        ['area', 'area'],
        ['addressLine', 'address_line'],
        ['sizeSqft', 'size_sqft'],
        ['askingPrice', 'asking_price'],
        ['configuration', 'configuration'],
        ['documentNumber', 'document_number'],
        ['ownershipProofType', 'ownership_proof_type'],
        ['ownershipProofRef', 'ownership_proof_ref'],
        ['addressProofRef', 'address_proof_ref'],
      ];

      const sets: string[] = [];
      const params: unknown[] = [];
      let contentChanged = false;

      for (const [key, col] of columnMap) {
        if (d[key] !== undefined) {
          params.push(d[key]);
          sets.push(`${col} = $${params.length}`);
          contentChanged = true;
        }
      }
      if (d.isActive !== undefined) {
        params.push(d.isActive);
        sets.push(`is_active = $${params.length}`);
      }
      if (sets.length === 0) {
        res.status(400).json({ error: 'No fields provided to update.' });
        return;
      }

      // Reset verification status to pending whenever listing content/proofs change
      if (contentChanged) {
        sets.push(`verification_status = 'pending'`);
        sets.push(`verified_by = NULL`);
        sets.push(`verified_at = NULL`);
        sets.push(`rejection_reason = NULL`);
      }
      sets.push(`updated_at = NOW()`);

      params.push(id);
      const updated = await query(
        `UPDATE property_sales SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
        params,
      );
      const ratesRes = await query('SELECT * FROM reference_rates');
      const row = updated.rows[0];
      const autoVerification = contentChanged
        ? await runAutomatedVerificationCheck({
            listingKind: 'sale',
            listingId: id,
            ownerId: req.user!.id,
            documentNumber: String(row.document_number),
            ownershipProofRef: String(row.ownership_proof_ref),
            addressProofRef: String(row.address_proof_ref),
            noBrokerAttestation: Boolean(row.no_broker_attestation),
          })
        : undefined;
      const sale = {
        ...mapSalePrivate(
          {
            ...row,
            owner_name: req.user!.fullName,
            owner_city: req.user!.city,
          },
          ratesRes.rows.map(mapReferenceRate),
        ),
        ...(autoVerification ? { autoVerification } : {}),
      };
      res.json({ sale });
      return;
    }

    // Rental branch
    const existing = await query('SELECT * FROM rental_listings WHERE id = $1', [id]);
    if (existing.rows.length === 0) {
      res.status(404).json({ error: 'Rental listing not found.' });
      return;
    }
    if (existing.rows[0].owner_id !== req.user!.id) {
      res.status(403).json({ error: 'You can only edit your own listings.' });
      return;
    }
    const parsed = rentalPatchSchema.safeParse({
      ...rawBody,
      ...(rawBody.roomCount !== undefined ? { roomCount: Number(rawBody.roomCount) } : {}),
      ...(rawBody.monthlyRent !== undefined
        ? { monthlyRent: Number(rawBody.monthlyRent) }
        : {}),
      ...(rawBody.securityDeposit !== undefined
        ? { securityDeposit: Number(rawBody.securityDeposit) }
        : {}),
      ...(rawBody.utilitiesMonthly !== undefined
        ? { utilitiesMonthly: Number(rawBody.utilitiesMonthly) }
        : {}),
      ...(rawBody.messFeeMonthly !== undefined
        ? { messFeeMonthly: Number(rawBody.messFeeMonthly) }
        : {}),
    });
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid rental update payload.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const d = parsed.data;
    const columnMap: Array<[keyof typeof d, string]> = [
      ['title', 'title'],
      ['description', 'description'],
      ['city', 'city'],
      ['area', 'area'],
      ['addressLine', 'address_line'],
      ['nearbyHub', 'nearby_hub'],
      ['roomCount', 'room_count'],
      ['monthlyRent', 'monthly_rent'],
      ['securityDeposit', 'security_deposit'],
      ['utilitiesMonthly', 'utilities_monthly'],
      ['messIncluded', 'mess_included'],
      ['messFeeMonthly', 'mess_fee_monthly'],
      ['documentNumber', 'document_number'],
      ['ownershipProofType', 'ownership_proof_type'],
      ['ownershipProofRef', 'ownership_proof_ref'],
      ['addressProofRef', 'address_proof_ref'],
    ];

    const sets: string[] = [];
    const params: unknown[] = [];
    let contentChanged = false;

    for (const [key, col] of columnMap) {
      if (d[key] !== undefined) {
        params.push(d[key]);
        sets.push(`${col} = $${params.length}`);
        contentChanged = true;
      }
    }
    if (d.isActive !== undefined) {
      params.push(d.isActive);
      sets.push(`is_active = $${params.length}`);
    }
    if (sets.length === 0) {
      res.status(400).json({ error: 'No fields provided to update.' });
      return;
    }

    if (contentChanged) {
      sets.push(`verification_status = 'pending'`);
      sets.push(`verified_by = NULL`);
      sets.push(`verified_at = NULL`);
      sets.push(`rejection_reason = NULL`);
    }
    sets.push(`updated_at = NOW()`);

    params.push(id);
    const updated = await query(
      `UPDATE rental_listings SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params,
    );
    const row = updated.rows[0];
    const autoVerification = contentChanged
      ? await runAutomatedVerificationCheck({
          listingKind: 'rental',
          listingId: id,
          ownerId: req.user!.id,
          documentNumber: String(row.document_number),
          ownershipProofRef: String(row.ownership_proof_ref),
          addressProofRef: String(row.address_proof_ref),
          noBrokerAttestation: Boolean(row.no_broker_attestation),
        })
      : undefined;
    const rental = {
      ...mapRentalPrivate({
        ...row,
        owner_name: req.user!.fullName,
        owner_city: req.user!.city,
      }),
      ...(autoVerification ? { autoVerification } : {}),
    };
    res.json({ rental });
  } catch (err) {
    next(err);
  }
});

export default router;
