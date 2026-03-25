import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth, optionalAuth } from '../middleware/auth';

const router = Router();

// POST /api/v1/tasks
router.post('/', optionalAuth, async (req: Request, res: Response) => {
  const { title, bucket, sessionId, sortOrder } = req.body;

  if (!req.userId) {
    // Transient task for fully anonymous users — return shape only, no persistence
    return res.json({ id: `tmp_${Date.now()}`, title, bucket: bucket || 'now', status: 'pending', transient: true });
  }

  const { data, error } = await supabaseAdmin
    .from('tasks')
    .insert({
      user_id: req.userId,
      session_id: sessionId || null,
      title,
      bucket: bucket || 'now',
      sort_order: sortOrder || 0,
    })
    .select()
    .single();

  if (error) return res.status(500).json({ error: { code: 'CREATE_FAILED', message: error.message } });

  res.json(data);
});

// GET /api/v1/tasks
router.get('/', requireAuth, async (req: Request, res: Response) => {
  const { sessionId, bucket, status } = req.query;

  let query = supabaseAdmin
    .from('tasks')
    .select('*')
    .eq('user_id', req.userId)
    .order('sort_order')
    .order('created_at', { ascending: false });

  if (sessionId) query = query.eq('session_id', sessionId);
  if (bucket) query = query.eq('bucket', bucket);
  if (status) query = query.eq('status', status);

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });

  res.json({ items: data });
});

// PATCH /api/v1/tasks/:id
router.patch('/:id', requireAuth, async (req: Request, res: Response) => {
  const updates: Record<string, any> = {};
  if (req.body.title !== undefined) updates.title = req.body.title;
  if (req.body.status !== undefined) updates.status = req.body.status;
  if (req.body.bucket !== undefined) updates.bucket = req.body.bucket;
  if (req.body.sortOrder !== undefined) updates.sort_order = req.body.sortOrder;

  const { data, error } = await supabaseAdmin
    .from('tasks')
    .update(updates)
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .select()
    .single();

  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });

  // If task completed, log event and trigger ArchAngel encouragement
  if (req.body.status === 'done') {
    await supabaseAdmin.from('events').insert({
      user_id: req.userId,
      event_type: 'task_completed',
      payload: { taskId: req.params.id },
    });

    // TODO: Generate encouragement from ArchAngel config
  }

  res.json(data);
});

// DELETE /api/v1/tasks/:id
router.delete('/:id', requireAuth, async (req: Request, res: Response) => {
  const { error } = await supabaseAdmin
    .from('tasks')
    .delete()
    .eq('id', req.params.id)
    .eq('user_id', req.userId);

  if (error) return res.status(500).json({ error: { code: 'DELETE_FAILED', message: error.message } });

  res.json({ deleted: true });
});

export default router;
