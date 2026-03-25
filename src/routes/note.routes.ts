import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth, optionalAuth } from '../middleware/auth';

const router = Router();

// POST /api/v1/notes
router.post('/', optionalAuth, async (req: Request, res: Response) => {
  const { content, sessionId } = req.body;

  if (!req.userId) {
    return res.json({ id: `tmp_${Date.now()}`, content, transient: true });
  }

  const { data, error } = await supabaseAdmin
    .from('notes')
    .insert({ user_id: req.userId, session_id: sessionId || null, content })
    .select()
    .single();

  if (error) return res.status(500).json({ error: { code: 'CREATE_FAILED', message: error.message } });
  res.json(data);
});

// GET /api/v1/notes
router.get('/', requireAuth, async (req: Request, res: Response) => {
  let query = supabaseAdmin.from('notes').select('*').eq('user_id', req.userId).order('created_at', { ascending: false });
  if (req.query.sessionId) query = query.eq('session_id', req.query.sessionId);

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: { code: 'QUERY_FAILED', message: error.message } });
  res.json({ items: data });
});

// PATCH /api/v1/notes/:id
router.patch('/:id', requireAuth, async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin
    .from('notes')
    .update({ content: req.body.content })
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .select()
    .single();

  if (error) return res.status(500).json({ error: { code: 'UPDATE_FAILED', message: error.message } });
  res.json(data);
});

// DELETE /api/v1/notes/:id
router.delete('/:id', requireAuth, async (req: Request, res: Response) => {
  const { error } = await supabaseAdmin.from('notes').delete().eq('id', req.params.id).eq('user_id', req.userId);
  if (error) return res.status(500).json({ error: { code: 'DELETE_FAILED', message: error.message } });
  res.json({ deleted: true });
});

export default router;
