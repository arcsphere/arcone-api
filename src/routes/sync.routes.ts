import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth } from '../middleware/auth';

const router = Router();

// POST /api/v1/sync/push — Push local state changes to cloud
router.post('/push', requireAuth, async (req: Request, res: Response) => {
  const { tasks, notes, sessions, archangelState, events } = req.body;
  const results: Record<string, { synced: number; errors: number }> = {};

  // Sync tasks
  if (tasks?.length) {
    let synced = 0, errors = 0;
    for (const task of tasks) {
      const { error } = await supabaseAdmin.from('tasks').upsert({
        ...task,
        user_id: req.userId,
      }, { onConflict: 'id' });
      if (error) errors++; else synced++;
    }
    results.tasks = { synced, errors };
  }

  // Sync notes
  if (notes?.length) {
    let synced = 0, errors = 0;
    for (const note of notes) {
      const { error } = await supabaseAdmin.from('notes').upsert({
        ...note,
        user_id: req.userId,
      }, { onConflict: 'id' });
      if (error) errors++; else synced++;
    }
    results.notes = { synced, errors };
  }

  // Sync sessions
  if (sessions?.length) {
    let synced = 0, errors = 0;
    for (const session of sessions) {
      const { error } = await supabaseAdmin.from('now_sessions').upsert({
        ...session,
        user_id: req.userId,
      }, { onConflict: 'id' });
      if (error) errors++; else synced++;
    }
    results.sessions = { synced, errors };
  }

  // Sync ArchAngel state
  if (archangelState) {
    const { error } = await supabaseAdmin.from('archangel_state').upsert({
      ...archangelState,
      user_id: req.userId,
    }, { onConflict: 'user_id' });
    results.archangel = { synced: error ? 0 : 1, errors: error ? 1 : 0 };
  }

  // Sync events
  if (events?.length) {
    const mapped = events.map((e: any) => ({ ...e, user_id: req.userId }));
    const { error } = await supabaseAdmin.from('events').insert(mapped);
    results.events = { synced: error ? 0 : events.length, errors: error ? events.length : 0 };
  }

  res.json({ results, syncedAt: new Date().toISOString() });
});

// GET /api/v1/sync/pull — Pull latest cloud state
router.get('/pull', requireAuth, async (req: Request, res: Response) => {
  const since = req.query.since as string; // ISO datetime — only pull changes after this

  // Profile
  const { data: profile } = await supabaseAdmin.from('profiles').select('*').eq('id', req.userId).single();

  // Tasks (recent or changed since last sync)
  let taskQuery = supabaseAdmin.from('tasks').select('*').eq('user_id', req.userId);
  if (since) taskQuery = taskQuery.gte('updated_at', since);
  const { data: tasks } = await taskQuery.order('updated_at', { ascending: false }).limit(200);

  // Notes
  let noteQuery = supabaseAdmin.from('notes').select('*').eq('user_id', req.userId);
  if (since) noteQuery = noteQuery.gte('updated_at', since);
  const { data: notes } = await noteQuery.order('updated_at', { ascending: false }).limit(100);

  // Active/recent sessions
  let sessionQuery = supabaseAdmin.from('now_sessions').select('*').eq('user_id', req.userId);
  if (since) sessionQuery = sessionQuery.gte('created_at', since);
  const { data: sessions } = await sessionQuery.order('created_at', { ascending: false }).limit(20);

  // ArchAngel state
  const { data: archangel } = await supabaseAdmin.from('archangel_state').select('*').eq('user_id', req.userId).single();

  // Streak
  const { data: streaks } = await supabaseAdmin
    .from('streak_history')
    .select('*')
    .eq('user_id', req.userId)
    .order('date', { ascending: false })
    .limit(30);

  res.json({
    profile,
    tasks: tasks || [],
    notes: notes || [],
    sessions: sessions || [],
    archangel,
    streaks: streaks || [],
    pulledAt: new Date().toISOString(),
  });
});

// POST /api/v1/sync/batch — Combined push + pull in one call
router.post('/batch', requireAuth, async (req: Request, res: Response) => {
  // Push first
  const pushPayload = req.body.push || {};
  const pushResults: Record<string, any> = {};

  if (pushPayload.tasks?.length) {
    for (const task of pushPayload.tasks) {
      await supabaseAdmin.from('tasks').upsert({ ...task, user_id: req.userId }, { onConflict: 'id' });
    }
    pushResults.tasks = pushPayload.tasks.length;
  }

  if (pushPayload.notes?.length) {
    for (const note of pushPayload.notes) {
      await supabaseAdmin.from('notes').upsert({ ...note, user_id: req.userId }, { onConflict: 'id' });
    }
    pushResults.notes = pushPayload.notes.length;
  }

  if (pushPayload.events?.length) {
    await supabaseAdmin.from('events').insert(pushPayload.events.map((e: any) => ({ ...e, user_id: req.userId })));
    pushResults.events = pushPayload.events.length;
  }

  // Then pull
  const since = req.body.since as string;

  const { data: profile } = await supabaseAdmin.from('profiles').select('*').eq('id', req.userId).single();
  const { data: archangel } = await supabaseAdmin.from('archangel_state').select('*').eq('id', req.userId).single();

  let taskQuery = supabaseAdmin.from('tasks').select('*').eq('user_id', req.userId);
  if (since) taskQuery = taskQuery.gte('updated_at', since);
  const { data: tasks } = await taskQuery.limit(200);

  res.json({
    pushed: pushResults,
    pulled: { profile, archangel, tasks: tasks || [] },
    syncedAt: new Date().toISOString(),
  });
});

export default router;
