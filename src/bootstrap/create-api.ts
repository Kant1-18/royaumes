import { Hono } from 'hono'
import { getCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import { createAchievementsModule } from '@/modules/achievements'
import { createDiplomacyModule } from '@/modules/diplomacy'
import { createForgeModule } from '@/modules/forge'
import { createGamesModule, type Standing } from '@/modules/games'
import { ARCHIVE_GAME, ConfigureGameInput, GAME_COOKIE } from '@/modules/games/contracts'
import { createMapModule } from '@/modules/map'
import { createMarketModule } from '@/modules/market'
import { createRankingModule } from '@/modules/ranking'
import { createRealmModule, createRemoteRealmModule } from '@/modules/realm'
import { mapSizeOf, seedForSize, terrainOf } from '@/modules/realm/contracts'
import { createSystemModule } from '@/modules/system'
import { createTerritoryModule } from '@/modules/territory'
import { createAdminApi } from '@/platform/admin/admin-api'
import { createIdentityPersonalData } from '@/platform/auth/personal-data'
import type { AuthPort } from '@/platform/auth/port'
import { createCronApi } from '@/platform/cron/cron-api'
import type { Db } from '@/platform/db/client'
import type { EventStore } from '@/platform/event-store/event-store'
import { requireUser } from '@/platform/http/require-user'
import type { AppEnv } from '@/platform/http/types'
import { createInboxApi } from '@/platform/outbox/inbox-api'
import { createDispatcher, type DispatcherOptions } from '@/platform/outbox/outbox'
import { createPrivacyService, type PrivacyService } from '@/platform/privacy/privacy'
import { createPrivacyApi } from '@/platform/privacy/privacy-api'
import { createProjectionRunner } from '@/platform/projection/projection'
import type { ChannelPolicy } from '@/platform/realtime/channel-policy'
import { createRealtimeApi, type RealtimeOptions } from '@/platform/realtime/stream-api'

/** Dépendances fournies à l'application par son point d'entrée. */
export interface ApiDeps {
  /** Authentification : Better Auth en fonctionnement réel, un adaptateur simplifié en test. */
  auth: AuthPort
  /** Base de données, dans laquelle les modules tiennent leurs modèles de lecture. */
  db: Db
  /** Journal d'événements, transmis aux modules qui l'utilisent. */
  store: EventStore
  /** Attendue avant chaque requête : résolue lorsque la base est prête (migrations). */
  ready?: Promise<void>
  /** Horloge de référence ; l'heure réelle par défaut. Remplacée dans les tests. */
  clock?: () => number
  /** Réglages du temps réel (durée des flux, intervalle de lecture) ; raccourcis dans les tests. */
  realtime?: Partial<Omit<RealtimeOptions, 'store' | 'policies'>>
  /** Secret attendu de la tâche planifiée qui distribue la boîte d'envoi ; route fermée sans lui. */
  cronSecret?: string
  /** Réglages de la boîte d'envoi (horloge du distributeur) ; remplacés dans les tests. */
  outbox?: DispatcherOptions
  /**
   * Service Village extrait (TD11). Absent, le Village s'exécute dans le processus, comme
   * sur Vercel ; présent, toutes ses fonctions sont demandées au service, à cette adresse.
   */
  realmService?: { url: string; secret: string; fetch?: typeof fetch }
  /**
   * Vrai quand le serveur bat lui-même (/api/cron/pulse) : les consultations et les marches
   * déclenchent la distribution en arrière-plan, sans la faire attendre aux joueurs.
   */
  backgroundDispatch?: boolean
  /**
   * Sans partie ouverte, joue dans l'ancienne partie, sans la protéger en écriture : pour les
   * tests du jeu, écrits avant l'arrivée des parties.
   */
  archiveWithoutGame?: boolean
}

/**
 * Racine de composition : le seul endroit du projet qui connaît à la fois
 * la plateforme technique et l'ensemble des modules.
 * Ajouter un module consiste à l'instancier ici, puis à monter son API.
 */
/** Rythme du jugement des victoires : une victoire est proclamée moins d'une minute après. */
const JUDGE_EVERY_MS = 60_000
/** Rythme du battement féodal (sécessions, événements aléatoires). */
const FEUDAL_EVERY_MS = 10 * 60_000

/** Terres d'une carte de continents (toute case hors de l'eau), mémorisées par graine. */
const lands = new Map<number, number>()
function landOf(seed: number) {
  let count = lands.get(seed)
  if (count === undefined) {
    count = 0
    const size = mapSizeOf(seed)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) if (terrainOf({ x, y }, seed) !== 'water') count++
    }
    lands.set(seed, count)
  }
  return count
}

export function createApi({
  auth,
  db,
  store,
  ready,
  clock,
  realtime,
  cronSecret,
  outbox,
  realmService,
  backgroundDispatch = false,
  archiveWithoutGame = false,
}: ApiDeps) {
  // 0. Briques de la plateforme partagées par plusieurs modules.
  const projections = createProjectionRunner(db)
  // Distributeur de la boîte d'envoi : les modules lui confient leurs gestionnaires de messages.
  const dispatcher = createDispatcher(db, outbox)
  const kick = backgroundDispatch ? () => dispatcher.kick() : undefined
  // Marches et rappels : distribution en arrière-plan si le serveur bat, attendue sinon.
  const marchDispatch = kick ? async () => kick() : () => dispatcher.dispatch()

  // 1. Instanciation des modules, avec les dépendances fournies par la plateforme.
  const system = createSystemModule()
  // Le Village s'exécute dans le processus, ou dans un service extrait : le reste de
  // l'application reçoit dans les deux cas un module de même forme.
  const remoteRealm = realmService
    ? createRemoteRealmModule({ ...realmService, store, projections })
    : null
  // Parties : le salon, les sièges, et la carte de chaque partie. Le Village et le Territoire
  // lui demandent la graine de la carte ; il demande au Village de fonder le village d'un siège.
  const seedOf = (game: string) => games.service.seedOf(game)
  // Règles Civ et féodales : celles des nouvelles parties.
  const civOf = async (game: string) => (await games.service.record(game))?.civ === true
  const realm =
    remoteRealm ??
    createRealmModule({
      store,
      clock,
      dispatch: () => dispatcher.dispatch(),
      kick,
      seedOf,
      relations: {
        forbidsAttack: (a, b) => diplomacy.relations.forbidsAttack(a, b),
        defenders: (seat) => diplomacy.relations.defenders(seat),
        conquestAllowed: (a, b) => diplomacy.relations.conquestAllowed(a, b),
        battle: (battle) => diplomacy.relations.battle(battle),
      },
      victoriesOf: async (game) => (await games.service.record(game))?.victories ?? null,
      landsOf: (game) => territory.landsOf(game),
    })
  const games = createGamesModule({
    db,
    clock,
    newSeed: (size = 'normal') => seedForSize(size, Math.floor(Math.random() * 1_000_000)),
    foundVillage: 'foundVillage' in realm ? realm.foundVillage : undefined,
    standings: async (game) => {
      const seats = await games.service.seats(game.id)
      const { entries } = await ranking.top(1000, game.id)
      const lords: Standing[] = []
      for (const seat of seats) {
        const entry = entries.find((e) => e.playerId === seat.seatId)
        const { prestige = 0, ...village } =
          'standing' in realm
            ? await realm.standing(seat.seatId)
            : { placed: true, wonder: false, prestige: 0 }
        lords.push({
          seatId: seat.seatId,
          name: seat.villageName,
          // Règles féodales : le prestige compte au score de la victoire de Prestige.
          score: (entry?.score ?? 0) + Math.max(0, prestige),
          nobility: entry?.nobility ?? 0,
          tiles: entry?.tiles ?? 0,
          ...village,
          suzerain: await diplomacy.relations.suzerainOf(seat.seatId),
          allies: await diplomacy.relations.allies(seat.seatId),
        })
      }
      return { lords, land: landOf(game.seed) }
    },
    hasArchiveVillage: 'hasVillage' in realm ? realm.hasVillage : undefined,
  })
  // Diplomatie : les traités entre seigneurs d'une partie. Le Village et le Territoire lui
  // demandent qui peut attaquer qui ; elle annonce au Village le commerce et le parjure.
  const diplomacy = createDiplomacyModule({
    db,
    clock,
    lords: async (game) =>
      (await games.service.seats(game)).map((seat) => ({
        seatId: seat.seatId,
        name: seat.villageName,
        lifestyle: seat.lifestyle,
      })),
    ...('setRelations' in realm ? { setRelations: realm.setRelations } : {}),
    ...('tribute' in realm ? { tribute: realm.tribute } : {}),
    // Règles féodales : prestige, villes et cessions, demandés au Village.
    ...('profile' in realm
      ? {
          feudal: {
            feudalGame: civOf,
            profile: realm.profile,
            adjust: realm.adjustStanding,
            cede: realm.cede,
            seedOf,
            setTradeRoutes: realm.setTradeRoutes,
          },
        }
      : {}),
  })
  const ranking = createRankingModule({ db, projections })
  let lastJudged = 0
  let lastFeudal = 0
  /** Battement féodal de chaque seigneur des parties féodales en cours. */
  async function feudalPulse() {
    if (!('feudalTick' in realm)) return
    for (const game of await games.service.running()) {
      if (!game.civ) continue
      // Routes commerciales : recalculées à chaque battement (villes, ports et ères changent).
      try {
        await diplomacy.service.court?.refreshTrade(game.id)
      } catch (error) {
        console.error(error)
      }
      for (const seat of await games.service.seats(game.id)) {
        try {
          await realm.feudalTick(seat.seatId)
        } catch (error) {
          console.error(error)
        }
      }
    }
  }
  // Le Marché déclenche la distribution après ses commandes et ses consultations.
  const market = createMarketModule({
    store,
    db,
    projections,
    dispatch: () => dispatcher.dispatch(),
    clock,
  })

  // Carte du royaume (villages et joueurs connectés) et succès des joueurs : deux modèles de
  // lecture du journal, qui ne modifient aucun autre module.
  const worldMap = createMapModule({ db, projections, clock })
  const achievements = createAchievementsModule({ db, projections })
  // Le Territoire demande à la Carte si un village occupe une case : un village ne se
  // conquiert pas comme une case.
  const territory = createTerritoryModule({
    store,
    db,
    projections,
    villageOwner: worldMap.villageOwner,
    sites: worldMap.sites,
    dispatch: marchDispatch,
    clock,
    seedOf,
    pacts: diplomacy.relations,
    ...('spies' in realm ? { spies: realm.spies } : {}),
    civOf,
  })

  // La Forge déclenche elle aussi la distribution après ses commandes et ses consultations.
  const forge = createForgeModule({
    store,
    db,
    projections,
    dispatch: () => dispatcher.dispatch(),
    clock,
  })

  // Droits des joueurs : chaque module fournit ses données personnelles. L'identité vient
  // en dernier : tant qu'elle n'est pas effacée, le joueur peut relancer un effacement interrompu.
  const accountPrivacy = createPrivacyService(
    db,
    [
      realm.personalData,
      market.personalData,
      forge.personalData,
      ranking.personalData,
      worldMap.personalData,
      territory.personalData,
      achievements.personalData,
      games.personalData,
      diplomacy.personalData,
      createIdentityPersonalData(db),
    ],
    clock,
  )

  // Droits d'un compte : ses données dans chacune de ses parties, sous son siège, puis celles
  // de son compte (l'identité en dernier).
  const privacy: PrivacyService = {
    async exportData(userId) {
      const seats = await games.service.seatsOf(userId)
      const parties: Record<string, unknown> = {}
      for (const seat of seats) {
        parties[seat.gameId] = (await accountPrivacy.exportData(seat.seatId)).sections
      }
      return { ...(await accountPrivacy.exportData(userId)), parties }
    },
    async erase(userId) {
      let eventsRewritten = 0
      for (const seat of await games.service.seatsOf(userId)) {
        eventsRewritten += (await accountPrivacy.erase(seat.seatId)).eventsRewritten
      }
      eventsRewritten += (await accountPrivacy.erase(userId)).eventsRewritten
      return { eventsRewritten }
    },
  }

  // Gestionnaires de messages, déclarés par les modules et confiés au distributeur.
  dispatcher.register(realm.handlers)
  dispatcher.register(market.handlers)
  dispatcher.register(forge.handlers)
  dispatcher.register(territory.handlers)

  // Règles d'accès aux canaux temps réel, déclarées par les modules.
  const policies: ChannelPolicy[] = [
    realm.channelPolicy,
    ranking.channelPolicy,
    market.channelPolicy,
    forge.channelPolicy,
    achievements.channelPolicy,
    territory.channelPolicy,
  ]

  // 2. Application principale : toutes ses routes sont préfixées par /api.
  const app = new Hono<AppEnv>().basePath('/api')

  // 3. Aucune requête n'est traitée avant que la base de données soit prête.
  //    La promesse n'est réellement attendue qu'au démarrage ; ensuite, elle est déjà résolue.
  app.use(async (_c, next) => {
    await ready
    await next()
  })

  // 4. Toute erreur non prévue produit une réponse JSON uniforme,
  //    sans divulguer de détail technique au client.
  app.onError((error, c) => {
    // DETTE TECHNIQUE DT-018 (docs/qualite/dette-technique.md) : l'erreur est écrite en entier ;
    // celle de Drizzle contient la requête et ses paramètres, données personnelles comprises.
    console.error(error)
    return c.json({ error: { code: 'INTERNAL', message: 'Erreur interne' } }, 500)
  })

  // Une adresse inconnue produit elle aussi une réponse JSON, et non une page HTML.
  app.notFound((c) => c.json({ error: { code: 'NOT_FOUND', message: 'Route inconnue' } }, 404))

  // 5. Routes d'authentification (inscription, connexion, déconnexion, session),
  //    entièrement traitées par l'adaptateur d'authentification.
  app.on(['GET', 'POST'], '/auth/*', (c) => auth.handler(c.req.raw))

  // Tâches quotidiennes : réservées à la planification interne (instrumentation.ts), qui s'authentifie
  // par un secret, et non par une session de joueur.
  app.route(
    '/cron',
    createCronApi(
      {
        // Distribution des messages restés en attente dans la boîte d'envoi. Des messages
        // abandonnés produisent un avertissement dans les journaux : ils demandent un examen,
        // par le script scripts/dead-letters.ts.
        outbox: async () => {
          const result = { ...(await dispatcher.dispatch()), ...(await dispatcher.status()) }
          if (result.abandoned > 0) {
            console.warn(`Boîte d'envoi : ${result.abandoned} message(s) abandonné(s) à examiner`)
          }
          return result
        },
        // DETTE TECHNIQUE DT-017 (docs/qualite/dette-technique.md) : aucune tâche ne supprime
        // les sessions expirées, dont l'adresse IP et le navigateur restent conservés.
        // Signaux de présence trop anciens.
        map: worldMap.dailyTask,
        // Relais du flux publié par le Village extrait, s'il y en a un.
        ...(remoteRealm ? { realm: remoteRealm.dailyTask } : {}),
      },
      cronSecret,
      // Battement : distribution des messages arrivés à échéance (pas des marches, batailles),
      // puis, au plus toutes les cinq minutes, le jugement des victoires des parties.
      async () => {
        await dispatcher.dispatch()
        const now = (clock ?? Date.now)()
        if (now - lastJudged >= JUDGE_EVERY_MS) {
          lastJudged = now
          await games.service.checkVictories()
        }
        // Règles féodales : sécessions et événements aléatoires, pour chaque seigneur.
        if (now - lastFeudal >= FEUDAL_EVERY_MS && 'feudalTick' in realm) {
          lastFeudal = now
          await feudalPulse()
        }
      },
    ),
  )

  // Boîte de réception des messages du Village extrait : réservée au service, qui
  // s'authentifie par le secret partagé. Les réponses qu'un message produit, comme celle
  // de la Forge à une demande d'équipement, sont distribuées aussitôt.
  if (realmService) {
    app.route(
      '/internal',
      createInboxApi(dispatcher, realmService.secret, () => dispatcher.dispatch()),
    )
  }

  // Siège du joueur dans la partie qu'il a ouverte (cookie) : les modules du jeu le reçoivent
  // comme identifiant de joueur. Une partie terminée, ou l'archive, se consulte sans s'y jouer.
  const requireSeat = createMiddleware<AppEnv>(async (c, next) => {
    const account = c.var.userId
    const gameId = getCookie(c, GAME_COOKIE) ?? (archiveWithoutGame ? ARCHIVE_GAME : undefined)
    const seat =
      gameId === ARCHIVE_GAME && archiveWithoutGame
        ? { gameId, seatId: account }
        : gameId
          ? await games.service.seat(account, gameId)
          : null
    if (!seat) {
      return c.json({ error: { code: 'NO_GAME', message: 'Aucune partie ouverte' } }, 409)
    }
    const writes = c.req.method !== 'GET' && c.req.method !== 'HEAD'
    const playable = archiveWithoutGame && seat.gameId === ARCHIVE_GAME
    if (writes && !playable && (await games.service.isOver(seat.gameId))) {
      return c.json({ error: { code: 'GAME_ENDED', message: 'Partie terminée' } }, 409)
    }
    c.set('accountId', account)
    c.set('gameId', seat.gameId)
    c.set('userId', seat.seatId)
    await next()
  })

  // 6. Routes réservées aux joueurs connectés : toute requête anonyme est refusée (401).
  //    Chaque nouveau module dont les routes sont réservées aux joueurs est ajouté ici.
  app.use('/realm/*', requireUser(auth), requireSeat)
  app.use('/ranking/*', requireUser(auth), requireSeat)
  app.use('/market/*', requireUser(auth), requireSeat)
  app.use('/forge', requireUser(auth), requireSeat)
  app.use('/forge/*', requireUser(auth), requireSeat)
  app.use('/map', requireUser(auth), requireSeat)
  app.use('/map/*', requireUser(auth), requireSeat)
  app.use('/territory', requireUser(auth), requireSeat)
  app.use('/territory/*', requireUser(auth), requireSeat)
  app.use('/achievements', requireUser(auth), requireSeat)
  app.use('/achievements/*', requireUser(auth), requireSeat)
  app.use('/account', requireUser(auth))
  app.use('/account/*', requireUser(auth))
  app.use('/stream/*', requireUser(auth), requireSeat)
  app.use('/diplomacy', requireUser(auth), requireSeat)
  app.use('/diplomacy/*', requireUser(auth), requireSeat)
  app.use('/admin/*', requireUser(auth))
  app.use('/games', requireUser(auth))
  app.use('/games/*', requireUser(auth))

  // 7. Montage des sous-applications : chaque module reçoit son propre préfixe.
  //    Les appels sont chaînés afin que TypeScript conserve le type de chaque route.
  return app
    .route('/system', system.api)
    .route('/realm', realm.api)
    .route('/ranking', ranking.api)
    .route('/market', market.api)
    .route('/forge', forge.api)
    .route('/map', worldMap.api)
    .route('/achievements', achievements.api)
    .route('/territory', territory.api)
    .route('/diplomacy', diplomacy.api)
    .route('/account', createPrivacyApi(privacy))
    .route(
      '/admin',
      createAdminApi(
        auth.admin,
        privacy,
        (gameId) => games.service.close(gameId),
        (gameId, site) => territory.repairConquest(gameId, site),
        {
          configure: async (gameId, input) => {
            const parsed = ConfigureGameInput.safeParse(input)
            if (!parsed.success) return { ok: false, error: { code: 'INVALID_INPUT' } }
            const result = await games.service.configure(gameId, parsed.data)
            return result.ok ? { ok: true } : result
          },
          remove: async (gameId) => {
            const result = await games.service.remove(gameId)
            return result.ok ? { ok: true } : result
          },
        },
      ),
    )
    .route('/games', games.api)
    .route('/stream', createRealtimeApi({ store, policies, ...realtime }))
}

/** Type de l'application complète, déduit de ses routes. */
export type Api = ReturnType<typeof createApi>
