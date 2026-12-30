import { Router } from 'express';
import { query } from '../db/pool.ts';
import { mapReferenceRate } from '../services/mappers.ts';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (typeof req.query.city === 'string' && req.query.city.trim() !== '') {
      params.push(req.query.city.trim().toLowerCase());
      conditions.push(`LOWER(city) = $${params.length}`);
    }
    if (
      typeof req.query.propertyCategory === 'string' &&
      (req.query.propertyCategory === 'residential' || req.query.propertyCategory === 'land')
    ) {
      params.push(req.query.propertyCategory);
      conditions.push(`property_category = $${params.length}`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await query(
      `SELECT * FROM reference_rates ${where} ORDER BY LOWER(city), CASE WHEN UPPER(area) = 'ALL' THEN 1 ELSE 0 END, LOWER(area), property_category`,
      params,
    );
    res.json({ rates: result.rows.map(mapReferenceRate) });
  } catch (err) {
    next(err);
  }
});

export default router;
