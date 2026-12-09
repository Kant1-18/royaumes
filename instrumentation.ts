/**
 * Exécuté une fois au démarrage du serveur Next.js.
 * Sur Railway, le serveur tourne en continu : il déclenche lui-même, chaque jour, ses tâches
 * quotidiennes (distribution de la boîte d'envoi, purges), à la place d'un service planifié,
 * et bat toutes les deux secondes pour faire avancer les marches et les retours d'armées.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const secret = process.env.CRON_SECRET
  if (!process.env.RAILWAY_ENVIRONMENT_ID || !secret) return

  const { scheduleDailyTasks, schedulePulse } = await import('@/platform/cron/scheduler')
  const port = process.env.PORT ?? '3000'
  schedulePulse({
    url: `http://127.0.0.1:${port}/api/cron/pulse`,
    secret,
    everyMs: Number(process.env.PULSE_MS ?? 2_000),
  })
  scheduleDailyTasks({
    url: `http://127.0.0.1:${port}/api/cron/daily`,
    secret,
    hourUtc: Number(process.env.DAILY_TASKS_HOUR_UTC ?? 4),
  })
}
