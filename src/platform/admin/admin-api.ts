import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'
import type { AuthAdmin } from '../auth/port'
import type { AppEnv } from '../http/types'
import { validateJson } from '../http/validate'
import type { PrivacyService } from '../privacy/privacy'

/** Corps attendu pour choisir le mot de passe d'un compte. */
const SetPasswordInput = z.object({ password: z.string().min(8).max(128) })

/** Corps attendu pour donner ou retirer le rôle d'administrateur. */
const SetAdminInput = z.object({ isAdmin: z.boolean() })

/** Réservé aux administrateurs : tout autre joueur reçoit 403. */
const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.var.isAdmin) {
    return c.json({ error: { code: 'FORBIDDEN', message: 'Réservé aux administrateurs' } }, 403)
  }
  await next()
})

/**
 * Back-office, monté sur /api/admin : comptes des joueurs (recherche, mot de passe choisi par
 * l'administrateur, rôle d'administrateur, suppression). Chaque action est écrite dans le
 * journal du serveur, sans le mot de passe. Un administrateur ne peut ni se retirer son propre
 * rôle, ni supprimer son propre compte depuis le back-office : il ne s'en exclut pas par erreur.
 */
export function createAdminApi(
  admin: AuthAdmin | undefined,
  privacy: PrivacyService,
  /** Clôt une partie, sans vainqueur ; faux si elle n'existe pas. Fournie par la composition. */
  endGame?: (gameId: string) => Promise<boolean>,
  /** Transfère au seigneur d'un lieu conquis ses terres restées à l'ancien ; null sans lieu. */
  repairConquest?: (gameId: string, site: string) => Promise<number | null>,
  /** Réglages et suppression des parties, fournis par le module Parties. */
  games?: {
    configure: (
      gameId: string,
      input: Record<string, unknown>,
    ) => Promise<{ ok: true } | { ok: false; error: { code: string } }>
    remove: (gameId: string) => Promise<{ ok: true } | { ok: false; error: { code: string } }>
  },
) {
  const unavailable = { error: { code: 'UNAVAILABLE', message: 'Back-office indisponible' } }
  return (
    new Hono<AppEnv>()
      .use(requireAdmin)
      .get('/users', async (c) => {
        if (!admin) return c.json(unavailable, 501)
        return c.json({ users: await admin.listUsers(c.req.query('q')) })
      })

      .post('/users/:id/password', validateJson(SetPasswordInput), async (c) => {
        if (!admin) return c.json(unavailable, 501)
        const id = c.req.param('id')
        const result = await admin.setPassword(id, c.req.valid('json').password)
        if (result === 'not_found') {
          return c.json({ error: { code: 'NOT_FOUND', message: 'Compte inconnu' } }, 404)
        }
        if (result !== 'ok') {
          return c.json({ error: { code: 'INVALID_INPUT', message: 'Mot de passe invalide' } }, 422)
        }
        console.info(`Back-office : mot de passe du compte ${id} changé par ${c.var.userId}`)
        return c.json({ ok: true })
      })

      .post('/users/:id/admin', validateJson(SetAdminInput), async (c) => {
        const id = c.req.param('id')
        if (id === c.var.userId) {
          return c.json({ error: { code: 'SELF', message: 'Action impossible sur soi-même' } }, 409)
        }
        if (!admin) return c.json(unavailable, 501)
        const { isAdmin } = c.req.valid('json')
        if (!(await admin.setAdmin(id, isAdmin))) {
          return c.json({ error: { code: 'NOT_FOUND', message: 'Compte inconnu' } }, 404)
        }
        console.info(
          `Back-office : rôle d'administrateur ${isAdmin ? 'donné à' : 'retiré à'} ${id} par ${c.var.userId}`,
        )
        return c.json({ ok: true })
      })

      // Clôture d'une partie par un administrateur : elle passe en consultation seule.
      .post('/games/:id/end', async (c) => {
        const id = c.req.param('id')
        if (!endGame || !(await endGame(id))) {
          return c.json({ error: { code: 'NOT_FOUND', message: 'Partie inconnue' } }, 404)
        }
        console.info(`Back-office : partie ${id} close par ${c.var.userId}`)
        return c.json({ ok: true })
      })

      // Réglages d'une partie en cours : nom, seigneurs au plus, fin prévue, victoires.
      .patch('/games/:id', async (c) => {
        if (!games) return c.json(unavailable, 501)
        const id = c.req.param('id')
        const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
        if (!body)
          return c.json({ error: { code: 'INVALID_INPUT', message: 'Saisie invalide' } }, 422)
        const result = await games.configure(id, body)
        if (!result.ok) {
          const status =
            result.error.code === 'NOT_FOUND'
              ? 404
              : result.error.code === 'INVALID_INPUT' || result.error.code === 'INVALID'
                ? 422
                : 409
          return c.json({ error: { code: result.error.code, message: 'Réglage refusé' } }, status)
        }
        console.info(`Back-office : réglages de la partie ${id} changés par ${c.var.userId}`)
        return c.json({ ok: true })
      })

      // Suppression d'une partie terminée.
      .delete('/games/:id', async (c) => {
        if (!games) return c.json(unavailable, 501)
        const id = c.req.param('id')
        const result = await games.remove(id)
        if (!result.ok) {
          const status = result.error.code === 'NOT_FOUND' ? 404 : 409
          return c.json(
            { error: { code: result.error.code, message: 'Suppression refusée' } },
            status,
          )
        }
        console.info(`Back-office : partie ${id} supprimée par ${c.var.userId}`)
        return c.json({ ok: true })
      })

      // Réparation d'une conquête faite avant la règle des terres des lieux : les terres du lieu
      // conquis passent à son seigneur.
      .post('/games/:id/repair-conquest/:site', async (c) => {
        const id = c.req.param('id')
        const site = c.req.param('site')
        if (!/^\d{1,3}-\d{1,3}$/.test(site)) {
          return c.json({ error: { code: 'INVALID_INPUT', message: 'Case invalide' } }, 422)
        }
        const moved = repairConquest ? await repairConquest(id, site) : null
        if (moved === null) {
          return c.json({ error: { code: 'NOT_FOUND', message: 'Aucun lieu sur cette case' } }, 404)
        }
        console.info(
          `Back-office : conquête de ${site} réparée (${moved} cases) dans ${id} par ${c.var.userId}`,
        )
        return c.json({ ok: true, moved })
      })

      // Suppression d'un compte : celle que le joueur peut demander lui-même (droit à
      // l'effacement), données personnelles comprises.
      .delete('/users/:id', async (c) => {
        const id = c.req.param('id')
        if (id === c.var.userId) {
          return c.json({ error: { code: 'SELF', message: 'Action impossible sur soi-même' } }, 409)
        }
        const result = await privacy.erase(id)
        console.info(`Back-office : compte ${id} supprimé par ${c.var.userId}`)
        return c.json(result)
      })
  )
}

/** Type de la sous-application, utilisé par le client typé du back-office. */
export type AdminApi = ReturnType<typeof createAdminApi>
