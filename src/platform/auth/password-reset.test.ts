import { beforeEach, describe, expect, it } from 'vitest'
import { createTestDatabase, type Db } from '../db/client'
import type { Mail, Mailer } from '../mail/mailer'
import { createBetterAuth } from './better-auth'
import type { AuthPort } from './port'
import { verification } from './schema'

const AUTH = 'http://localhost:3000/api/auth'
const alice = { email: 'alice@example.com', password: 'ancien-secret', name: 'Alice' }

let db: Db
let auth: AuthPort
let mails: Mail[]
beforeEach(async () => {
  db = await createTestDatabase()
  mails = []
  const mailer: Mailer = {
    async send(mail) {
      mails.push(mail)
    },
  }
  auth = createBetterAuth(db, { mailer })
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

/** Jeton du lien reçu par courriel. */
const tokenOf = (mail: Mail | undefined) =>
  new URL(/https?:\S+/.exec(mail?.text ?? '')?.[0] ?? 'http://x').searchParams.get('token')

describe('Mot de passe oublié', () => {
  it('répond de même pour une adresse inconnue, sans rien envoyer', async () => {
    const known = await post('/sign-up/email', alice)
    expect(known.status).toBe(200)
    const a = await post('/request-password-reset', { email: 'personne@example.com' })
    const b = await post('/request-password-reset', { email: alice.email })
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    expect(await a.json()).toEqual(await b.json())
    expect(mails.map((m) => m.to)).toEqual([alice.email])
  })

  it('envoie un lien à usage unique, haché en base, qui change le mot de passe', async () => {
    const signedUp = await post('/sign-up/email', alice)
    const session = cookieOf(signedUp)
    expect(await auth.getUser(session)).not.toBeNull()

    await post('/request-password-reset', { email: alice.email })
    const token = tokenOf(mails[0])
    expect(token).toBeTruthy()
    expect(mails[0]?.text).toContain('http://localhost:3000/reset-password?token=')
    // Le jeton n'est jamais conservé en clair.
    const rows = await db.select().from(verification)
    expect(rows.some((row) => row.identifier.includes(token as string))).toBe(false)

    const reset = await post('/reset-password', { token, newPassword: 'nouveau-secret' })
    expect(reset.status).toBe(200)
    // Les sessions ouvertes sont fermées, et le joueur est averti.
    expect(await auth.getUser(session)).toBeNull()
    expect(mails[1]?.subject).toContain('a été changé')

    expect((await post('/sign-in/email', alice)).status).toBe(401)
    const signIn = await post('/sign-in/email', { ...alice, password: 'nouveau-secret' })
    expect(signIn.status).toBe(200)

    // Le lien ne sert qu'une fois.
    const again = await post('/reset-password', { token, newPassword: 'troisieme-secret' })
    expect(again.status).toBe(400)
  })

  it('refuse un jeton inconnu et un mot de passe trop court', async () => {
    await post('/sign-up/email', alice)
    await post('/request-password-reset', { email: alice.email })
    const token = tokenOf(mails[0])
    expect(
      (await post('/reset-password', { token: 'faux', newPassword: 'nouveau-secret' })).status,
    ).toBe(400)
    expect((await post('/reset-password', { token, newPassword: 'court' })).status).toBe(400)
    // Le jeton n'a pas été consommé par la tentative refusée.
    expect((await post('/reset-password', { token, newPassword: 'nouveau-secret' })).status).toBe(
      200,
    )
  })
})

describe("Changement d'adresse", () => {
  /** Demande de changement d'adresse, avec le cookie de la session. */
  const change = (session: Headers, body: unknown) =>
    post('/change-email', body, { cookie: session.get('cookie') ?? '' })

  it('change l’adresse avec le mot de passe actuel, sans vérification, et avertit l’ancienne', async () => {
    const session = cookieOf(await post('/sign-up/email', alice))
    const res = await change(session, {
      newEmail: 'Alice.Neuve@example.com',
      password: alice.password,
    })
    expect(res.status).toBe(200)
    expect(mails.at(-1)).toMatchObject({ to: alice.email })
    expect(mails.at(-1)?.text).toContain('alice.neuve@example.com')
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
    expect(mails).toEqual([])
  })

  it("ne prend pas l'adresse d'un autre joueur", async () => {
    await post('/sign-up/email', { ...alice, email: 'bob@example.com', name: 'Bob' })
    const session = cookieOf(await post('/sign-up/email', alice))
    const res = await change(session, { newEmail: 'bob@example.com', password: alice.password })
    expect(res.status).toBe(200)
    expect((await post('/sign-in/email', alice)).status).toBe(200)
    expect(mails).toEqual([])
  })
})
