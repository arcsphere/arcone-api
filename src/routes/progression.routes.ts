import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth } from '../middleware/auth';

const router = Router();

// POST /api/v1/progression/evaluate — Check if user is eligible for level up
router.post('/evaluate', requireAuth, async (req: Request, res: Response) => {
  const { data: profile } = await supabaseAdmin.from('profiles').select('*').eq('id', req.userId).single();
  if (!profile) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Profile not found' } });

  const currentLevel = profile.level;
  const nextLevel = currentLevel + 1;

  if (nextLevel > 13) {
    return res.json({ currentLevel, nextLevel: null, eligible: false, reason: 'Max level reached' });
  }

  // Load next level requirements
  const { data: levelConfig } = await supabaseAdmin
    .from('level_configs')
    .select('*')
    .eq('level_number', nextLevel)
    .single();

  if (!levelConfig) {
    return res.json({ currentLevel, nextLevel, eligible: false, reason: 'Level config not found' });
  }

  const missingFocusUnits = Math.max(0, levelConfig.focus_units_required - profile.focus_units);
  const missingStreak = Math.max(0, levelConfig.streak_target - profile.current_streak);

  const eligible = missingFocusUnits === 0 && missingStreak === 0;

  res.json({
    currentLevel,
    nextLevel,
    eligible,
    missing: eligible ? null : { focusUnits: missingFocusUnits, streak: missingStreak },
    requirements: {
      focusUnitsRequired: levelConfig.focus_units_required,
      streakTarget: levelConfig.streak_target,
    },
    current: {
      focusUnits: profile.focus_units,
      currentStreak: profile.current_streak,
    },
  });
});

// POST /api/v1/progression/level-up — Execute level up
router.post('/level-up', requireAuth, async (req: Request, res: Response) => {
  const { data: profile } = await supabaseAdmin.from('profiles').select('*').eq('id', req.userId).single();
  if (!profile) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Profile not found' } });

  const nextLevel = profile.level + 1;
  if (nextLevel > 13) {
    return res.status(400).json({ error: { code: 'MAX_LEVEL', message: 'Already at max level' } });
  }

  const { data: levelConfig } = await supabaseAdmin
    .from('level_configs')
    .select('*')
    .eq('level_number', nextLevel)
    .single();

  if (!levelConfig) {
    return res.status(400).json({ error: { code: 'CONFIG_MISSING', message: 'Next level config not found' } });
  }

  // Verify eligibility
  if (profile.focus_units < levelConfig.focus_units_required || profile.current_streak < levelConfig.streak_target) {
    return res.status(403).json({ error: { code: 'NOT_ELIGIBLE', message: 'Requirements not met' } });
  }

  // Level up!
  await supabaseAdmin.from('profiles').update({ level: nextLevel }).eq('id', req.userId);

  // Log event
  await supabaseAdmin.from('events').insert({
    user_id: req.userId,
    event_type: 'level_up',
    payload: { fromLevel: profile.level, toLevel: nextLevel, ceremony: levelConfig.ceremony_config },
  });

  res.json({
    previousLevel: profile.level,
    newLevel: nextLevel,
    title: levelConfig.title,
    ceremony: levelConfig.ceremony_config,
    newCapabilities: {
      now: levelConfig.now_capabilities,
      character: levelConfig.character_capabilities,
      games: levelConfig.enabled_game_ids,
      features: levelConfig.enabled_feature_ids,
      intelligence: levelConfig.intelligence_features,
    },
  });
});

// GET /api/v1/progression/streaks
router.get('/streaks', requireAuth, async (req: Request, res: Response) => {
  const { data: profile } = await supabaseAdmin.from('profiles').select('current_streak, longest_streak, streak_freezes_used, last_active_date').eq('id', req.userId).single();

  const { data: history } = await supabaseAdmin
    .from('streak_history')
    .select('*')
    .eq('user_id', req.userId)
    .order('date', { ascending: false })
    .limit(30);

  // Load freeze limit from economy config
  const { data: economy } = await supabaseAdmin.from('economy_config').select('global_max_freezes').eq('id', 1).single();

  res.json({
    currentStreak: profile?.current_streak ?? 0,
    longestStreak: profile?.longest_streak ?? 0,
    freezesUsed: profile?.streak_freezes_used ?? 0,
    freezesRemaining: (economy?.global_max_freezes ?? 3) - (profile?.streak_freezes_used ?? 0),
    lastActiveDate: profile?.last_active_date,
    history: history || [],
  });
});

export default router;
