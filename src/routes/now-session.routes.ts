import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth, optionalAuth } from '../middleware/auth';

const router = Router();

// POST /api/v1/now/sessions — Start a new focus session
// Guest users can start Lite mode sessions (optionalAuth)
router.post('/sessions', optionalAuth, async (req: Request, res: Response) => {
  const { mode, durationMinutes, title } = req.body;

  // Guest users can only use lite mode
  if (!req.userId) {
    // For fully anonymous (no guest token), create a transient session response
    // No persistence — just return a session shape the frontend can use
    return res.json({
      sessionId: `transient_${Date.now()}`,
      mode: 'lite',
      status: 'running',
      durationMinutes: durationMinutes || 15,
      endsAt: new Date(Date.now() + (durationMinutes || 15) * 60000).toISOString(),
      transient: true,
    });
  }

  if (req.isGuest && mode !== 'lite') {
    return res.status(403).json({ error: { code: 'GUEST_LITE_ONLY', message: 'Guest users can only use Lite mode' } });
  }

  // Check user level for mode access
  const { data: profile } = await supabaseAdmin.from('profiles').select('level').eq('id', req.userId).single();
  const userLevel = profile?.level ?? -3;

  // Mode gating: lite = all, focus = level 0+, flow = level 5+
  if (mode === 'focus' && userLevel < 0) {
    return res.status(403).json({ error: { code: 'LEVEL_REQUIRED', message: 'Focus mode requires Level 0+' } });
  }
  if (mode === 'flow' && userLevel < 5) {
    return res.status(403).json({ error: { code: 'LEVEL_REQUIRED', message: 'Flow mode requires Level 5+' } });
  }

  // Load the NOW Window config for this mode
  const { data: nowConfig } = await supabaseAdmin
    .from('now_window_configs')
    .select('*')
    .eq('mode', mode)
    .eq('is_active', true)
    .eq('status', 'published')
    .limit(1)
    .single();

  // Create the session
  const { data: session, error } = await supabaseAdmin
    .from('now_sessions')
    .insert({
      user_id: req.userId,
      mode: mode || 'lite',
      duration_minutes: durationMinutes || 15,
      title: title || null,
      config_snapshot: nowConfig || {},
    })
    .select()
    .single();

  if (error) return res.status(500).json({ error: { code: 'CREATE_FAILED', message: error.message } });

  // Log event
  await supabaseAdmin.from('events').insert({
    user_id: req.userId,
    event_type: 'session_started',
    payload: { sessionId: session.id, mode, durationMinutes },
  });

  // Notify ArchAngel
  await supabaseAdmin.from('archangel_state')
    .update({ current_state: 'Locked in', category: 'Focus', last_interaction_at: new Date().toISOString() })
    .eq('user_id', req.userId);

  res.json({
    sessionId: session.id,
    mode: session.mode,
    status: session.status,
    durationMinutes: session.duration_minutes,
    endsAt: new Date(new Date(session.started_at).getTime() + session.duration_minutes * 60000).toISOString(),
  });
});

// GET /api/v1/now/sessions/:id
router.get('/sessions/:id', requireAuth, async (req: Request, res: Response) => {
  const { data: session, error } = await supabaseAdmin
    .from('now_sessions')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (error || !session) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Session not found' } });

  // Get tasks and notes for this session
  const { data: tasks } = await supabaseAdmin
    .from('tasks')
    .select('*')
    .eq('session_id', session.id)
    .order('sort_order');

  const { data: notes } = await supabaseAdmin
    .from('notes')
    .select('*')
    .eq('session_id', session.id)
    .order('created_at');

  // Calculate remaining time
  const elapsed = session.elapsed_seconds || 0;
  const totalSeconds = session.duration_minutes * 60;
  const remainingSeconds = Math.max(0, totalSeconds - elapsed);

  res.json({
    id: session.id,
    mode: session.mode,
    status: session.status,
    title: session.title,
    durationMinutes: session.duration_minutes,
    elapsedSeconds: elapsed,
    remainingSeconds,
    tasks: tasks || [],
    notes: notes || [],
    startedAt: session.started_at,
    pausedAt: session.paused_at,
    reflectionData: session.reflection_data,
  });
});

// PATCH /api/v1/now/sessions/:id — Pause, resume, extend, abandon
router.patch('/sessions/:id', requireAuth, async (req: Request, res: Response) => {
  const { action, extendMinutes, elapsedSeconds } = req.body;

  const { data: session } = await supabaseAdmin
    .from('now_sessions')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (!session) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Session not found' } });

  const updates: Record<string, any> = {};

  switch (action) {
    case 'pause':
      updates.status = 'paused';
      updates.paused_at = new Date().toISOString();
      if (elapsedSeconds !== undefined) updates.elapsed_seconds = elapsedSeconds;
      break;

    case 'resume':
      updates.status = 'running';
      updates.paused_at = null;
      break;

    case 'extend':
      updates.duration_minutes = session.duration_minutes + (extendMinutes || 15);
      break;

    case 'abandon':
      updates.status = 'abandoned';
      updates.ended_at = new Date().toISOString();
      if (elapsedSeconds !== undefined) updates.elapsed_seconds = elapsedSeconds;
      break;

    case 'sync_elapsed':
      if (elapsedSeconds !== undefined) updates.elapsed_seconds = elapsedSeconds;
      break;

    default:
      return res.status(400).json({ error: { code: 'INVALID_ACTION', message: 'Unknown action' } });
  }

  const { data: updated, error } = await supabaseAdmin
    .from('now_sessions')
    .update(updates)
    .eq('id', session.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });

  // Log event
  await supabaseAdmin.from('events').insert({
    user_id: req.userId,
    event_type: `session_${action}`,
    payload: { sessionId: session.id },
  });

  res.json({
    sessionId: updated.id,
    status: updated.status,
    durationMinutes: updated.duration_minutes,
    elapsedSeconds: updated.elapsed_seconds,
    remainingSeconds: Math.max(0, updated.duration_minutes * 60 - (updated.elapsed_seconds || 0)),
  });
});

// POST /api/v1/now/sessions/:id/complete
router.post('/sessions/:id/complete', requireAuth, async (req: Request, res: Response) => {
  const { reflectionData, elapsedSeconds } = req.body;

  const { data: session } = await supabaseAdmin
    .from('now_sessions')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (!session) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Session not found' } });

  // Update session
  await supabaseAdmin.from('now_sessions').update({
    status: 'completed',
    ended_at: new Date().toISOString(),
    reflection_data: reflectionData || {},
    elapsed_seconds: elapsedSeconds || session.elapsed_seconds,
  }).eq('id', session.id);

  // Award focus units
  // TODO: Read from economy_config for actual rates
  const focusMinutes = Math.floor((elapsedSeconds || session.elapsed_seconds || 0) / 60);
  const unitsEarned = Math.max(1, Math.floor(focusMinutes / 5)); // 1 unit per 5 minutes, minimum 1

  // Update profile
  await supabaseAdmin.rpc('increment_focus_units', { user_id_input: req.userId, amount: unitsEarned })
    .then(() => {})
    .catch(() => {
      // Fallback: direct update if RPC doesn't exist yet
      supabaseAdmin.from('profiles')
        .update({ focus_units: (session as any).focus_units + unitsEarned }) // Approximate
        .eq('id', req.userId);
    });

  // Update streak
  const today = new Date().toISOString().split('T')[0];
  await supabaseAdmin.from('streak_history').upsert({
    user_id: req.userId,
    date: today,
    sessions_completed: 1, // TODO: increment, not set
    focus_minutes: focusMinutes,
  }, { onConflict: 'user_id,date' });

  // Update last_active_date on profile
  await supabaseAdmin.from('profiles')
    .update({ last_active_date: today })
    .eq('id', req.userId);

  // Log event
  await supabaseAdmin.from('events').insert({
    user_id: req.userId,
    event_type: 'session_completed',
    payload: { sessionId: session.id, mode: session.mode, focusMinutes, unitsEarned },
  });

  // Economy transaction
  await supabaseAdmin.from('economy_transactions').insert({
    user_id: req.userId,
    amount: unitsEarned,
    type: 'earn',
    source: 'now_session',
    reference_id: session.id,
  });

  // Update ArchAngel state
  await supabaseAdmin.from('archangel_state')
    .update({ current_state: 'Resting', category: 'Idle', last_interaction_at: new Date().toISOString() })
    .eq('user_id', req.userId);

  res.json({
    sessionId: session.id,
    completed: true,
    focusMinutes,
    unitsEarned,
    // TODO: Include encouragement message from ArchAngel config
    encouragement: 'Well done. Your presence matters.',
  });
});

// GET /api/v1/now/sessions — List session history
router.get('/sessions', requireAuth, async (req: Request, res: Response) => {
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
  const offset = parseInt(req.query.offset as string) || 0;
  const mode = req.query.mode as string;
  const status = req.query.status as string;

  let query = supabaseAdmin
    .from('now_sessions')
    .select('*', { count: 'exact' })
    .eq('user_id', req.userId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (mode) query = query.eq('mode', mode);
  if (status) query = query.eq('status', status);

  const { data, count, error } = await query;

  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });

  res.json({ items: data, total: count, limit, offset });
});

// POST /api/v1/now/sequences — Create multi-window sequence
router.post('/sequences', requireAuth, async (req: Request, res: Response) => {
  const { title, windows } = req.body;

  const { data, error } = await supabaseAdmin
    .from('now_sequences')
    .insert({
      user_id: req.userId,
      title,
      window_plan: windows,
    })
    .select()
    .single();

  if (error) return res.status(500).json({ error: { code: 'CREATE_FAILED', message: error.message } });

  res.json({ sequenceId: data.id, windows: windows.length });
});

// GET /api/v1/now/sequences/:id
router.get('/sequences/:id', requireAuth, async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin
    .from('now_sequences')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (error || !data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Sequence not found' } });

  res.json(data);
});

export default router;
