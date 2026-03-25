import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth } from '../middleware/auth';

const router = Router();

// GET /api/v1/games — List all games with lock status per user level
router.get('/', requireAuth, async (req: Request, res: Response) => {
  const { data: profile } = await supabaseAdmin.from('profiles').select('level').eq('id', req.userId).single();
  const userLevel = profile?.level ?? -3;

  const { data: games, error } = await supabaseAdmin
    .from('game_configs')
    .select('*')
    .eq('is_active', true)
    .order('unlock_level');

  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });

  const items = (games || []).map(g => ({
    id: g.id,
    title: g.title,
    description: g.description,
    category: g.category,
    requiredLevel: g.unlock_level,
    locked: userLevel < g.unlock_level,
    accessMode: g.access_mode,
    appType: g.app_type,
    route: g.route,
  }));

  res.json({ items });
});

// GET /api/v1/games/:id
router.get('/:id', requireAuth, async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin.from('game_configs').select('*').eq('id', req.params.id).single();
  if (error || !data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Game not found' } });

  res.json({
    id: data.id,
    title: data.title,
    description: data.description,
    category: data.category,
    config: data.preload_metadata,
    requiredLevel: data.unlock_level,
  });
});

// POST /api/v1/games/:id/sessions — Start a game session
router.post('/:id/sessions', requireAuth, async (req: Request, res: Response) => {
  const { data: game } = await supabaseAdmin.from('game_configs').select('*').eq('id', req.params.id).single();
  if (!game) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Game not found' } });

  const { data: profile } = await supabaseAdmin.from('profiles').select('level').eq('id', req.userId).single();
  if ((profile?.level ?? -3) < game.unlock_level) {
    return res.status(403).json({ error: { code: 'LEVEL_REQUIRED', message: `Requires level ${game.unlock_level}` } });
  }

  const { data, error } = await supabaseAdmin
    .from('game_sessions')
    .insert({ user_id: req.userId, game_config_id: req.params.id })
    .select()
    .single();

  if (error) return res.status(500).json({ error: { code: 'CREATE_FAILED', message: error.message } });

  await supabaseAdmin.from('events').insert({
    user_id: req.userId, event_type: 'game_started', payload: { gameId: req.params.id, sessionId: data.id },
  });

  res.json({ sessionId: data.id, status: 'started' });
});

// POST /api/v1/games/:id/sessions/:sessionId/complete
router.post('/:id/sessions/:sessionId/complete', requireAuth, async (req: Request, res: Response) => {
  const { score, durationSeconds } = req.body;

  // TODO: Read award rates from economy_config
  const unitsEarned = Math.max(1, Math.floor((score || 0) / 20));

  await supabaseAdmin.from('game_sessions').update({
    status: 'completed',
    score,
    duration_seconds: durationSeconds,
    awards: { focusUnits: unitsEarned },
    completed_at: new Date().toISOString(),
  }).eq('id', req.params.sessionId).eq('user_id', req.userId);

  // Award focus units
  await supabaseAdmin.from('economy_transactions').insert({
    user_id: req.userId, amount: unitsEarned, type: 'earn', source: 'game', reference_id: req.params.sessionId,
  });

  await supabaseAdmin.from('events').insert({
    user_id: req.userId, event_type: 'game_completed',
    payload: { gameId: req.params.id, sessionId: req.params.sessionId, score, unitsEarned },
  });

  res.json({ awards: { focusUnits: unitsEarned }, unlocks: [] });
});

// GET /api/v1/games/history
router.get('/history', requireAuth, async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin
    .from('game_sessions')
    .select('*, game_configs(title, category)')
    .eq('user_id', req.userId)
    .order('started_at', { ascending: false })
    .limit(50);

  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });
  res.json({ items: data });
});

export default router;
