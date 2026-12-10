import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { asc, eq, ilike, or, sql } from 'drizzle-orm'
import type { Db } from '../db/client'
import { createMailerFromEnv, type Mailer } from '../mail/mailer'
import type { AuthAdmin, AuthPort } from './port'
import { emailChangedMail, passwordChangedMail, resetPasswordMail } from './reset-mail'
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

/** Longueur permise d'un mot de passe. */
const MIN_PASSWORD = 8
const MAX_PASSWORD = 128

/** Durée de validité d'un lien de réinitialisation du mot de passe : 30 minutes. */
export const RESET_TOKEN_TTL_SECONDS = 30 * 60

/**
 * Envoie un courriel sans le faire attendre à la requête : la réponse à une demande de
 * réinitialisation met ainsi le même temps, que l'adresse soit connue ou non. Un échec est
 * écrit dans le journal, sans l'adresse ni le lien.
 */
function sendInBackground(mailer: Mailer, mail: Parameters<Mailer['send']>[0]) {
  mailer.send(mail).catch((error: unknown) => {
    console.error(`Courriel « ${mail.subject} » non envoyé :`, (error as Error).message)
  })
}

/** Adaptateur du port d'authentification fondé sur Better Auth. */
export function createBetterAuth(db: Db, { mailer = createMailerFromEnv() } = {}): AuthPort {
  const baseUrl = resolveBaseUrl()
  const auth = betterAuth({
    // Les comptes et les sessions sont conservés dans la base du projet, par Drizzle.
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: { user, session, account, verification, rateLimit },
    }),
    // Connexion par adresse électronique et mot de passe, d'au moins 8 caractères.
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD,
      maxPasswordLength: MAX_PASSWORD,
      // Mot de passe oublié : un lien à usage unique, valable 30 minutes, est envoyé par
      // courriel. La réponse est la même que l'adresse soit connue ou non.
      resetPasswordTokenExpiresIn: RESET_TOKEN_TTL_SECONDS,
      async sendResetPassword({ user, token }) {
        const link = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`
        sendInBackground(mailer, resetPasswordMail(user, link, RESET_TOKEN_TTL_SECONDS))
      },
      // Un mot de passe changé ferme toutes les sessions ouvertes, et le joueur en est averti.
      revokeSessionsOnPasswordReset: true,
      async onPasswordReset({ user }) {
        sendInBackground(mailer, passwordChangedMail(user, `${baseUrl}/forgot-password`))
      },
    },
    // Les jetons à usage unique (réinitialisation) ne sont conservés en base que hachés : une
    // copie de la base ne permet pas de s'en servir.
    verification: { storeIdentifier: 'hashed' },
    // Champ supplémentaire du compte, lu avec la session. input: false interdit qu'il soit
    // renseigné à l'inscription : seul un accès direct à la base désigne un administrateur.
    // Changement d'adresse depuis l'application, sans lien de vérification : il exige le mot
    // de passe actuel (crochet ci-dessous), et l'ancienne adresse en est avertie.
    user: {
      changeEmail: { enabled: true, updateEmailWithoutVerification: true },
      additionalFields: {
        isAdmin: { type: 'boolean', defaultValue: false, required: false, input: false },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/change-email') return
        // Une session volée ne suffit pas à changer d'adresse, puis à reprendre le compte par
        // « mot de passe oublié » : le mot de passe actuel est exigé.
        const body = (ctx.body ?? {}) as { newEmail?: unknown; password?: unknown }
        const session = await getSessionFromCtx(ctx)
        if (!session) throw new APIError('UNAUTHORIZED')
        const account = await ctx.context.internalAdapter.findCredentialAccount(session.user.id)
        const valid =
          typeof body.password === 'string' &&
          !!account?.password &&
          (await ctx.context.password.verify({ hash: account.password, password: body.password }))
        if (!valid) {
          throw new APIError('BAD_REQUEST', {
            message: 'Mot de passe incorrect',
            code: 'INVALID_PASSWORD',
          })
        }
        // L'ancienne adresse est avertie du changement, si la nouvelle est libre.
        const next = typeof body.newEmail === 'string' ? body.newEmail.toLowerCase() : ''
        if (next && next !== session.user.email) {
          const taken = await ctx.context.internalAdapter.findUserByEmail(next)
          if (!taken) {
            sendInBackground(
              mailer,
              emailChangedMail(session.user, next, `${baseUrl}/forgot-password`),
            )
          }
        }
      }),
    },
    secret: resolveSecret(),
    baseURL: baseUrl,
    // Origines autorisées : seules les adresses de ce projet peuvent émettre des requêtes
    // accompagnées d'un cookie de session (protection contre la falsification de requête).
    trustedOrigins: [baseUrl, ...railwayOrigins()],
    // Limitation du nombre de tentatives (TD4). Les compteurs sont conservés dans la base
    // (TD11) : toutes les instances de l'application partagent la même limite. Chaque
    // tentative est comptée par une mise à jour conditionnelle, sûre en cas d'accès simultanés.
    rateLimit: {
      enabled: process.env.AUTH_RATE_LIMIT !== 'off' || onRailway,
      storage: 'database',
      customRules: {
        '/sign-up/email': { window: 60, max: 40 },
        '/sign-in/email': { window: 60, max: 60 },
        // Peu de demandes de lien, pour ne pas inonder une boîte : 5 par adresse IP en 10 min.
        '/request-password-reset': { window: 600, max: 5 },
        '/reset-password': { window: 60, max: 10 },
        '/change-email': { window: 60, max: 10 },
      },
    },
  })

  /** Back-office : les comptes sont lus en base, les mots de passe hachés par Better Auth. */
  const admin: AuthAdmin = {
    async listUsers(query) {
      const pattern = query?.trim() ? `%${query.trim().replace(/[%_\\]/g, '\\$&')}%` : null
      const rows = await db
        .select({
          id: user.id,
          name: user.name,
          email: user.email,
          isAdmin: user.isAdmin,
          createdAt: user.createdAt,
          sessions: sql<number>`(select count(*)::int from "identity"."session" s where s.user_id = "user"."id" and s.expires_at > now())`,
        })
        .from(user)
        .where(pattern ? or(ilike(user.name, pattern), ilike(user.email, pattern)) : undefined)
        .orderBy(asc(user.name))
        .limit(200)
      return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }))
    },

    async setPassword(userId, password) {
      if (password.length < MIN_PASSWORD) return 'too_short'
      if (password.length > MAX_PASSWORD) return 'too_long'
      const ctx = await auth.$context
      const found = await ctx.internalAdapter.findUserById(userId)
      if (!found) return 'not_found'
      const hash = await ctx.password.hash(password)
      if (await ctx.internalAdapter.findCredentialAccount(userId)) {
        await ctx.internalAdapter.updatePassword(userId, hash)
      } else {
        await ctx.internalAdapter.createAccount({
          userId,
          providerId: 'credential',
          accountId: userId,
          password: hash,
        })
      }
      // L'ancien mot de passe ne doit plus ouvrir aucune session.
      await ctx.internalAdapter.deleteUserSessions(userId)
      return 'ok'
    },

    async setAdmin(userId, isAdmin) {
      const updated = await db
        .update(user)
        .set({ isAdmin })
        .where(eq(user.id, userId))
        .returning({ id: user.id })
      return updated.length > 0
    },
  }

  return {
    admin,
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
