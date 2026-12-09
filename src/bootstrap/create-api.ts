import { Hono } from 'hono'
import { createAchievementsModule } from '@/modules/achievements'
import { createDungeonModule } from '@/modules/dungeon'
import { createForgeModule } from '@/modules/forge'
import { createMapModule } from '@/modules/map'
import { createMarketModule } from '@/modules/market'
import { createRankingModule } from '@/modules/ranking'
import { createRealmModule, createRemoteRealmModule } from '@/modules/realm'
import { createSystemModule } from '@/modules/system'
import { createTavernModule } from '@/modules/tavern'
import { createTerritoryModule } from '@/modules/territory'
import { createIdentityPersonalData } from '@/platform/auth/personal-data'
import type { AuthPort } from '@/platform/auth/port'
import { createCronApi } from '@/platform/cron/cron-api'
import type { Db } from '@/platform/db/client'
import type { EventStore } from '@/platform/event-store/event-store'
import { requireUser } from '@/platform/http/require-user'
import type { AppEnv } from '@/platform/http/types'
import { createInboxApi } from '@/platform/outbox/inbox-api'
import { createDispatcher, type DispatcherOptions } from '@/platform/outbox/outbox'
import { createPrivacyService } from '@/platform/privacy/privacy'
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
}

/**
 * Racine de composition : le seul endroit du projet qui connaît à la fois
 * la plateforme technique et l'ensemble des modules.
 * Ajouter un module consiste à l'instancier ici, puis à monter son API.
 */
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
  const realm =
    remoteRealm ?? createRealmModule({ store, clock, dispatch: () => dispatcher.dispatch(), kick })
  const dungeon = createDungeonModule({ store, db, projections, clock })
  const ranking = createRankingModule({ db, projections })
  // Le Marché déclenche la distribution après ses commandes et ses consultations.
  const market = createMarketModule({
    store,
    db,
    projections,
    dispatch: () => dispatcher.dispatch(),
    clock,
  })

  const tavern = createTavernModule({ db, clock })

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
  const privacy = createPrivacyService(
    db,
    [
      realm.personalData,
      dungeon.personalData,
      market.personalData,
      forge.personalData,
      ranking.personalData,
      tavern.personalData,
      worldMap.personalData,
      territory.personalData,
      achievements.personalData,
      createIdentityPersonalData(db),
    ],
    clock,
  )

  // Gestionnaires de messages, déclarés par les modules et confiés au distributeur.
  dispatcher.register(realm.handlers)
  dispatcher.register(market.handlers)
  dispatcher.register(forge.handlers)
  dispatcher.register(territory.handlers)

  // Règles d'accès aux canaux temps réel, déclarées par les modules.
  const policies: ChannelPolicy[] = [
    realm.channelPolicy,
    dungeon.channelPolicy,
    ranking.channelPolicy,
    market.channelPolicy,
    forge.channelPolicy,
    tavern.channelPolicy,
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
        // Durée de conservation des données de la Taverne.
        // DETTE TECHNIQUE DT-017 (docs/qualite/dette-technique.md) : aucune tâche ne supprime
        // les sessions expirées, dont l'adresse IP et le navigateur restent conservés.
        tavern: tavern.dailyTask,
        // Signaux de présence trop anciens.
        map: worldMap.dailyTask,
        // Relais du flux publié par le Village extrait, s'il y en a un.
        ...(remoteRealm ? { realm: remoteRealm.dailyTask } : {}),
      },
      cronSecret,
      // Battement : distribution des messages arrivés à échéance (pas des marches, batailles).
      () => dispatcher.dispatch(),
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

  // 6. Routes réservées aux joueurs connectés : toute requête anonyme est refusée (401).
  //    Chaque nouveau module dont les routes sont réservées aux joueurs est ajouté ici.
  app.use('/realm/*', requireUser(auth))
  app.use('/dungeon/*', requireUser(auth))
  app.use('/ranking/*', requireUser(auth))
  app.use('/market/*', requireUser(auth))
  app.use('/tavern/*', requireUser(auth))
  app.use('/forge', requireUser(auth))
  app.use('/forge/*', requireUser(auth))
  app.use('/map', requireUser(auth))
  app.use('/map/*', requireUser(auth))
  app.use('/territory', requireUser(auth))
  app.use('/territory/*', requireUser(auth))
  app.use('/achievements', requireUser(auth))
  app.use('/achievements/*', requireUser(auth))
  app.use('/account', requireUser(auth))
  app.use('/account/*', requireUser(auth))
  app.use('/stream/*', requireUser(auth))

  // 7. Montage des sous-applications : chaque module reçoit son propre préfixe.
  //    Les appels sont chaînés afin que TypeScript conserve le type de chaque route.
  return app
    .route('/system', system.api)
    .route('/realm', realm.api)
    .route('/dungeon', dungeon.api)
    .route('/ranking', ranking.api)
    .route('/market', market.api)
    .route('/tavern', tavern.api)
    .route('/forge', forge.api)
    .route('/map', worldMap.api)
    .route('/achievements', achievements.api)
    .route('/territory', territory.api)
    .route('/account', createPrivacyApi(privacy))
    .route('/stream', createRealtimeApi({ store, policies, ...realtime }))
}

/** Type de l'application complète, déduit de ses routes. */
export type Api = ReturnType<typeof createApi>
