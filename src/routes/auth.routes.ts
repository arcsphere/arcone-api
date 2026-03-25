import { Router, Request, Response } from 'express';
import { supabaseAdmin } from '../config/supabase';
import { requireAuth } from '../middleware/auth';

const router = Router();

// POST /api/v1/auth/register
router.post('/register', async (req: Request, res: Response) => {
  const { email, password, displayName } = req.body;

  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password,
    email_confirm: true, // Auto-confirm for MVP
    user_metadata: { display_name: displayName },
  });

  if (error) return res.status(400).json({ error: { code: 'REGISTER_FAILED', message: error.message } });

  // Sign in immediately to get a session token
  const { data: session, error: signInError } = await supabaseAdmin.auth.signInWithPassword({ email, password });
  if (signInError) return res.status(400).json({ error: { code: 'SIGNIN_FAILED', message: signInError.message } });

  // Update display name in profiles
  await supabaseAdmin.from('profiles').update({ display_name: displayName }).eq('id', data.user.id);

  res.json({
    user: { id: data.user.id, displayName },
    token: session.session?.access_token,
    refreshToken: session.session?.refresh_token,
  });
});

// POST /api/v1/auth/login
router.post('/login', async (req: Request, res: Response) => {
  const { email, password } = req.body;

  const { data, error } = await supabaseAdmin.auth.signInWithPassword({ email, password });

  if (error) return res.status(401).json({ error: { code: 'LOGIN_FAILED', message: error.message } });

  const { data: profile } = await supabaseAdmin.from('profiles').select('*').eq('id', data.user?.id).single();

  res.json({
    user: {
      id: data.user?.id,
      displayName: profile?.display_name,
      level: profile?.level ?? -3,
    },
    token: data.session?.access_token,
    refreshToken: data.session?.refresh_token,
  });
});

// POST /api/v1/auth/guest
router.post('/guest', async (req: Request, res: Response) => {
  // Supabase anonymous sign-in
  const { data, error } = await supabaseAdmin.auth.signInAnonymously();

  if (error) return res.status(400).json({ error: { code: 'GUEST_FAILED', message: error.message } });

  // Generate anonymous name
  const adjectives = ['curious', 'quiet', 'swift', 'bold', 'gentle', 'bright', 'calm', 'keen'];
  const animals = ['crow', 'fox', 'owl', 'wolf', 'hawk', 'bear', 'deer', 'hare'];
  const anonName = `${adjectives[Math.floor(Math.random() * adjectives.length)]} ${animals[Math.floor(Math.random() * animals.length)]}`;

  // Update profile with anonymous name
  if (data.user) {
    await supabaseAdmin.from('profiles')
      .update({ anonymous_name: anonName, is_guest: true })
      .eq('id', data.user.id);
  }

  res.json({
    guestUser: {
      id: data.user?.id,
      anonymousName: anonName,
    },
    token: data.session?.access_token,
    refreshToken: data.session?.refresh_token,
  });
});

// POST /api/v1/auth/adopt-guest — Convert guest to registered user
router.post('/adopt-guest', requireAuth, async (req: Request, res: Response) => {
  if (!req.isGuest) {
    return res.status(400).json({ error: { code: 'NOT_GUEST', message: 'User is already registered' } });
  }

  const { email, password, displayName } = req.body;

  // Link email/password to the anonymous account
  const { error } = await supabaseAdmin.auth.admin.updateUserById(req.userId!, {
    email,
    password,
    email_confirm: true,
  });

  if (error) return res.status(400).json({ error: { code: 'ADOPT_FAILED', message: error.message } });

  // Update profile
  await supabaseAdmin.from('profiles')
    .update({ display_name: displayName, is_guest: false })
    .eq('id', req.userId);

  res.json({ user: { id: req.userId }, adopted: true });
});

// POST /api/v1/auth/refresh
router.post('/refresh', async (req: Request, res: Response) => {
  const { refreshToken } = req.body;

  const { data, error } = await supabaseAdmin.auth.refreshSession({ refresh_token: refreshToken });

  if (error) return res.status(401).json({ error: { code: 'REFRESH_FAILED', message: error.message } });

  res.json({
    token: data.session?.access_token,
    refreshToken: data.session?.refresh_token,
  });
});

// POST /api/v1/auth/logout
router.post('/logout', requireAuth, async (req: Request, res: Response) => {
  // Supabase doesn't have server-side session invalidation in the same way
  // The client should discard the token. For extra security, we can sign out via admin API.
  res.json({ loggedOut: true });
});

export default router;
