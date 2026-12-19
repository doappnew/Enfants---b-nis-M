import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { sql } from 'drizzle-orm';
import { db } from './db/index.js';
import { setAccountingUnit } from './lib/money.js';
import { errorHandler } from './lib/errors.js';
import { authenticate } from './middleware/auth.js';
import { apiLimiter, originCheck } from './middleware/security.js';
import { authRouter } from './routes/auth.js';
import { publicRouter } from './routes/public.js';
import { schoolsRouter } from './routes/schools.js';
import { structureRouter } from './routes/structure.js';
import { usersRouter } from './routes/users.js';
import { studentsRouter } from './routes/students.js';
import { applicationsRouter } from './routes/applications.js';
import { documentsRouter } from './routes/documents.js';
import { pedagogyRouter } from './routes/pedagogy.js';
import { teachingRouter } from './routes/teaching.js';
import { reportsRouter } from './routes/reports.js';
import { familyRouter } from './routes/family.js';
import { financeRouter } from './routes/finance.js';
import { piRouter } from './routes/pi.js';
import { messagesRouter } from './routes/messages.js';
import { exportsRouter } from './routes/exports.js';
import { galleryRouter, publicGalleryRouter } from './routes/gallery.js';
import { publicShopRouter, shopRouter } from './routes/shop.js';
import { directoryRouter } from './routes/directory.js';
import { adminRouter, contentRouter, notificationsRouter } from './routes/admin.js';

export function createApp() {
  setAccountingUnit(config.accountingUnit);
  const app = express();
  app.set('trust proxy', config.isProd ? 1 : false);
  app.disable('x-powered-by');
  // CSP et en-têtes cross-origin désactivés pour le diagnostic de la connexion Pi.
  // À rétablir avec une CSP validée dans le Pi Browser avant l'ouverture au public.
  app.use(helmet({
    contentSecurityPolicy: false,
    frameguard: false,
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: false,
    crossOriginResourcePolicy: false,
  }));
  app.use(cors({ origin: config.clientOrigins, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use('/api', apiLimiter, originCheck);

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  // Disponibilité réelle (base de données jointe) : à utiliser comme contrôle de santé de l'hébergeur.
  app.get('/api/ready', async (_req, res) => { try { await db.execute(sql`select 1`); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); } });
  // Vérification de propriété du domaine exigée par le Developer Portal de Pi (contenu fourni par le portail).
  app.get('/validation-key.txt', (_req, res) => (config.pi.validationKey ? res.type('text/plain').send(config.pi.validationKey) : res.status(404).end()));
  app.use('/api/auth', authRouter);
  // Sans connexion Pi, aucune donnée de l'application n'est lisible : seuls la configuration (affichage du bouton Pi)
  // et les fichiers images servis directement aux balises <img> restent ouverts.
  app.use('/api/public', (req, res, next) => (req.path === '/config' || /\/file$/.test(req.path) ? next() : authenticate(req, res, next)));
  app.use('/api/public/gallery', publicGalleryRouter);
  app.use('/api/public/shop', publicShopRouter);
  app.use('/api/public', publicRouter);

  // Tout ce qui suit exige une session valide ; les permissions sont vérifiées route par route.
  app.use('/api', authenticate);
  app.use('/api/schools', schoolsRouter);
  app.use('/api/structure', structureRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/students', studentsRouter);
  app.use('/api/applications', applicationsRouter);
  app.use('/api/documents', documentsRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/content/media', galleryRouter);
  app.use('/api/shop', shopRouter);
  app.use('/api/directory', directoryRouter);
  app.use('/api/content', contentRouter);
  app.use('/api/pedagogy', pedagogyRouter);
  app.use('/api/teaching', teachingRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/family', familyRouter);
  app.use('/api/finance', financeRouter);
  app.use('/api/pi', piRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/exports', exportsRouter);

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Route introuvable.' }));
  app.use(errorHandler);
  // Site (client) servi par le même service : un seul déploiement par surface.
  const dist = path.resolve(process.cwd(), '../client/dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: '1h', setHeaders: (res, f) => { if (f.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); } }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  return app;
}
