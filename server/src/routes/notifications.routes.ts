import { Router } from 'express';
import { query } from '../db/pool.ts';
import { requireAuth } from '../middleware/auth.ts';
import { mapNotificationRow } from '../services/notifications.ts';

const router = Router();
router.use(requireAuth);

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

router.get('/', async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const [listRes, countRes] = await Promise.all([
      query(
        `SELECT * FROM notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 50`,
        [userId],
      ),
      query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM notifications
         WHERE user_id = $1 AND read_at IS NULL`,
        [userId],
      ),
    ]);
    res.json({
      notifications: listRes.rows.map(mapNotificationRow),
      unreadCount: Number(countRes.rows[0]?.count ?? 0),
    });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/read', async (req, res, next) => {
  try {
    const id = req.params.id;
    if (!isUuid(id)) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    const updated = await query(
      `UPDATE notifications
       SET read_at = COALESCE(read_at, NOW())
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [id, req.user!.id],
    );
    if (updated.rows.length === 0) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ notification: mapNotificationRow(updated.rows[0]) });
  } catch (err) {
    next(err);
  }
});

router.post('/read-all', async (req, res, next) => {
  try {
    await query(
      `UPDATE notifications
       SET read_at = NOW()
       WHERE user_id = $1 AND read_at IS NULL`,
      [req.user!.id],
    );
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
