import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth } from '../middleware/auth';

const router = Router();

// GET /api/v1/economy/balance
router.get('/balance', requireAuth, async (req: Request, res: Response) => {
  const { data: profile } = await supabaseAdmin.from('profiles').select('focus_units').eq('id', req.userId).single();
  res.json({ focusUnits: profile?.focus_units ?? 0 });
});

// GET /api/v1/economy/transactions
router.get('/transactions', requireAuth, async (req: Request, res: Response) => {
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
  const { data, error } = await supabaseAdmin
    .from('economy_transactions')
    .select('*')
    .eq('user_id', req.userId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });
  res.json({ items: data });
});

// GET /api/v1/economy/marketplace
router.get('/marketplace', requireAuth, async (req: Request, res: Response) => {
  const { data: profile } = await supabaseAdmin.from('profiles').select('level, focus_units').eq('id', req.userId).single();
  const userLevel = profile?.level ?? -3;

  const { data: items } = await supabaseAdmin.from('marketplace_items').select('*').eq('is_active', true).order('cost');
  const { data: inventory } = await supabaseAdmin.from('user_inventory').select('item_id').eq('user_id', req.userId);
  const ownedIds = new Set((inventory || []).map(i => i.item_id));

  const enriched = (items || []).map(item => ({
    ...item,
    locked: userLevel < item.required_level,
    owned: ownedIds.has(item.id),
    canAfford: (profile?.focus_units ?? 0) >= item.cost,
  }));

  res.json({ items: enriched });
});

// POST /api/v1/economy/spend — Purchase an item
router.post('/spend', requireAuth, async (req: Request, res: Response) => {
  const { itemId } = req.body;

  const { data: item } = await supabaseAdmin.from('marketplace_items').select('*').eq('id', itemId).single();
  if (!item) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Item not found' } });

  const { data: profile } = await supabaseAdmin.from('profiles').select('focus_units, level').eq('id', req.userId).single();

  if ((profile?.level ?? -3) < item.required_level) {
    return res.status(403).json({ error: { code: 'LEVEL_REQUIRED', message: `Requires level ${item.required_level}` } });
  }
  if ((profile?.focus_units ?? 0) < item.cost) {
    return res.status(400).json({ error: { code: 'INSUFFICIENT_UNITS', message: 'Not enough focus units' } });
  }

  // Check if already owned
  const { data: existing } = await supabaseAdmin.from('user_inventory').select('id').eq('user_id', req.userId).eq('item_id', itemId).single();
  if (existing) return res.status(400).json({ error: { code: 'ALREADY_OWNED', message: 'You already own this item' } });

  // Deduct units
  await supabaseAdmin.from('profiles').update({ focus_units: (profile?.focus_units ?? 0) - item.cost }).eq('id', req.userId);

  // Add to inventory
  await supabaseAdmin.from('user_inventory').insert({ user_id: req.userId, item_id: itemId, acquired_via: 'purchase' });

  // Log transaction
  await supabaseAdmin.from('economy_transactions').insert({
    user_id: req.userId, amount: -item.cost, type: 'spend', source: 'purchase', reference_id: itemId,
  });

  res.json({ purchased: true, itemId, newBalance: (profile?.focus_units ?? 0) - item.cost });
});

// GET /api/v1/economy/inventory
router.get('/inventory', requireAuth, async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin
    .from('user_inventory')
    .select('*, marketplace_items(*)')
    .eq('user_id', req.userId)
    .order('acquired_at', { ascending: false });

  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });
  res.json({ items: data });
});

export default router;
