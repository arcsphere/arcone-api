import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth } from '../middleware/auth';

const router = Router();

// ─────────────────────────────────────────────────────────
// LLM Helper — Replace with your preferred LLM provider
// This uses OpenAI-compatible API. Swap for Anthropic if needed.
// ─────────────────────────────────────────────────────────
async function callLLM(systemPrompt: string, userPrompt: string): Promise<string> {
  // TODO: Replace with actual LLM call
  // For now, return a structured mock response
  // In production: use OpenAI, Anthropic, or any provider
  console.log('[LLM Mock]', { systemPrompt: systemPrompt.slice(0, 50), userPrompt: userPrompt.slice(0, 50) });

  // Mock delay
  await new Promise(r => setTimeout(r, 200));

  return JSON.stringify({
    _mock: true,
    _note: 'Replace callLLM() with actual provider. This is scaffold output.',
  });
}

// Save intelligence result to DB
async function saveResult(userId: string, sessionId: string | null, type: string, sourceText: string, rawOutput: string, interpretedOutput: any) {
  await supabaseAdmin.from('intelligence_results').insert({
    user_id: userId,
    session_id: sessionId,
    type,
    source_text: sourceText,
    raw_output: rawOutput,
    interpreted_output: interpretedOutput,
  });
}

// POST /api/v1/intelligence/task-breakdown
router.post('/task-breakdown', requireAuth, async (req: Request, res: Response) => {
  const { sourceText, context } = req.body;

  const systemPrompt = `You are a focus assistant. Break down the following text into specific, actionable tasks. 
Return JSON: { "tasks": [{ "title": "string", "bucket": "now"|"later", "priority": "high"|"medium"|"low" }] }
Only return JSON, no other text.`;

  const rawOutput = await callLLM(systemPrompt, sourceText);

  let interpreted;
  try {
    interpreted = JSON.parse(rawOutput);
  } catch {
    interpreted = { tasks: [], parseError: true };
  }

  await saveResult(req.userId!, context?.sessionId, 'task_breakdown', sourceText, rawOutput, interpreted);

  res.json({
    items: interpreted.tasks || [],
    rawOutput,
    interpretedOutput: interpreted,
  });
});

// POST /api/v1/intelligence/now-later
router.post('/now-later', requireAuth, async (req: Request, res: Response) => {
  const { sourceText } = req.body;

  const systemPrompt = `You are a focus assistant. Classify the following items into "now" (do immediately) and "later" (defer). 
Return JSON: { "now": [{ "title": "string" }], "later": [{ "title": "string" }] }
Only return JSON, no other text.`;

  const rawOutput = await callLLM(systemPrompt, sourceText);
  let interpreted;
  try { interpreted = JSON.parse(rawOutput); } catch { interpreted = { now: [], later: [] }; }

  await saveResult(req.userId!, null, 'now_later', sourceText, rawOutput, interpreted);

  res.json({ now: interpreted.now || [], later: interpreted.later || [], rawOutput });
});

// POST /api/v1/intelligence/eisenhower
router.post('/eisenhower', requireAuth, async (req: Request, res: Response) => {
  const { tasks } = req.body;
  const sourceText = JSON.stringify(tasks);

  const systemPrompt = `Classify these tasks into the Eisenhower Matrix.
Return JSON: { "urgentImportant": [], "importantNotUrgent": [], "urgentNotImportant": [], "neither": [] }
Each item is { "title": "string" }. Only return JSON.`;

  const rawOutput = await callLLM(systemPrompt, sourceText);
  let interpreted;
  try { interpreted = JSON.parse(rawOutput); } catch { interpreted = { urgentImportant: [], importantNotUrgent: [], urgentNotImportant: [], neither: [] }; }

  await saveResult(req.userId!, null, 'eisenhower', sourceText, rawOutput, interpreted);

  res.json(interpreted);
});

// POST /api/v1/intelligence/implementation-plan
router.post('/implementation-plan', requireAuth, async (req: Request, res: Response) => {
  const { goal, constraints } = req.body;
  const sourceText = JSON.stringify({ goal, constraints });

  const systemPrompt = `Create an implementation plan for the following goal with the given constraints.
Return JSON: { "milestones": [{ "title": "string", "tasks": ["string"], "estimatedDays": number }] }
Only return JSON.`;

  const rawOutput = await callLLM(systemPrompt, sourceText);
  let interpreted;
  try { interpreted = JSON.parse(rawOutput); } catch { interpreted = { milestones: [] }; }

  await saveResult(req.userId!, null, 'implementation_plan', sourceText, rawOutput, interpreted);

  res.json({ milestones: interpreted.milestones || [], rawOutput });
});

// POST /api/v1/intelligence/voice-ingest
router.post('/voice-ingest', requireAuth, async (req: Request, res: Response) => {
  const { transcript } = req.body;

  const systemPrompt = `Parse this voice transcript into structured output.
Return JSON: { "tasks": [{ "title": "string", "bucket": "now"|"later" }], "notes": [{ "content": "string" }] }
Only return JSON.`;

  const rawOutput = await callLLM(systemPrompt, transcript);
  let interpreted;
  try { interpreted = JSON.parse(rawOutput); } catch { interpreted = { tasks: [], notes: [] }; }

  await saveResult(req.userId!, null, 'voice_ingest', transcript, rawOutput, interpreted);

  res.json({
    tasks: interpreted.tasks || [],
    notes: interpreted.notes || [],
    now: (interpreted.tasks || []).filter((t: any) => t.bucket === 'now'),
    later: (interpreted.tasks || []).filter((t: any) => t.bucket === 'later'),
  });
});

// GET /api/v1/intelligence/results/:id
router.get('/results/:id', requireAuth, async (req: Request, res: Response) => {
  const { data, error } = await supabaseAdmin
    .from('intelligence_results')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (error || !data) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Result not found' } });
  res.json(data);
});

export default router;
