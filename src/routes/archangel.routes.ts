import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth, optionalAuth } from '../middleware/auth';

const router = Router();

// GET /api/v1/archangel/me — Current companion state
router.get('/me', optionalAuth, async (req: Request, res: Response) => {
  if (!req.userId) {
    // Guest: return Level 13 showcase ArchAngel (read-only, non-personalized)
    return res.json({
      currentState: 'Looking around',
      category: 'Observe',
      animationId: 'head_turn_scan',
      level: 13,
      skin: 'default',
      avatar: 'default',
      name: 'ArcAngel',
      mood: 'curious',
      showcase: true,
    });
  }

  const { data, error } = await supabaseAdmin
    .from('archangel_state')
    .select('*')
    .eq('user_id', req.userId)
    .single();

  if (error || !data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ArchAngel not found' } });

  const { data: profile } = await supabaseAdmin.from('profiles').select('level').eq('id', req.userId).single();

  res.json({
    currentState: data.current_state,
    category: data.category,
    animationId: data.animation_id,
    level: profile?.level ?? -3,
    skin: data.skin,
    avatar: data.avatar,
    name: data.name,
    mood: data.mood,
    lastTransitionAt: data.last_transition_at,
    lastInteractionAt: data.last_interaction_at,
  });
});

// POST /api/v1/archangel/events — Push event that affects ArchAngel state
router.post('/events', requireAuth, async (req: Request, res: Response) => {
  const { type, sessionId, payload } = req.body;

  const { data: current } = await supabaseAdmin
    .from('archangel_state')
    .select('*')
    .eq('user_id', req.userId)
    .single();

  if (!current) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ArchAngel not found' } });

  // ─────────────────────────────────────────────────
  // State transition logic — SCAFFOLD VERSION
  // TODO: Make this config-driven from archangel_configs
  // ─────────────────────────────────────────────────
  let nextState = current.current_state;
  let nextCategory = current.category;
  let nextAnimation = current.animation_id;
  let nextMood = current.mood;

  switch (type) {
    case 'entered_now_window':
      nextState = 'Locked in';
      nextCategory = 'Focus';
      nextAnimation = 'focus_beam';
      nextMood = 'focused';
      break;

    case 'session_completed':
      nextState = 'Resting';
      nextCategory = 'Idle';
      nextAnimation = 'slow_pulse';
      nextMood = 'satisfied';
      break;

    case 'session_abandoned':
      nextState = 'Taking it slow';
      nextCategory = 'Idle';
      nextAnimation = 'low_float';
      nextMood = 'neutral';
      break;

    case 'task_completed':
      nextState = 'Holding this';
      nextCategory = 'Focus';
      nextAnimation = 'hold_pose';
      // Mood stays the same — subtle acknowledgment
      break;

    case 'app_opened':
      nextState = 'Looking around';
      nextCategory = 'Observe';
      nextAnimation = 'head_turn_scan';
      break;

    case 'long_absence':
      nextState = 'Incubating';
      nextCategory = 'Idle';
      nextAnimation = 'soft_glow';
      nextMood = 'patient';
      break;

    default:
      // Unknown event type — no state change
      break;
  }

  // Log transition
  if (nextState !== current.current_state) {
    await supabaseAdmin.from('archangel_history').insert({
      user_id: req.userId,
      from_state: current.current_state,
      from_category: current.category,
      to_state: nextState,
      to_category: nextCategory,
      trigger_type: 'user',
      trigger_source: type,
    });
  }

  // Update state
  await supabaseAdmin.from('archangel_state').update({
    current_state: nextState,
    category: nextCategory,
    animation_id: nextAnimation,
    mood: nextMood,
    last_transition_at: new Date().toISOString(),
    last_interaction_at: new Date().toISOString(),
  }).eq('user_id', req.userId);

  res.json({ accepted: true, nextState, nextCategory, nextAnimation });
});

// GET /api/v1/archangel/state-machine
router.get('/state-machine', requireAuth, async (req: Request, res: Response) => {
  const { data } = await supabaseAdmin.from('archangel_state').select('*').eq('user_id', req.userId).single();
  if (!data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ArchAngel not found' } });

  // TODO: Derive available states from current state + level + archangel_configs
  res.json({
    currentState: data.current_state,
    category: data.category,
    availableStates: [], // Populated by config-driven state machine later
  });
});

// GET /api/v1/archangel/world — Standalone world view
router.get('/world', requireAuth, async (req: Request, res: Response) => {
  const { data } = await supabaseAdmin.from('archangel_state').select('*').eq('user_id', req.userId).single();
  if (!data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'ArchAngel not found' } });

  res.json({
    mood: data.mood,
    activity: data.current_state,
    discoveries: data.discoveries || [],
    biography: data.biography || {},
    name: data.name,
  });
});

// PATCH /api/v1/archangel/skin
router.patch('/skin', requireAuth, async (req: Request, res: Response) => {
  const { skin, avatar } = req.body;
  const updates: Record<string, any> = {};
  if (skin) updates.skin = skin;
  if (avatar) updates.avatar = avatar;

  // TODO: Check user_inventory to verify they own this skin/avatar

  const { error } = await supabaseAdmin.from('archangel_state').update(updates).eq('user_id', req.userId);
  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });
  res.json({ updated: true });
});

// PATCH /api/v1/archangel/name — Genesis naming ceremony (Level 0)
router.patch('/name', requireAuth, async (req: Request, res: Response) => {
  const { name } = req.body;
  const { error } = await supabaseAdmin.from('archangel_state').update({ name }).eq('user_id', req.userId);
  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });

  await supabaseAdmin.from('events').insert({
    user_id: req.userId, event_type: 'archangel_named', payload: { name },
  });

  res.json({ named: true, name });
});

// GET /api/v1/archangel/history
router.get('/history', requireAuth, async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin
    .from('archangel_history')
    .select('*')
    .eq('user_id', req.userId)
    .order('transitioned_at', { ascending: false })
    .limit(50);

  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });
  res.json({ items: data });
});

export default router;
