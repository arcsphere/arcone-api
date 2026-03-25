import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { errorHandler } from './middleware/error-handler';

import authRoutes from './routes/auth.routes';
import userRoutes from './routes/user.routes';
import nowSessionRoutes from './routes/now-session.routes';
import taskRoutes from './routes/task.routes';
import noteRoutes from './routes/note.routes';
import intelligenceRoutes from './routes/intelligence.routes';
import gameRoutes from './routes/game.routes';
import archangelRoutes from './routes/archangel.routes';
import progressionRoutes from './routes/progression.routes';
import economyRoutes from './routes/economy.routes';
import configRoutes from './routes/config.routes';
import eventsRoutes from './routes/events.routes';
import syncRoutes from './routes/sync.routes';
import adminRoutes from './routes/admin.routes';

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:3000' }));
app.use(express.json({ limit: '1mb' }));

// Health check (no auth)
app.get('/api/v1/health', (_req, res) => {
  res.json({ status: 'ok', version: '0.1.0', timestamp: new Date().toISOString() });
});

// Routes
app.use('/api/v1/auth',         authRoutes);
app.use('/api/v1',              userRoutes);        // /me, /users/:id
app.use('/api/v1/now',          nowSessionRoutes);   // /sessions, /sequences
app.use('/api/v1/tasks',        taskRoutes);
app.use('/api/v1/notes',        noteRoutes);
app.use('/api/v1/intelligence', intelligenceRoutes);
app.use('/api/v1/games',        gameRoutes);
app.use('/api/v1/archangel',    archangelRoutes);
app.use('/api/v1/progression',  progressionRoutes);
app.use('/api/v1/economy',      economyRoutes);
app.use('/api/v1/config',       configRoutes);
app.use('/api/v1/events',       eventsRoutes);
app.use('/api/v1/sync',         syncRoutes);
app.use('/api/v1/admin',        adminRoutes);

// Global error handler
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`ArcOne API running on port ${PORT}`);
});

export default app;
