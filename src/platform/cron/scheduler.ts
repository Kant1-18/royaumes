/**
 * Planification interne des tâches quotidiennes, pour un hébergement où le serveur tourne en
 * continu (Railway) : le processus appelle lui-même sa route /api/cron/daily, avec le secret,
 * chaque jour à l'heure prévue. Aucun service de planification externe n'est nécessaire.
 */

/** Délai, en millisecondes, jusqu'au prochain passage à l'heure UTC donnée (strictement après now). */
export function delayUntilNextRun(now: number, hourUtc: number): number {
  const next = new Date(now)
  next.setUTCHours(hourUtc, 0, 0, 0)
  if (next.getTime() <= now) next.setUTCDate(next.getUTCDate() + 1)
  return next.getTime() - now
}

export interface DailySchedule {
  /** Adresse de la route des tâches quotidiennes, par exemple http://127.0.0.1:3000/api/cron/daily. */
  url: string
  secret: string
  /** Heure UTC d'exécution (4 h par défaut). */
  hourUtc?: number
  /** Pour les tests : horloge, minuterie et requête HTTP. */
  now?: () => number
  setTimer?: (run: () => void, ms: number) => unknown
  fetcher?: typeof fetch
  log?: (message: string) => void
}

/** Lance la planification ; chaque exécution programme la suivante. */
export function scheduleDailyTasks({
  url,
  secret,
  hourUtc = 4,
  now = Date.now,
  setTimer = (run, ms) => setTimeout(run, ms).unref(),
  fetcher = fetch,
  log = console.log,
}: DailySchedule): void {
  const run = async () => {
    try {
      const response = await fetcher(url, { headers: { authorization: `Bearer ${secret}` } })
      log(`Tâches quotidiennes : ${response.status} ${await response.text()}`)
    } catch (error) {
      log(`Tâches quotidiennes en échec : ${error instanceof Error ? error.message : error}`)
    }
    plan()
  }
  const plan = () => {
    const ms = delayUntilNextRun(now(), hourUtc)
    log(`Tâches quotidiennes programmées dans ${Math.round(ms / 60_000)} min (${hourUtc} h UTC)`)
    setTimer(() => void run(), ms)
  }
  plan()
}
