import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { optionalAuth, requireAuth } from '../middleware/auth';

const router = Router();

// GET /api/v1/config/manifest — Current config versions
router.get('/manifest', async (_req: Request, res: Response) => {
  // Get latest published version for each entity type
  const { data: versions } = await supabaseAdmin
    .from('config_versions')
    .select('entity_type, entity_id, version, published_at')
    .order('published_at', { ascending: false });

  // Group by entity type, take latest per entity
  const manifest: Record<string, any[]> = {};
  const seen = new Set<string>();

  for (const v of versions || []) {
    const key = `${v.entity_type}:${v.entity_id}`;
    if (!seen.has(key)) {
      seen.add(key);
      if (!manifest[v.entity_type]) manifest[v.entity_type] = [];
      manifest[v.entity_type].push({ id: v.entity_id, version: v.version, publishedAt: v.published_at });
    }
  }

  res.json({ manifest, generatedAt: new Date().toISOString() });
});

// GET /api/v1/config/levels/:level — Level config bundle
router.get('/levels/:level', async (req: Request, res: Response) => {
  const levelNumber = parseInt(req.params.level);

  const { data, error } = await supabaseAdmin
    .from('level_configs')
    .select(`
      *,
      arcangel_configs:character_config_id (*),
      now_window_configs:now_config_id (*),
      theme_configs:theme_config_id (*)
    `)
    .eq('level_number', levelNumber)
    .single();

  if (error || !data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Level config not found' } });

  res.json(data);
});

// GET /api/v1/config/games/:id — Game definition
router.get('/games/:id', async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin
    .from('game_configs')
    .select('*')
    .eq('id', req.params.id)
    .eq('status', 'published')
    .single();

  if (error || !data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Game config not found' } });
  res.json(data);
});

// GET /api/v1/config/themes/:id — Theme tokens
router.get('/themes/:id', async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin
    .from('theme_configs')
    .select('*')
    .eq('id', req.params.id)
    .single();

  if (error || !data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Theme not found' } });
  res.json(data);
});

// GET /api/v1/config/features — Feature flags resolved for current user's level
router.get('/features', optionalAuth, async (req: Request, res: Response) => {
  let userLevel = -3;

  if (req.userId) {
    const { data: profile } = await supabaseAdmin.from('profiles').select('level').eq('id', req.userId).single();
    userLevel = profile?.level ?? -3;
  }

  // Get all active features
  const { data: features } = await supabaseAdmin
    .from('feature_configs')
    .select('*')
    .eq('is_active', true)
    .eq('status', 'published');

  // Get the level config to see which features are enabled at this level
  const { data: levelConfig } = await supabaseAdmin
    .from('level_configs')
    .select('enabled_feature_ids')
    .eq('level_number', userLevel)
    .single();

  const enabledIds = new Set(levelConfig?.enabled_feature_ids || []);

  const resolved = (features || []).map(f => ({
    id: f.id,
    key: f.key,
    title: f.title,
    type: f.type,
    domain: f.domain,
    enabled: enabledIds.has(f.id),
    props: f.configurable_props,
  }));

  res.json({ level: userLevel, features: resolved });
});

// GET /api/v1/config/now/:mode — NOW Window config for a specific mode
router.get('/now/:mode', async (req: Request, res: Response) => {
  const mode = req.params.mode;
  if (!['lite', 'focus', 'flow'].includes(mode)) {
    return res.status(400).json({ error: { code: 'INVALID_MODE', message: 'Mode must be lite, focus, or flow' } });
  }

  const { data, error } = await supabaseAdmin
    .from('now_window_configs')
    .select('*')
    .eq('mode', mode)
    .eq('is_active', true)
    .eq('status', 'published')
    .limit(1)
    .single();

  if (error || !data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: `No published config for ${mode} mode` } });
  res.json(data);
});

export default router;
