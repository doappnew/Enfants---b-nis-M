import 'dotenv/config';
const isProd = process.env.NODE_ENV === 'production';
function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Variable d'environnement manquante : ${name}`);
  return v;
}
export const config = {
  isProd,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: req('DATABASE_URL', 'postgres://postgres@localhost:5433/enfants_benis'),
  jwtSecret: req('JWT_SECRET', isProd ? undefined : 'dev-only-secret-change-me-dev-only-secret'),
  apiRateLimitPerMinute: Number(process.env.API_RATE_LIMIT ?? 300),
  sessionTtlHours: Number(process.env.SESSION_TTL_HOURS ?? 12),
  clientOrigins: (process.env.CLIENT_ORIGINS ?? 'http://localhost:5173').split(',').map((s) => s.trim()),
  storageDir: process.env.STORAGE_DIR ?? './storage',
  /** full : développement/tests (tout actif) ; pi : application exposée à Pi (parents, connexion Pi seule) ; backoffice : personnel (e-mail, sans Pi). */
  // Unité des montants de la comptabilité : FCFA (réel) ou PI (phase de test : les tarifs sont saisis directement en Pi, 1 unité = 1 Pi).
  accountingUnit: (process.env.ACCOUNTING_UNIT === 'PI' ? 'PI' : 'FCFA') as 'FCFA' | 'PI',
  /** Connexion par e-mail/mot de passe : supprimée. Réactivable seulement par le propriétaire (variable d'hébergement) pour dépanner. */
  passwordLogin: process.env.ALLOW_PASSWORD_LOGIN === 'true',
  appSurface: (process.env.APP_SURFACE ?? 'full') as 'full' | 'pi' | 'backoffice',
  pi: {
    network: 'mainnet' as const, // application Mainnet : réseau Pi réel
    apiKey: process.env.PI_API_KEY ?? '', // serveur uniquement : ne jamais exposer, ne jamais journaliser
    apiBase: (process.env.PI_API_BASE ?? 'https://api.minepi.com/v2').replace(/\/$/, ''),
    appWallet: process.env.PI_APP_WALLET ?? '', // adresse publique G… (facultatif : si présente, vérifiée sur chaque paiement)
    validationKey: process.env.PI_VALIDATION_KEY ?? '',
  },
};
if (!['full', 'pi', 'backoffice'].includes(config.appSurface)) throw new Error('APP_SURFACE doit valoir full, pi ou backoffice');
const migrationOnly = (process.argv[1] ?? '').endsWith('migrate.js') || (process.argv[1] ?? '').endsWith('migrate.ts');
if (isProd && !migrationOnly && config.appSurface !== 'backoffice' && !config.pi.apiKey) throw new Error('PI_API_KEY est obligatoire en production sur la surface Pi');
/** Le SDK ne peut parler à Pi que si un réseau cohérent est choisi : la clé d'un réseau ne sert jamais à l'autre. */
export const piEnabledOnThisSurface = () => config.appSurface !== 'backoffice';
if (isProd && config.jwtSecret.length < 32) throw new Error('JWT_SECRET trop court (32 caractères minimum)');
