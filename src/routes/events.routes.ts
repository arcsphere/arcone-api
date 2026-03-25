import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth } from '../middleware/auth';
import { requireAdmin } from '../middleware/admin';

const router = Router();

// POST /api/v1/events — Log client events (batch-capable)
router.post('/', requireAuth, async (req: Request, res: Response) => {
  const { events } = req.body;

  // Accept single event or batch
  const eventList = Array.isArray(events)
    ? events.map((e: any) => ({ user_id: req.userId, event_type: e.type, payload: e.payload || {} }))
    : [{ user_id: req.userId, event_type: req.body.type, payload: req.body.payload || {} }];

  const { error } = await supabaseAdmin.from('events').insert(eventList);

  if (error) return res.status(500).json({ error: { code: 'INSERT_FAILED', message: error.message } });

  res.json({ logged: eventList.length });
});

// POST /api/v1/events/query — Admin: filter events with arbitrary criteria
router.post('/query', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const { eventType, userId, from, to, limit: queryLimit } = req.body;
  const limit = Math.min(queryLimit || 100, 1000);

  let query = supabaseAdmin
    .from('events')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .limit(limit);

  if (eventType) query = query.eq('event_type', eventType);
  if (userId) query = query.eq('user_id', userId);
  if (from) query = query.gte('created_at', from);
  if (to) query = query.lte('created_at', to);

  const { data, count, error } = await query;

  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });

  res.json({ items: data, total: count });
});

// POST /api/v1/events/aggregate — Admin: build charts from events
router.post('/aggregate', requireAuth, requireAdmin, async (req: Request, res: Response) => {
  const { eventType, groupBy, from, to } = req.body;

  // For MVP: use raw SQL via Supabase RPC for aggregation
  // TODO: Create Supabase functions for common aggregations
  // For now, return a placeholder that the admin panel can build on

  let query = supabaseAdmin
    .from('events')
    .select('event_type, created_at, payload')
    .order('created_at', { ascending: true });

  if (eventType) query = query.eq('event_type', eventType);
  if (from) query = query.gte('created_at', from);
  if (to) query = query.lte('created_at', to);

  const { data, error } = await query.limit(5000);

  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });

  // Client-side aggregation for MVP (admin panel does the grouping)
  res.json({ rawEvents: data, groupBy, note: 'Client-side aggregation for MVP. Server-side RPC functions coming.' });
});

export default router;
