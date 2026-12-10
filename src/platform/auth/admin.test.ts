import { beforeEach, describe, expect, it } from 'vitest'
import { createTestDatabase, type Db } from '../db/client'
import { createBetterAuth } from './better-auth'
import type { AuthPort } from './port'

const AUTH = 'http://localhost:3000/api/auth'

let db: Db
let auth: AuthPort
beforeEach(async () => {
  db = await createTestDatabase()
  auth = createBetterAuth(db, { mailer: { send: async () => {} } })
})

function post(path: string, body: unknown) {
  return auth.handler(
    new Request(`${AUTH}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:3000' },
      body: JSON.stringify(body),
    }),
  )
}

const cookieOf = (res: Response) =>
  new Headers({ cookie: res.headers.get('set-cookie')?.split(';')[0] ?? '' })

describe('Back-office des comptes', () => {
  it('liste et cherche les comptes, avec leurs sessions ouvertes', async () => {
    await post('/sign-up/email', {
      email: 'alice@example.com',
      password: 'secret-alice',
      name: 'Alice',
    })
    await post('/sign-up/email', {
      email: 'bob@example.com',
      password: 'secret-bobby',
      name: 'Bob',
    })
    const all = await auth.admin?.listUsers()
    expect(all?.map((u) => [u.name, u.sessions])).toEqual([
      ['Alice', 1],
      ['Bob', 1],
    ])
    expect((await auth.admin?.listUsers('BOB@'))?.map((u) => u.name)).toEqual(['Bob'])
    expect(await auth.admin?.listUsers('%')).toEqual([])
  })

  it('choisit le mot de passe d’un compte, et ferme ses sessions', async () => {
    const signedUp = await post('/sign-up/email', {
      email: 'alice@example.com',
      password: 'secret-alice',
      name: 'Alice',
    })
    const session = cookieOf(signedUp)
    const id = (await auth.getUser(session))?.id as string
    expect(await auth.admin?.setPassword(id, 'court')).toBe('too_short')
    expect(await auth.admin?.setPassword('inconnu', 'nouveau-secret')).toBe('not_found')
    expect(await auth.admin?.setPassword(id, 'nouveau-secret')).toBe('ok')
    expect(await auth.getUser(session)).toBeNull()
    expect(
      (await post('/sign-in/email', { email: 'alice@example.com', password: 'secret-alice' }))
        .status,
    ).toBe(401)
    expect(
      (await post('/sign-in/email', { email: 'alice@example.com', password: 'nouveau-secret' }))
        .status,
    ).toBe(200)
  })

  it('donne et retire le rôle d’administrateur', async () => {
    const signedUp = await post('/sign-up/email', {
      email: 'alice@example.com',
      password: 'secret-alice',
      name: 'Alice',
    })
    const session = cookieOf(signedUp)
    const id = (await auth.getUser(session))?.id as string
    expect(await auth.admin?.setAdmin(id, true)).toBe(true)
    expect((await auth.getUser(session))?.isAdmin).toBe(true)
    expect(await auth.admin?.setAdmin('inconnu', true)).toBe(false)
  })
})
