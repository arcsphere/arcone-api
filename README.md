# ArcOne API Server — Scaffold

## Directory Structure

```
apps/api/
├── package.json
├── tsconfig.json
├── .env.example
├── src/
│   ├── index.ts                    # Entry point — Express server
│   ├── config/
│   │   └── supabase.ts             # Supabase client init
│   ├── middleware/
│   │   ├── auth.ts                 # JWT validation via Supabase
│   │   ├── admin.ts                # Admin-only route guard
│   │   └── error-handler.ts        # Global error handling
│   ├── routes/
│   │   ├── auth.routes.ts
│   │   ├── user.routes.ts
│   │   ├── now-session.routes.ts
│   │   ├── task.routes.ts
│   │   ├── note.routes.ts
│   │   ├── intelligence.routes.ts
│   │   ├── game.routes.ts
│   │   ├── archangel.routes.ts
│   │   ├── progression.routes.ts
│   │   ├── economy.routes.ts
│   │   ├── config.routes.ts
│   │   ├── events.routes.ts
│   │   ├── sync.routes.ts
│   │   └── admin.routes.ts
│   ├── services/
│   │   ├── auth.service.ts
│   │   ├── session.service.ts
│   │   ├── task.service.ts
│   │   ├── note.service.ts
│   │   ├── intelligence.service.ts
│   │   ├── game.service.ts
│   │   ├── archangel.service.ts
│   │   ├── progression.service.ts
│   │   ├── economy.service.ts
│   │   ├── streak.service.ts
│   │   └── event.service.ts
│   └── types/
│       └── index.ts                # Shared types (import from packages/types later)
```
