import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/pool.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { mapInquiry } from '../services/mappers.ts';
import { createNotification } from '../services/notifications.ts';

const router = Router();
router.use(requireAuth);

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

const createInquirySchema = z.object({
  listingKind: z.enum(['sale', 'rental']),
  listingId: z.string().trim().min(1),
  inquiryType: z.enum(['inquiry', 'visit_request']).default('inquiry'),
  preferredVisitDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  preferredVisitSlot: z.string().trim().max(60).nullable().optional(),
  visitMode: z.enum(['in_person', 'video', 'video_walkthrough']).nullable().optional(),
  occupantCount: z.number().int().min(1).max(20).nullable().optional(),
  message: z.string().trim().min(3, 'Message is required').max(2000),
});

router.post('/', async (req, res, next) => {
  try {
    const raw = (req.body ?? {}) as Record<string, unknown>;
    const inferredKind =
      raw.listingKind ??
      (raw.saleId ? 'sale' : raw.rentalId ? 'rental' : undefined);
    const inferredId = raw.listingId ?? raw.saleId ?? raw.rentalId;

    const parsed = createInquirySchema.safeParse({
      listingKind: inferredKind,
      listingId: inferredId,
      inquiryType: raw.inquiryType ?? 'inquiry',
      preferredVisitDate: raw.preferredVisitDate || null,
      preferredVisitSlot: raw.preferredVisitSlot || null,
      visitMode: raw.visitMode || null,
      occupantCount:
        raw.occupantCount !== undefined && raw.occupantCount !== null && raw.occupantCount !== ''
          ? Number(raw.occupantCount)
          : null,
      message: raw.message,
    });
    if (!parsed.success) {
      res.status(400).json({
        error: 'Invalid inquiry request.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const d = parsed.data;
    if (!isUuid(d.listingId)) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }

    const table = d.listingKind === 'sale' ? 'property_sales' : 'rental_listings';
    const listingRes = await query(
      `SELECT id, owner_id, title, city, area, verification_status, is_active
       FROM ${table} WHERE id = $1`,
      [d.listingId],
    );
    const listing = listingRes.rows[0];
    if (!listing) {
      res.status(404).json({ error: 'Listing not found.' });
      return;
    }
    if (listing.verification_status !== 'approved' || !listing.is_active) {
      res.status(403).json({
        error: 'Inquiries are only allowed on approved, active listings.',
      });
      return;
    }
    if (listing.owner_id === req.user!.id) {
      res.status(400).json({
        error: 'You cannot send an inquiry on your own listing.',
      });
      return;
    }

    const saleId = d.listingKind === 'sale' ? d.listingId : null;
    const rentalId = d.listingKind === 'rental' ? d.listingId : null;

    const inserted = await query(
      `INSERT INTO inquiries (
         listing_kind, sale_id, rental_id, requester_id, owner_id,
         inquiry_type, preferred_visit_date, preferred_visit_slot, visit_mode,
         occupant_count, message, status
       ) VALUES (
         $1::listing_kind, $2, $3, $4, $5,
         $6::inquiry_type, $7::date, $8, $9,
         $10, $11, 'open'
       ) RETURNING *`,
      [
        d.listingKind,
        saleId,
        rentalId,
        req.user!.id,
        listing.owner_id,
        d.inquiryType,
        d.preferredVisitDate ?? null,
        d.preferredVisitSlot ?? null,
        d.visitMode ?? null,
        d.occupantCount ?? null,
        d.message,
      ],
    );

    const ownerRes = await query('SELECT full_name FROM users WHERE id = $1', [
      listing.owner_id,
    ]);
    const inquiry = mapInquiry({
      ...inserted.rows[0],
      listing_title: listing.title,
      listing_city: listing.city,
      listing_area: listing.area,
      requester_name: req.user!.fullName,
      requester_email: req.user!.email,
      requester_phone: req.user!.phone,
      owner_name: ownerRes.rows[0]?.full_name ?? 'Verified Owner',
    });

    await createNotification({
      userId: String(listing.owner_id),
      category: 'new_inquiry',
      title:
        d.inquiryType === 'visit_request'
          ? `New visit request on "${String(listing.title)}"`
          : `New direct inquiry on "${String(listing.title)}"`,
      message: `${req.user!.fullName}: ${d.message.slice(0, 200)}`,
      listingKind: d.listingKind,
      listingId: d.listingId,
      inquiryId: inquiry.id,
    });

    res.status(201).json({
      inquiry: {
        ...inquiry,
        listingId: inquiry.saleId ?? inquiry.rentalId,
      },
    });
  } catch (err) {
    next(err);
  }
});

const INQUIRY_JOIN_SQL = `
  SELECT i.*,
         COALESCE(ps.title, rl.title) AS listing_title,
         COALESCE(ps.city, rl.city) AS listing_city,
         COALESCE(ps.area, rl.area) AS listing_area,
         req_u.full_name AS requester_name,
         req_u.email AS requester_email,
         req_u.phone AS requester_phone,
         own_u.full_name AS owner_name
  FROM inquiries i
  LEFT JOIN property_sales ps ON ps.id = i.sale_id
  LEFT JOIN rental_listings rl ON rl.id = i.rental_id
  JOIN users req_u ON req_u.id = i.requester_id
  JOIN users own_u ON own_u.id = i.owner_id
`;

router.get('/sent', async (req, res, next) => {
  try {
    const result = await query(
      `${INQUIRY_JOIN_SQL} WHERE i.requester_id = $1 ORDER BY i.created_at DESC`,
      [req.user!.id],
    );
    res.json({
      inquiries: result.rows.map((row) => {
        const inquiry = mapInquiry(row);
        return { ...inquiry, listingId: inquiry.saleId ?? inquiry.rentalId };
      }),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/received', requireRole('owner', 'admin'), async (req, res, next) => {
  try {
    const result = await query(
      `${INQUIRY_JOIN_SQL} WHERE i.owner_id = $1 ORDER BY i.created_at DESC`,
      [req.user!.id],
    );
    res.json({
      inquiries: result.rows.map((row) => {
        const inquiry = mapInquiry(row);
        return { ...inquiry, listingId: inquiry.saleId ?? inquiry.rentalId };
      }),
    });
  } catch (err) {
    next(err);
  }
});

const updateInquirySchema = z.object({
  status: z.enum(['open', 'scheduled', 'responded', 'closed']).optional(),
  ownerReply: z.string().trim().max(2000).optional(),
});

router.patch('/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!isUuid(id)) {
      res.status(404).json({ error: 'Inquiry not found.' });
      return;
    }
    const parsed = updateInquirySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid inquiry update.' });
      return;
    }

    const found = await query('SELECT * FROM inquiries WHERE id = $1', [id]);
    const existing = found.rows[0];
    if (!existing) {
      res.status(404).json({ error: 'Inquiry not found.' });
      return;
    }
    if (existing.owner_id !== req.user!.id && req.user!.role !== 'admin') {
      res.status(403).json({ error: 'Only the listing owner can reply to this inquiry.' });
      return;
    }

    const nextStatus =
      parsed.data.status ??
      (parsed.data.ownerReply && existing.status === 'open'
        ? 'responded'
        : existing.status);

    await query(
      `UPDATE inquiries
       SET status = $1::inquiry_status,
           owner_reply = COALESCE($2, owner_reply),
           updated_at = NOW()
       WHERE id = $3`,
      [nextStatus, parsed.data.ownerReply ?? null, id],
    );

    const refreshed = await query(`${INQUIRY_JOIN_SQL} WHERE i.id = $1`, [id]);
    const updatedInquiry = mapInquiry(refreshed.rows[0]);

    await createNotification({
      userId: String(existing.requester_id),
      category: nextStatus === 'scheduled' ? 'visit_scheduled' : 'inquiry_updated',
      title:
        nextStatus === 'scheduled'
          ? `Visit scheduled for "${updatedInquiry.listingTitle ?? 'your listing'}"`
          : `Owner replied on "${updatedInquiry.listingTitle ?? 'your listing'}"`,
      message: parsed.data.ownerReply
        ? parsed.data.ownerReply.slice(0, 200)
        : `Status updated to ${nextStatus}.`,
      listingKind: updatedInquiry.listingKind,
      listingId: updatedInquiry.saleId ?? updatedInquiry.rentalId,
      inquiryId: updatedInquiry.id,
    });

    res.json({ inquiry: updatedInquiry });
  } catch (err) {
    next(err);
  }
});

export default router;
