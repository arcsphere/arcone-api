import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth } from '../middleware/auth';

const router = Router();

// GET /api/v1/me
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  const { data: profile, error } = await supabaseAdmin
    .from('profiles')
    .select('*')
    .eq('id', req.userId)
    .single();

  if (error || !profile) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Profile not found' } });

  res.json({
    id: profile.id,
    displayName: profile.display_name,
    anonymousName: profile.anonymous_name,
    isGuest: profile.is_guest,
    level: profile.level,
    focusUnits: profile.focus_units,
    currentStreak: profile.current_streak,
    longestStreak: profile.longest_streak,
    streakFreezesUsed: profile.streak_freezes_used,
    lastActiveDate: profile.last_active_date,
    preferences: profile.preferences,
    onboardingComplete: profile.onboarding_complete,
    createdAt: profile.created_at,
  });
});

// PATCH /api/v1/me
router.patch('/me', requireAuth, async (req: Request, res: Response) => {
  const allowedFields = ['display_name', 'preferences', 'onboarding_complete'];
  const updates: Record<string, any> = {};

  // Map camelCase input to snake_case columns
  if (req.body.displayName !== undefined) updates.display_name = req.body.displayName;
  if (req.body.preferences !== undefined) updates.preferences = req.body.preferences;
  if (req.body.onboardingComplete !== undefined) updates.onboarding_complete = req.body.onboardingComplete;

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: { code: 'NO_FIELDS', message: 'No valid fields to update' } });
  }

  const { error } = await supabaseAdmin.from('profiles').update(updates).eq('id', req.userId);

  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });

  res.json({ updated: true });
});

// GET /api/v1/me/activity
router.get('/me/activity', requireAuth, async (req: Request, res: Response) => {
  // Check if user has a running session
  const { data: runningSession } = await supabaseAdmin
    .from('now_sessions')
    .select('id, mode, status, started_at')
    .eq('user_id', req.userId)
    .eq('status', 'running')
    .limit(1)
    .single();

  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('last_active_date')
    .eq('id', req.userId)
    .single();

  res.json({
    userId: req.userId,
    status: runningSession ? 'in_session' : 'idle',
    currentSession: runningSession || null,
    lastActiveDate: profile?.last_active_date,
  });
});

// GET /api/v1/me/activity-log
router.get('/me/activity-log', requireAuth, async (req: Request, res: Response) => {
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
  const offset = parseInt(req.query.offset as string) || 0;

  const { data: events, error } = await supabaseAdmin
    .from('events')
    .select('*')
    .eq('user_id', req.userId)
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });

  res.json({ items: events, limit, offset });
});

export default router;
