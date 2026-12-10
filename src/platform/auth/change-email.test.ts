import { beforeEach, describe, expect, it } from 'vitest'
import { createTestDatabase } from '../db/client'
import { createBetterAuth } from './better-auth'
import type { AuthPort } from './port'

const AUTH = 'http://localhost:3000/api/auth'
const alice = { email: 'alice@example.com', password: 'ancien-secret', name: 'Alice' }

let auth: AuthPort
beforeEach(async () => {
  auth = createBetterAuth(await createTestDatabase())
})

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return auth.handler(
    new Request(`${AUTH}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:3000',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
  )
}

const cookieOf = (res: Response) =>
  new Headers({ cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' })

describe('Mot de passe oublié', () => {
  it("n'est plus proposé : aucun lien n'est envoyé par courriel", async () => {
    await post('/sign-up/email', alice)
    const res = await post('/request-password-reset', { email: alice.email })
    expect(res.status).toBe(400)
  })
})

describe("Changement d'adresse", () => {
  /** Demande de changement d'adresse, avec le cookie de la session. */
  const change = (session: Headers, body: unknown) =>
    post('/change-email', body, { cookie: session.get('cookie') ?? '' })

  it('change l’adresse avec le mot de passe actuel, sans vérification', async () => {
    const session = cookieOf(await post('/sign-up/email', alice))
    const res = await change(session, {
      newEmail: 'Alice.Neuve@example.com',
      password: alice.password,
    })
    expect(res.status).toBe(200)
    // La nouvelle adresse sert à se connecter, l'ancienne plus.
    expect((await post('/sign-in/email', alice)).status).toBe(401)
    const signIn = await post('/sign-in/email', { ...alice, email: 'alice.neuve@example.com' })
    expect(signIn.status).toBe(200)
  })

  it('refuse sans le bon mot de passe, ou sans session', async () => {
    const session = cookieOf(await post('/sign-up/email', alice))
    const wrong = await change(session, { newEmail: 'pirate@example.com', password: 'mauvais-mot' })
    expect(wrong.status).toBe(400)
    const none = await change(session, { newEmail: 'pirate@example.com' })
    expect(none.status).toBe(400)
    const anonymous = await post('/change-email', {
      newEmail: 'pirate@example.com',
      password: alice.password,
    })
    expect(anonymous.status).toBe(401)
    expect((await post('/sign-in/email', alice)).status).toBe(200)
  })

  it("ne prend pas l'adresse d'un autre joueur", async () => {
    await post('/sign-up/email', { ...alice, email: 'bob@example.com', name: 'Bob' })
    const session = cookieOf(await post('/sign-up/email', alice))
    const res = await change(session, { newEmail: 'bob@example.com', password: alice.password })
    expect(res.status).toBe(200)
    expect((await post('/sign-in/email', alice)).status).toBe(200)
  })
})

describe('Changement de mot de passe', () => {
  it('exige le mot de passe actuel, et ferme les autres sessions', async () => {
    const first = cookieOf(await post('/sign-up/email', alice))
    const second = cookieOf(await post('/sign-in/email', alice))
    const change = (body: unknown) =>
      post('/change-password', body, { cookie: second.get('cookie') ?? '' })
    expect(
      (await change({ currentPassword: 'mauvais-mot', newPassword: 'nouveau-secret' })).status,
    ).toBe(400)
    expect((await change({ currentPassword: alice.password, newPassword: 'court' })).status).toBe(
      400,
    )
    const ok = await change({
      currentPassword: alice.password,
      newPassword: 'nouveau-secret',
      revokeOtherSessions: true,
    })
    expect(ok.status).toBe(200)
    expect(await auth.getUser(first)).toBeNull()
    expect((await post('/sign-in/email', alice)).status).toBe(401)
    expect((await post('/sign-in/email', { ...alice, password: 'nouveau-secret' })).status).toBe(
      200,
    )
  })
})
