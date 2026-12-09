import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import type { Db } from '../db/client'
import type { AuthPort } from './port'
import { account, rateLimit, session, user, verification } from './schema'

/** Vrai lorsque l'application est hébergée sur Railway, qui définit cette variable. */
const onRailway = Boolean(process.env.RAILWAY_ENVIRONMENT_ID)

/**
 * Domaine public attribué par Railway au service, sans le préfixe https://.
 * Il reste autorisé même lorsqu'un domaine personnalisé est déclaré dans BETTER_AUTH_URL.
 */
function railwayOrigins(): string[] {
  const host = process.env.RAILWAY_PUBLIC_DOMAIN
  return host ? [`https://${host}`] : []
}

/**
 * Adresse publique de l'application.
 * 1. BETTER_AUTH_URL, si elle est définie (domaine personnalisé) ;
 * 2. sur Railway, le domaine public du service ;
 * 3. en local, http://localhost:3000.
 */
function resolveBaseUrl(): string {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL
  if (process.env.RAILWAY_PUBLIC_DOMAIN) return `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
  return 'http://localhost:3000'
}

/**
 * Secret qui signe les cookies de session.
 * En production, il est obligatoire : son absence empêche le démarrage.
 * En développement, une valeur fixe est utilisée, qui ne protège rien.
 */
function resolveSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET
  if (secret) return secret
  if (process.env.NODE_ENV === 'production' && onRailway) {
    throw new Error('BETTER_AUTH_SECRET est obligatoire en production.')
  }
  return 'dev-only-secret-not-for-production-use-0123456789'
}

/** Adaptateur du port d'authentification fondé sur Better Auth. */
export function createBetterAuth(db: Db): AuthPort {
  const auth = betterAuth({
    // Les comptes et les sessions sont conservés dans la base du projet, par Drizzle.
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user, session, account, verification, rateLimit },
    }),
    // Connexion par adresse électronique et mot de passe, d'au moins 8 caractères.
    emailAndPassword: { enabled: true, minPasswordLength: 8 },
    // Champ supplémentaire du compte, lu avec la session. input: false interdit qu'il soit
    // renseigné à l'inscription : seul un accès direct à la base désigne un administrateur.
    user: {
      additionalFields: {
        isAdmin: { type: 'boolean', defaultValue: false, required: false, input: false },
      },
    },
    secret: resolveSecret(),
    baseURL: resolveBaseUrl(),
    // Origines autorisées : seules les adresses de ce projet peuvent émettre des requêtes
    // accompagnées d'un cookie de session (protection contre la falsification de requête).
    trustedOrigins: [resolveBaseUrl(), ...railwayOrigins()],
    // Limitation du nombre de tentatives (TD4). Les compteurs sont conservés dans la base
    // (TD11) : toutes les instances de l'application partagent la même limite. Chaque
    // tentative est comptée par une mise à jour conditionnelle, sûre en cas d'accès simultanés.
    rateLimit: {
      enabled: process.env.AUTH_RATE_LIMIT !== 'off' || onRailway,
      storage: 'database',
      customRules: {
        '/sign-up/email': { window: 60, max: 40 },
        '/sign-in/email': { window: 60, max: 60 },
      },
    },
  })

  return {
    handler: (request) => auth.handler(request),

    async getUser(headers) {
      // Better Auth lit le cookie de session dans les en-têtes, et retrouve la session en base.
      const result = await auth.api.getSession({ headers })
      if (!result) return null
      const isAdmin = (result.user as { isAdmin?: boolean }).isAdmin === true
      return { id: result.user.id, name: result.user.name, isAdmin }
    },
  }
}
