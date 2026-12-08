/**
 * Applique les migrations SQL du répertoire drizzle/ à la base de production.
 * Sur Railway, il est lancé au démarrage du service (pnpm railway-start), avant le serveur,
 * avec accès au réseau privé où se trouve la base. Les migrations déjà appliquées sont ignorées.
 * En local, sans DATABASE_URL, il ne fait rien : PGlite applique ses migrations au démarrage.
 */
import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { Pool } from 'pg'

const url = process.env.DATABASE_URL

if (!url) {
  // Sur Railway, la base est obligatoire : mieux vaut arrêter le déploiement ici qu'après.
  if (process.env.RAILWAY_ENVIRONMENT_ID) {
    console.error(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: syntaxe des références de Railway
      'DATABASE_URL est absente : ajoutez DATABASE_URL=${{Postgres.DATABASE_URL}} aux variables du service.',
    )
    process.exit(1)
  }
  console.log('DATABASE_URL absente : migrations ignorées (PGlite est migré au démarrage).')
  process.exit(0)
}

console.log(`Migrations vers ${new URL(url).host}…`)
const pool = new Pool({ connectionString: url })
await migrate(drizzle(pool), { migrationsFolder: 'drizzle' })
await pool.end()
console.log('Migrations appliquées.')
