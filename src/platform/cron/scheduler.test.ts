import { describe, expect, it } from 'vitest'
import { delayUntilNextRun, scheduleDailyTasks, schedulePulse } from './scheduler'

const at = (iso: string) => Date.parse(iso)
const HOUR = 60 * 60 * 1000

describe('delayUntilNextRun', () => {
  it("attend l'heure prévue du jour même si elle n'est pas passée", () => {
    expect(delayUntilNextRun(at('2026-12-08T01:00:00Z'), 4)).toBe(3 * HOUR)
  })

  it('reporte au lendemain une heure déjà passée ou atteinte', () => {
    expect(delayUntilNextRun(at('2026-12-08T04:00:00Z'), 4)).toBe(24 * HOUR)
    expect(delayUntilNextRun(at('2026-12-08T10:30:00Z'), 4)).toBe(17.5 * HOUR)
  })
})

describe('scheduleDailyTasks', () => {
  it('appelle la route avec le secret, puis programme le passage suivant', async () => {
    let clock = at('2026-12-08T03:00:00Z')
    const timers: { run: () => void; ms: number }[] = []
    const calls: { url: string; auth: string | null }[] = []
    scheduleDailyTasks({
      url: 'http://127.0.0.1:3000/api/cron/daily',
      secret: 's3cret',
      now: () => clock,
      setTimer: (run, ms) => timers.push({ run, ms }),
      fetcher: (async (url: string, init?: RequestInit) => {
        calls.push({ url, auth: new Headers(init?.headers).get('authorization') })
        return new Response('{}')
      }) as typeof fetch,
      log: () => {},
    })

    expect(timers).toHaveLength(1)
    expect(timers[0]?.ms).toBe(HOUR)
    clock = at('2026-12-08T04:00:00Z')
    timers[0]?.run()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(calls).toEqual([{ url: 'http://127.0.0.1:3000/api/cron/daily', auth: 'Bearer s3cret' }])
    expect(timers).toHaveLength(2)
    expect(timers[1]?.ms).toBe(24 * HOUR)
  })
})

describe('schedulePulse', () => {
  it('bat à intervalle régulier, avec le secret, même après un échec', async () => {
    const timers: { run: () => void; ms: number }[] = []
    const auths: (string | null)[] = []
    const logs: string[] = []
    let fail = true
    schedulePulse({
      url: 'http://127.0.0.1:3000/api/cron/pulse',
      secret: 's3cret',
      everyMs: 2_000,
      setTimer: (run, ms) => timers.push({ run, ms }),
      fetcher: (async (_url: string, init?: RequestInit) => {
        auths.push(new Headers(init?.headers).get('authorization'))
        if (fail) throw new Error('refusé')
        return new Response('{}')
      }) as typeof fetch,
      log: (message) => logs.push(message),
    })
    expect(timers).toHaveLength(1)
    expect(timers[0]?.ms).toBe(2_000)

    timers[0]?.run()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(logs).toEqual(['Battement en échec : refusé'])
    expect(timers).toHaveLength(2)

    fail = false
    timers[1]?.run()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(auths).toEqual(['Bearer s3cret', 'Bearer s3cret'])
    expect(logs).toHaveLength(1)
    expect(timers).toHaveLength(3)
  })
})
