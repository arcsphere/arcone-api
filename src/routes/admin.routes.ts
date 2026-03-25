import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth } from '../middleware/auth';
import { requireAdmin } from '../middleware/admin';

const router = Router();

// All admin routes require auth + admin check
router.use(requireAuth, requireAdmin);

// ─────────────────────────────────────────────────────────
// LEVEL MATRIX
// ─────────────────────────────────────────────────────────

// GET /api/v1/admin/levels/matrix
router.get('/levels/matrix', async (_req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin
    .from('level_configs')
    .select(`
      *,
      arcangel_configs:character_config_id (id, title),
      now_window_configs:now_config_id (id, title, mode),
      theme_configs:theme_config_id (id, title)
    `)
    .order('level_number');

  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });
  res.json({ rows: data });
});

// PUT /api/v1/admin/levels/:level
router.put('/levels/:level', async (req: Request, res: Response) => {
  const levelNumber = parseInt(req.params.level);
  const { error } = await supabaseAdmin
    .from('level_configs')
    .update(req.body)
    .eq('level_number', levelNumber);

  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });

  // Audit log
  await supabaseAdmin.from('audit_logs').insert({
    admin_id: req.userId,
    admin_name: req.userEmail,
    entity_type: 'level',
    entity_id: String(levelNumber),
    action: 'update',
    change_summary: `Updated level ${levelNumber} config`,
    new_value: req.body,
  });

  res.json({ updated: true, level: levelNumber });
});

// ─────────────────────────────────────────────────────────
// ENTITY CRUD — Generic pattern for all config entities
// ─────────────────────────────────────────────────────────

const ENTITY_TABLES: Record<string, string> = {
  characters: 'arcangel_configs',
  now: 'now_window_configs',
  games: 'game_configs',
  themes: 'theme_configs',
  features: 'feature_configs',
};

// GET /api/v1/admin/configs/:entity
router.get('/configs/:entity', async (req: Request, res: Response) => {
  const table = ENTITY_TABLES[req.params.entity];
  if (!table) return res.status(400).json({ error: { code: 'INVALID_ENTITY', message: `Unknown entity: ${req.params.entity}` } });

  const { data, error } = await supabaseAdmin.from(table).select('*').order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });
  res.json({ items: data });
});

// POST /api/v1/admin/configs/:entity
router.post('/configs/:entity', async (req: Request, res: Response) => {
  const table = ENTITY_TABLES[req.params.entity];
  if (!table) return res.status(400).json({ error: { code: 'INVALID_ENTITY', message: `Unknown entity: ${req.params.entity}` } });

  const { data, error } = await supabaseAdmin.from(table).insert(req.body).select().single();
  if (error) return res.status(500).json({ error: { code: 'CREATE_FAILED', message: error.message } });

  await supabaseAdmin.from('audit_logs').insert({
    admin_id: req.userId,
    admin_name: req.userEmail,
    entity_type: req.params.entity,
    entity_id: data.id,
    action: 'create',
    change_summary: `Created ${req.params.entity}: ${data.title || data.id}`,
    new_value: data,
  });

  res.json(data);
});

// PUT /api/v1/admin/configs/:entity/:id
router.put('/configs/:entity/:id', async (req: Request, res: Response) => {
  const table = ENTITY_TABLES[req.params.entity];
  if (!table) return res.status(400).json({ error: { code: 'INVALID_ENTITY', message: `Unknown entity: ${req.params.entity}` } });

  // Get current value for audit log
  const { data: previous } = await supabaseAdmin.from(table).select('*').eq('id', req.params.id).single();

  const { data, error } = await supabaseAdmin.from(table).update(req.body).eq('id', req.params.id).select().single();
  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });

  await supabaseAdmin.from('audit_logs').insert({
    admin_id: req.userId,
    admin_name: req.userEmail,
    entity_type: req.params.entity,
    entity_id: req.params.id,
    action: 'update',
    change_summary: `Updated ${req.params.entity}: ${req.params.id}`,
    previous_value: previous,
    new_value: data,
  });

  res.json(data);
});

// ─────────────────────────────────────────────────────────
// ECONOMY CONFIG (single-row)
// ─────────────────────────────────────────────────────────

// GET /api/v1/admin/configs/economy
router.get('/configs/economy', async (_req: Request, res: Response) => {
  const { data } = await supabaseAdmin.from('economy_config').select('*').eq('id', 1).single();
  res.json(data);
});

// PUT /api/v1/admin/configs/economy
router.put('/configs/economy', async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin.from('economy_config').update(req.body).eq('id', 1).select().single();
  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });

  await supabaseAdmin.from('audit_logs').insert({
    admin_id: req.userId, admin_name: req.userEmail,
    entity_type: 'economy', entity_id: '1', action: 'update',
    change_summary: 'Updated economy config', new_value: data,
  });

  res.json(data);
});

// ─────────────────────────────────────────────────────────
// PUBLISHING — Validate, snapshot, publish
// ─────────────────────────────────────────────────────────

// POST /api/v1/admin/configs/publish
router.post('/configs/publish', async (req: Request, res: Response) => {
  const { entityType, entityId } = req.body;

  const table = ENTITY_TABLES[entityType];
  if (!table) return res.status(400).json({ error: { code: 'INVALID_ENTITY', message: `Unknown entity: ${entityType}` } });

  // Get current entity
  const idColumn = entityType === 'levels' ? 'level_number' : 'id';
  const { data: entity } = await supabaseAdmin.from(table).select('*').eq(idColumn, entityId).single();
  if (!entity) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Entity not found' } });

  // TODO: Validate against Zod schema before publishing
  // const validation = schema.safeParse(entity);
  // if (!validation.success) return res.status(400).json({ error: validation.error });

  // Get next version number
  const { data: lastVersion } = await supabaseAdmin
    .from('config_versions')
    .select('version')
    .eq('entity_type', entityType)
    .eq('entity_id', String(entityId))
    .order('version', { ascending: false })
    .limit(1)
    .single();

  const nextVersion = (lastVersion?.version || 0) + 1;

  // Create snapshot
  await supabaseAdmin.from('config_versions').insert({
    entity_type: entityType,
    entity_id: String(entityId),
    version: nextVersion,
    snapshot: entity,
    published_by: req.userEmail!,
  });

  // Update entity status to published
  await supabaseAdmin.from(table).update({ status: 'published' }).eq(idColumn, entityId);

  // Audit log
  await supabaseAdmin.from('audit_logs').insert({
    admin_id: req.userId, admin_name: req.userEmail,
    entity_type: entityType, entity_id: String(entityId), action: 'publish',
    change_summary: `Published ${entityType} ${entityId} as v${nextVersion}`,
    new_value: entity,
  });

  res.json({ published: true, entityType, entityId, version: nextVersion });
});

// POST /api/v1/admin/configs/rollback
router.post('/configs/rollback', async (req: Request, res: Response) => {
  const { entityType, entityId, toVersion } = req.body;

  const table = ENTITY_TABLES[entityType];
  if (!table) return res.status(400).json({ error: { code: 'INVALID_ENTITY', message: `Unknown entity: ${entityType}` } });

  // Get the snapshot for the target version
  const { data: snapshot } = await supabaseAdmin
    .from('config_versions')
    .select('*')
    .eq('entity_type', entityType)
    .eq('entity_id', String(entityId))
    .eq('version', toVersion)
    .single();

  if (!snapshot) return res.status(404).json({ error: { code: 'NOT_FOUND', message: `Version ${toVersion} not found` } });

  // Restore the entity
  const idColumn = entityType === 'levels' ? 'level_number' : 'id';
  await supabaseAdmin.from(table).update(snapshot.snapshot).eq(idColumn, entityId);

  // Create a new version entry marking this as a rollback
  const { data: lastVersion } = await supabaseAdmin
    .from('config_versions')
    .select('version')
    .eq('entity_type', entityType)
    .eq('entity_id', String(entityId))
    .order('version', { ascending: false })
    .limit(1)
    .single();

  const nextVersion = (lastVersion?.version || 0) + 1;

  await supabaseAdmin.from('config_versions').insert({
    entity_type: entityType,
    entity_id: String(entityId),
    version: nextVersion,
    snapshot: snapshot.snapshot,
    published_by: req.userEmail!,
    rollback_of: snapshot.id,
  });

  await supabaseAdmin.from('audit_logs').insert({
    admin_id: req.userId, admin_name: req.userEmail,
    entity_type: entityType, entity_id: String(entityId), action: 'rollback',
    change_summary: `Rolled back ${entityType} ${entityId} to v${toVersion} (now v${nextVersion})`,
  });

  res.json({ rolledBack: true, fromVersion: toVersion, newVersion: nextVersion });
});

// ─────────────────────────────────────────────────────────
// USER MANAGEMENT
// ─────────────────────────────────────────────────────────

// GET /api/v1/admin/users
router.get('/users', async (req: Request, res: Response) => {
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
  const offset = parseInt(req.query.offset as string) || 0;
  const search = req.query.search as string;

  let query = supabaseAdmin
    .from('profiles')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (search) {
    query = query.or(`display_name.ilike.%${search}%,anonymous_name.ilike.%${search}%`);
  }

  const { data, count, error } = await query;
  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });

  res.json({ items: data, total: count, limit, offset });
});

// GET /api/v1/admin/users/:id
router.get('/users/:id', async (req: Request, res: Response) => {
  const { data: profile } = await supabaseAdmin.from('profiles').select('*').eq('id', req.params.id).single();
  if (!profile) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } });

  const { data: archangel } = await supabaseAdmin.from('archangel_state').select('*').eq('user_id', req.params.id).single();
  const { data: recentSessions } = await supabaseAdmin.from('now_sessions').select('*').eq('user_id', req.params.id).order('created_at', { ascending: false }).limit(10);
  const { data: inventory } = await supabaseAdmin.from('user_inventory').select('*, marketplace_items(*)').eq('user_id', req.params.id);

  res.json({ profile, archangel, recentSessions, inventory });
});

// POST /api/v1/admin/users/:id/force-level
router.post('/users/:id/force-level', async (req: Request, res: Response) => {
  const { level, reason } = req.body;

  const { error } = await supabaseAdmin.from('profiles').update({ level }).eq('id', req.params.id);
  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });

  await supabaseAdmin.from('audit_logs').insert({
    admin_id: req.userId, admin_name: req.userEmail,
    entity_type: 'user', entity_id: req.params.id, action: 'update',
    change_summary: `Forced level to ${level}. Reason: ${reason || 'none'}`,
  });

  await supabaseAdmin.from('events').insert({
    user_id: req.params.id, event_type: 'admin_force_level',
    payload: { level, reason, adminId: req.userId },
  });

  res.json({ userId: req.params.id, level, updated: true });
});

// POST /api/v1/admin/users/:id/cheat-units — Grant focus units for testing
router.post('/users/:id/cheat-units', async (req: Request, res: Response) => {
  const { amount } = req.body;

  const { data: profile } = await supabaseAdmin.from('profiles').select('focus_units').eq('id', req.params.id).single();
  if (!profile) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } });

  const newBalance = (profile.focus_units || 0) + amount;
  await supabaseAdmin.from('profiles').update({ focus_units: newBalance }).eq('id', req.params.id);

  await supabaseAdmin.from('economy_transactions').insert({
    user_id: req.params.id, amount, type: 'earn', source: 'admin_grant', reference_id: req.userId,
  });

  await supabaseAdmin.from('audit_logs').insert({
    admin_id: req.userId, admin_name: req.userEmail,
    entity_type: 'user', entity_id: req.params.id, action: 'update',
    change_summary: `Granted ${amount} focus units (testing)`,
  });

  res.json({ userId: req.params.id, granted: amount, newBalance });
});

// DELETE /api/v1/admin/users/:id
router.delete('/users/:id', async (req: Request, res: Response) => {
  const mode = req.body.mode || 'soft';

  if (mode === 'hard') {
    // Hard delete — remove from auth and cascade deletes profiles + all data
    const { error } = await supabaseAdmin.auth.admin.deleteUser(req.params.id);
    if (error) return res.status(500).json({ error: { code: 'DELETE_FAILED', message: error.message } });
  } else {
    // Soft delete — just mark profile, don't remove auth
    await supabaseAdmin.from('profiles').update({ display_name: '[deleted]', preferences: {} }).eq('id', req.params.id);
  }

  await supabaseAdmin.from('audit_logs').insert({
    admin_id: req.userId, admin_name: req.userEmail,
    entity_type: 'user', entity_id: req.params.id, action: 'delete',
    change_summary: `${mode} deleted user ${req.params.id}`,
  });

  res.json({ userId: req.params.id, deleted: true, mode });
});

// ─────────────────────────────────────────────────────────
// DASHBOARD & ANALYTICS
// ─────────────────────────────────────────────────────────

// GET /api/v1/admin/dashboard
router.get('/dashboard', async (_req: Request, res: Response) => {
  // Total users
  const { count: totalUsers } = await supabaseAdmin.from('profiles').select('*', { count: 'exact', head: true });

  // Active today
  const today = new Date().toISOString().split('T')[0];
  const { count: activeToday } = await supabaseAdmin.from('streak_history').select('*', { count: 'exact', head: true }).eq('date', today);

  // Running sessions
  const { count: runningSessions } = await supabaseAdmin.from('now_sessions').select('*', { count: 'exact', head: true }).eq('status', 'running');

  // Sessions today
  const { count: sessionsToday } = await supabaseAdmin.from('now_sessions').select('*', { count: 'exact', head: true }).gte('created_at', `${today}T00:00:00Z`);

  // Recent audit logs
  const { data: recentChanges } = await supabaseAdmin.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(10);

  // Level distribution
  const { data: levelDist } = await supabaseAdmin.from('profiles').select('level');
  const distribution: Record<number, number> = {};
  (levelDist || []).forEach(p => {
    distribution[p.level] = (distribution[p.level] || 0) + 1;
  });

  // Economy
  const { data: economy } = await supabaseAdmin.from('economy_config').select('*').eq('id', 1).single();

  res.json({
    totalUsers: totalUsers || 0,
    activeToday: activeToday || 0,
    runningSessions: runningSessions || 0,
    sessionsToday: sessionsToday || 0,
    levelDistribution: distribution,
    economy,
    recentChanges: recentChanges || [],
  });
});

// GET /api/v1/admin/analytics/retention
router.get('/analytics/retention', async (req: Request, res: Response) => {
  // Simple retention: for each cohort week, how many users were active in subsequent weeks
  // TODO: Implement proper cohort analysis via Supabase RPC
  const { data: users } = await supabaseAdmin
    .from('profiles')
    .select('id, created_at')
    .order('created_at')
    .limit(1000);

  const { data: streaks } = await supabaseAdmin
    .from('streak_history')
    .select('user_id, date')
    .order('date');

  // Return raw data for client-side cohort calculation in MVP
  res.json({
    users: users || [],
    activity: streaks || [],
    note: 'Client-side cohort calculation for MVP. Server-side RPC coming.',
  });
});

// GET /api/v1/admin/analytics/progression
router.get('/analytics/progression', async (_req: Request, res: Response) => {
  const { data: profiles } = await supabaseAdmin.from('profiles').select('level, created_at, focus_units, current_streak');

  const byLevel: Record<number, { count: number; avgFocusUnits: number; avgStreak: number }> = {};

  (profiles || []).forEach(p => {
    if (!byLevel[p.level]) byLevel[p.level] = { count: 0, avgFocusUnits: 0, avgStreak: 0 };
    byLevel[p.level].count++;
    byLevel[p.level].avgFocusUnits += p.focus_units || 0;
    byLevel[p.level].avgStreak += p.current_streak || 0;
  });

  // Average out
  Object.keys(byLevel).forEach(k => {
    const level = byLevel[Number(k)];
    if (level.count > 0) {
      level.avgFocusUnits = Math.round(level.avgFocusUnits / level.count);
      level.avgStreak = Math.round(level.avgStreak / level.count * 10) / 10;
    }
  });

  res.json({ byLevel });
});

// ─────────────────────────────────────────────────────────
// APP SETTINGS
// ─────────────────────────────────────────────────────────

router.get('/settings', async (_req: Request, res: Response) => {
  const { data } = await supabaseAdmin.from('app_settings').select('*').eq('id', 1).single();
  res.json(data);
});

router.put('/settings', async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin.from('app_settings').update(req.body).eq('id', 1).select().single();
  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });
  res.json(data);
});

export default router;
