import { describe, expect, it } from 'vitest'
import { createTestApi } from './testing'

describe('API du back-office', () => {
  it('est refusée aux joueurs qui ne sont pas administrateurs', async () => {
    const api = await createTestApi()
    expect((await api.get('/api/admin/users')).status).toBe(403)
    expect(
      (await api.post('/api/admin/users/bob/password', { password: 'nouveau-secret' })).status,
    ).toBe(403)
    expect((await api.get('/api/admin/users', null)).status).toBe(401)
  })

  it('interdit à un administrateur de se retirer son rôle ou de supprimer son compte', async () => {
    const api = await createTestApi()
    const self = await api.post('/api/admin/users/admin/admin', { isAdmin: false }, 'admin')
    expect(self.status).toBe(409)
    const erase = await api.api.request('/api/admin/users/admin', {
      method: 'DELETE',
      headers: { 'x-test-user': 'admin' },
    })
    expect(erase.status).toBe(409)
  })

  it('valide le mot de passe choisi', async () => {
    const api = await createTestApi()
    const res = await api.post('/api/admin/users/bob/password', { password: 'court' }, 'admin')
    expect(res.status).toBe(400)
  })
})
