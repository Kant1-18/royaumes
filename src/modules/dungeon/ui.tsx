'use client'
import { hc } from 'hono/client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useChannel } from '@/platform/realtime/use-channel'
import { Entity } from '@/ui/entity'
import {
  AnimatedNumber,
  AnimatePresence,
  CountdownRing,
  HealthBar,
  motion,
  Reveal,
  rise,
  SPRING,
  stagger,
} from '@/ui/motion'
import { DungeonScene, type SceneFighter } from '@/ui/scene'
import { useCountdown } from '@/ui/use-countdown'
import type { DungeonApi } from './api'
import {
  type Action,
  DIFFICULTIES,
  type Difficulty,
  type Effect,
  type GameError,
  type GameView,
  gameChannel,
  MAX_HEROES,
  MONSTERS,
  type Monster,
  type OpenGame,
  ROUND_MS,
} from './contracts'

/** Client HTTP typé, déduit de la sous-application Hono du module. */
const client = hc<DungeonApi>('/api/dungeon')

/** Erreurs que l'API peut renvoyer : erreurs métier et erreur de validation. */
type ApiError = { code: GameError['code'] | 'INVALID_INPUT'; message?: string }

/** Message affiché au joueur pour chaque erreur. */
const ERRORS: Record<ApiError['code'], string> = {
  INVALID_INPUT: 'Saisie invalide.',
  GAME_NOT_FOUND: 'Expédition introuvable.',
  ALREADY_EXISTS: 'Expédition déjà ouverte.',
  WRONG_PHASE: "Cette action n'est plus possible.",
  GAME_FULL: "L'expédition est complète.",
  ALREADY_JOINED: "Vous faites déjà partie de l'expédition.",
  NOT_A_MEMBER: "Vous ne faites pas partie de l'expédition.",
  NOT_HOST: "Seul l'hôte peut lancer l'expédition.",
  NOT_YOUR_TURN: "Ce n'est pas votre tour.",
  HERO_DOWN: 'Votre héros est tombé.',
  ROUND_OVER: 'La manche est déjà terminée.',
  ALREADY_CHOSEN: 'Vous avez déjà choisi votre action.',
  INVALID_TARGET: 'Cible invalide.',
}

/** Libellé de chaque niveau de difficulté. */
const DIFFICULTY_LABELS: Record<Difficulty, string> = { easy: 'Facile', hard: 'Difficile' }

/** Groupe de héros qui garde l'entrée du donjon, sur l'écran d'accueil. */
const LOBBY_PARTY: SceneFighter[] = [
  { id: 'lobby-1', kind: 'hero', hp: 1, maxHp: 1 },
  { id: 'lobby-2', kind: 'companion', hp: 1, maxHp: 1 },
  { id: 'lobby-3', kind: 'hero', hp: 1, maxHp: 1 },
]

/** Libellé affiché pour chaque état de la connexion temps réel. */
const STATUS_LABELS = {
  connecting: 'Connexion...',
  open: 'Temps réel connecté',
  reconnecting: 'Reconnexion...',
} as const

// ---------------------------------------------------------------------------
// Liste des expéditions ouvertes
// ---------------------------------------------------------------------------

/** Écran d'accueil du Donjon : expéditions ouvertes et ouverture d'une expédition. */
export function DungeonLobby() {
  const router = useRouter()
  const [games, setGames] = useState<OpenGame[] | undefined>(undefined)
  const [difficulty, setDifficulty] = useState<Difficulty>('easy')

  const refresh = useCallback(async () => {
    const res = await client.games.$get()
    if (res.ok) setGames((await res.json()).games)
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  async function open() {
    const res = await client.games.$post({ json: { difficulty } })
    if (res.ok) router.push(`/dungeon/${(await res.json()).gameId}`)
  }

  return (
    <>
      <div className="screen-head">
        <div>
          <span className="eyebrow">Les profondeurs</span>
          <h1>
            <Entity kind="dungeon" /> Donjon
          </h1>
        </div>
      </div>

      <DungeonScene
        phase="lobby"
        room={-1}
        heroes={LOBBY_PARTY}
        monsters={[]}
        overlay={
          <div className="row" style={{ width: '100%', justifyContent: 'space-between' }}>
            <fieldset className="segmented" aria-label="Niveau de difficulté" style={{ margin: 0 }}>
              {DIFFICULTIES.map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={difficulty === level}
                  onClick={() => setDifficulty(level)}
                >
                  {difficulty === level && (
                    <motion.span
                      layoutId="difficulty-pill"
                      className="seg-pill"
                      transition={SPRING}
                    />
                  )}
                  <span>{DIFFICULTY_LABELS[level]}</span>
                </button>
              ))}
            </fieldset>
            <motion.button
              type="button"
              onClick={open}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.95 }}
            >
              Ouvrir une nouvelle expédition
            </motion.button>
          </div>
        }
      />

      <Reveal className="panel" label="Expéditions ouvertes" delay={0.1}>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <h2>Expéditions ouvertes</h2>
          <button className="link" type="button" onClick={refresh}>
            Actualiser
          </button>
        </div>
        {games?.length === 0 && <p className="muted">Aucune expédition ouverte pour le moment.</p>}
        <motion.ul className="games" variants={stagger} initial="hidden" animate="show">
          <AnimatePresence>
            {games?.map((game) => (
              <motion.li key={game.gameId} variants={rise} layout exit={{ opacity: 0, x: -20 }}>
                <span className="row" style={{ gap: 14 }}>
                  <span>
                    Expédition de <strong>{game.hostName}</strong>
                  </span>
                  <span className="slots" title={`${game.heroCount}/${MAX_HEROES} héros`}>
                    {Array.from({ length: MAX_HEROES }, (_, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: les places sont fixes et ordonnées.
                      <span key={i} data-on={i < game.heroCount} />
                    ))}
                  </span>
                  <span className="sr-only">
                    ({game.heroCount}/{MAX_HEROES} héros)
                  </span>
                </span>
                <Link className="button" href={`/dungeon/${game.gameId}`}>
                  Voir
                </Link>
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ul>
      </Reveal>
    </>
  )
}

// ---------------------------------------------------------------------------
// Expédition
// ---------------------------------------------------------------------------

/** Nom affiché d'un monstre, numéroté si la salle en contient plusieurs du même type. */
function monsterName(monster: Monster, monsters: Monster[]) {
  const sameKind = monsters.filter((other) => other.kind === monster.kind)
  const name = MONSTERS[monster.kind].name
  return sameKind.length > 1 ? `${name} ${sameKind.indexOf(monster) + 1}` : name
}

/** Description d'une action, telle que le joueur l'a choisie. */
function describeAction(action: Action, nameOf: (id: string) => string) {
  if (action.type === 'attack') return `attaquer ${nameOf(action.target)}`
  if (action.type === 'heal') return `soigner ${nameOf(action.target)}`
  return 'se défendre'
}

/** Préposition « de » devant un verbe à l'infinitif, élidée devant une voyelle. */
const ofVerb = (text: string) => (/^[aeéiou]/i.test(text) ? `d'${text}` : `de ${text}`)

/** Description d'un effet de la dernière manche. */
function describeEffect(effect: Effect, nameOf: (id: string) => string) {
  return effect.kind === 'damage'
    ? `${nameOf(effect.source)} inflige ${effect.amount} dégâts à ${nameOf(effect.target)}`
    : `${nameOf(effect.source)} rend ${effect.amount} points de vie à ${nameOf(effect.target)}`
}

/** Écran d'une expédition : salon, exploration, combat et fin de l'expédition. */
export function DungeonGame({ gameId, userId }: { gameId: string; userId: string }) {
  // undefined : chargement en cours ; null : expédition introuvable.
  const [view, setView] = useState<GameView | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const param = { id: gameId }

  // REQUÊTE : lecture de la vue de l'expédition, filtrée pour le joueur.
  const refresh = useCallback(async () => {
    const res = await client.games[':id'].$get({ param: { id: gameId } })
    if (res.ok) setView((await res.json()).view)
    else if (res.status === 404) setView(null)
  }, [gameId])

  useEffect(() => {
    refresh()
  }, [refresh])

  // TEMPS RÉEL : seuls les membres écoutent le canal de l'expédition. Le canal ne transmet
  // aucune donnée : chaque notification provoque une relecture de la vue filtrée.
  const status = useChannel(view?.isMember ? gameChannel(gameId) : null, refresh)

  // COMMANDES : chaque réponse contient la vue à jour, ou une erreur.
  function handle(body: { view: GameView } | { error: ApiError }) {
    if ('error' in body) {
      setError(ERRORS[body.error.code])
      refresh()
    } else {
      setError(null)
      setView(body.view)
    }
  }
  const addCompanion = async () =>
    handle(await (await client.games[':id'].companion.$post({ param })).json())
  const join = async () => handle(await (await client.games[':id'].join.$post({ param })).json())
  const start = async () => handle(await (await client.games[':id'].start.$post({ param })).json())
  const openDoor = async () =>
    handle(await (await client.games[':id'].door.$post({ param })).json())
  async function act(action: Action) {
    if (!view) return
    const res = await client.games[':id'].action.$post({
      param,
      json: { round: view.round, action },
    })
    handle(await res.json())
  }

  // ÉCHÉANCE : lorsque le compte à rebours d'une manche ou d'un tour d'exploration atteint
  // zéro, la commande d'échéance fait enregistrer la suite de l'expédition, et donc
  // notifier tous les membres.
  const checkDeadline = useCallback(async () => {
    const res = await client.games[':id'].deadline.$post({ param: { id: gameId } })
    if (res.ok) setView((await res.json()).view)
  }, [gameId])
  const remaining = useCountdown(
    view?.isMember && (view.phase === 'combat' || view.phase === 'exploring')
      ? view.deadline
      : null,
    checkDeadline,
  )

  // Durée totale de l'échéance en cours, pour l'anneau du compte à rebours : elle est mesurée
  // à la première lecture de chaque échéance.
  const span = useRef<{ deadline: number | null; total: number }>({ deadline: null, total: 1 })
  if (view?.deadline != null && remaining !== null && span.current.deadline !== view.deadline) {
    span.current = { deadline: view.deadline, total: Math.max(1, remaining) }
  }

  const title = (
    <div className="screen-head">
      <div>
        <span className="eyebrow">Expédition</span>
        <h1>
          <Entity kind="dungeon" /> Expédition{' '}
          {view && (
            <span className="badge" data-tone={view.difficulty}>
              {DIFFICULTY_LABELS[view.difficulty]}
            </span>
          )}
        </h1>
      </div>
      {view?.isMember && (
        <span className="status" data-status={status}>
          {STATUS_LABELS[status]}
        </span>
      )}
    </div>
  )

  if (view === undefined) return title
  if (view === null) {
    return (
      <>
        {title}
        <p className="error">{ERRORS.GAME_NOT_FOUND}</p>
        <Link href="/dungeon">Retour au Donjon</Link>
      </>
    )
  }

  // Noms des combattants, pour décrire les actions et les effets.
  const nameOf = (id: string) => {
    const hero = view.heroes.find((h) => h.id === id)
    if (hero) return hero.name
    const monster = view.monsters.find((m) => m.id === id)
    return monster ? monsterName(monster, view.monsters) : id
  }
  const me = view.heroes.find((hero) => hero.id === userId)
  const standingMonsters = view.monsters.filter((monster) => monster.hp > 0)
  const standingHeroes = view.heroes.filter((hero) => hero.hp > 0)
  const canAct = view.phase === 'combat' && !!me && me.hp > 0 && !me.action
  // Durée d'une manche connue ; pour un tour d'exploration, la première valeur observée.
  const total = view.phase === 'combat' ? ROUND_MS / 1000 : span.current.total

  return (
    <>
      {title}

      {/* Progression dans les salles du donjon. */}
      {view.phase !== 'lobby' && (
        <ol
          className="track"
          aria-label={`Salle ${view.room + 1} sur ${view.roomCount}`}
          style={{ listStyle: 'none', padding: 0, margin: '8px 0 0' }}
        >
          {Array.from({ length: view.roomCount }, (_, i) => {
            const state = i < view.room ? 'done' : i === view.room ? 'current' : 'next'
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: les salles sont fixes et ordonnées.
              <li key={i} className="row" style={{ gap: 0 }}>
                {i > 0 && <span className="link" data-done={i <= view.room} />}
                <motion.span
                  className="node"
                  data-state={state}
                  initial={false}
                  animate={state === 'current' ? { scale: [1, 1.2, 1] } : { scale: 1 }}
                  transition={{ duration: 0.6 }}
                >
                  {i === view.roomCount - 1 ? <Entity kind="troll" /> : i + 1}
                </motion.span>
              </li>
            )
          })}
        </ol>
      )}

      <DungeonScene
        phase={view.phase}
        room={view.room}
        roomKind={view.currentRoom?.kind ?? null}
        heroes={view.heroes.map((hero) => ({
          id: hero.id,
          kind: hero.companion ? 'companion' : 'hero',
          hp: hero.hp,
          maxHp: hero.maxHp,
          me: hero.id === userId,
          turn: view.turnHeroId === hero.id,
        }))}
        monsters={view.monsters.map((monster) => ({
          id: monster.id,
          kind: monster.kind,
          hp: monster.hp,
          maxHp: monster.maxHp,
        }))}
        lastRound={view.lastRound}
        onPickMonster={canAct ? (target) => act({ type: 'attack', target }) : undefined}
        top={
          <>
            <span className="badge">
              <Entity kind="gold" /> <AnimatedNumber value={view.loot} />
            </span>
            {remaining !== null && (
              <CountdownRing
                seconds={remaining}
                total={total}
                title={
                  view.phase === 'exploring' ? "La porte s'ouvrira d'elle-même" : 'Fin de la manche'
                }
              />
            )}
          </>
        }
        overlay={
          <span className="hint">
            {canAct ? 'Cliquez un monstre pour l’attaquer' : 'Glissez pour observer la salle'}
          </span>
        }
      />

      <div className={view.phase === 'combat' ? 'combat-grid' : undefined}>
        {/* Héros de l'expédition. */}
        <section className="panel" aria-label="Héros">
          <h2>Héros</h2>
          <motion.div className="heroes" variants={stagger} initial="hidden" animate="show">
            {view.heroes.map((hero) => (
              <motion.div
                key={hero.id}
                className="fighter"
                data-down={hero.hp <= 0}
                data-me={hero.id === userId}
                variants={rise}
                layout
              >
                <div className="f-head">
                  <span className="f-name">
                    <Entity kind={hero.companion ? 'companion' : 'hero'} /> {hero.name}
                  </span>
                  <span className="row" style={{ gap: 6 }}>
                    {hero.id === view.hostId && <span className="badge">hôte</span>}
                    {view.phase === 'combat' && hero.ready && <span className="ok">prêt</span>}
                    {view.turnHeroId === hero.id && <span className="ok">à son tour</span>}
                  </span>
                </div>
                {hero.companion && <span className="hp-text">Piloté par l'ordinateur</span>}
                <HealthBar hp={hero.hp} max={hero.maxHp} label={`Points de vie de ${hero.name}`} />
                <span className="hp-text">
                  {hero.hp}/{hero.maxHp} PV
                </span>
              </motion.div>
            ))}
          </motion.div>
        </section>

        {/* Combat : monstres et choix de l'action. */}
        {view.phase === 'combat' && (
          <Reveal className="panel" label="Combat">
            <h2>
              Combat - salle {view.room + 1}, manche {view.round}
            </h2>
            <div className="monsters">
              {view.monsters.map((monster) => (
                <motion.div
                  key={monster.id}
                  className="fighter"
                  data-side="monster"
                  data-down={monster.hp <= 0}
                  layout
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                >
                  <div className="f-head">
                    <span className="f-name">
                      <Entity kind={monster.kind} /> {monsterName(monster, view.monsters)}
                    </span>
                  </div>
                  <HealthBar
                    hp={monster.hp}
                    max={monster.maxHp}
                    label={`Points de vie de ${monsterName(monster, view.monsters)}`}
                  />
                  <span className="hp-text">
                    {monster.hp}/{monster.maxHp} PV
                  </span>
                </motion.div>
              ))}
            </div>
            <AnimatePresence mode="wait">
              {canAct && (
                <motion.div
                  key="actions"
                  className="actions"
                  variants={stagger}
                  initial="hidden"
                  animate="show"
                  exit={{ opacity: 0, y: 8 }}
                >
                  {standingMonsters.map((monster) => (
                    <motion.button
                      key={monster.id}
                      type="button"
                      className="action"
                      data-kind="attack"
                      variants={rise}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => act({ type: 'attack', target: monster.id })}
                    >
                      Attaquer {monsterName(monster, view.monsters)}
                      <small>
                        {monster.hp}/{monster.maxHp} PV
                      </small>
                    </motion.button>
                  ))}
                  <motion.button
                    type="button"
                    className="action"
                    data-kind="defend"
                    variants={rise}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => act({ type: 'defend' })}
                  >
                    Se défendre
                    <small>Divise par deux les dégâts reçus</small>
                  </motion.button>
                  {standingHeroes.map((hero) => (
                    <motion.button
                      key={hero.id}
                      type="button"
                      className="action"
                      data-kind="heal"
                      variants={rise}
                      whileTap={{ scale: 0.95 }}
                      onClick={() => act({ type: 'heal', target: hero.id })}
                    >
                      Soigner {hero.name}
                      <small>
                        {hero.hp}/{hero.maxHp} PV
                      </small>
                    </motion.button>
                  ))}
                </motion.div>
              )}
              {me?.action && (
                <motion.p
                  key="chosen"
                  className="muted"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                >
                  Votre choix : {describeAction(me.action, nameOf)}. En attente des autres héros.
                </motion.p>
              )}
            </AnimatePresence>
          </Reveal>
        )}
      </div>

      {/* Salon : rejoindre ou lancer l'expédition. */}
      {view.phase === 'lobby' && (
        <Reveal className="panel" label="Salon">
          <p className="muted">
            Communiquez l'adresse de cette page aux joueurs que vous souhaitez inviter.
          </p>
          <div className="row">
            {!view.isMember && view.heroes.length < MAX_HEROES && (
              <motion.button type="button" onClick={join} whileTap={{ scale: 0.95 }}>
                Rejoindre l'expédition
              </motion.button>
            )}
            {view.isHost && view.heroes.length < MAX_HEROES && (
              <motion.button
                type="button"
                className="ghost"
                onClick={addCompanion}
                whileTap={{ scale: 0.95 }}
              >
                <Entity kind="companion" /> Ajouter un compagnon
              </motion.button>
            )}
            {view.isHost && (
              <motion.button
                type="button"
                onClick={start}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.95 }}
              >
                Entrer dans le donjon
              </motion.button>
            )}
          </div>
          {view.isMember && !view.isHost && (
            <p className="muted">En attente du lancement par l'hôte.</p>
          )}
        </Reveal>
      )}

      {/* Exploration : ouvrir la porte suivante, à tour de rôle. */}
      {view.phase === 'exploring' && (
        <Reveal className="panel" label="Exploration">
          <h2>Exploration</h2>
          <AnimatePresence mode="wait">
            <motion.p
              key={view.room}
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
            >
              Salle {view.room + 1} sur {view.roomCount}
              {view.currentRoom?.kind === 'treasure' &&
                ` : un trésor de ${view.currentRoom.gold} or`}
              {view.currentRoom?.kind === 'empty' && ' : une salle vide'}
              {' - '}
              <Entity kind="gold" /> {view.loot}
            </motion.p>
          </AnimatePresence>
          {view.turnHeroId === userId ? (
            <motion.button
              type="button"
              onClick={openDoor}
              animate={{
                boxShadow: ['0 0 0 0 rgb(226 169 79 / 0.6)', '0 0 0 14px rgb(226 169 79 / 0)'],
              }}
              transition={{ duration: 1.6, repeat: Number.POSITIVE_INFINITY }}
              whileTap={{ scale: 0.95 }}
            >
              <Entity kind="door" /> Ouvrir la porte suivante
            </motion.button>
          ) : (
            <p className="muted">Au tour de {nameOf(view.turnHeroId ?? '')}.</p>
          )}
        </Reveal>
      )}

      {/* Fin de l'expédition. */}
      {(view.phase === 'won' || view.phase === 'lost') && (
        <motion.div
          className="panel outcome"
          data-phase={view.phase}
          initial={{ opacity: 0, scale: 0.85, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 200, damping: 18 }}
        >
          <h2>{view.phase === 'won' ? 'Victoire !' : 'Défaite...'}</h2>
          <p>
            Butin de l'expédition : <Entity kind="gold" /> <AnimatedNumber value={view.loot} />
          </p>
          <Link className="button" href="/dungeon">
            Retour au Donjon
          </Link>
        </motion.div>
      )}

      {/* Résultat de la dernière manche, connu de tous une fois la manche résolue. */}
      {view.lastRound && (
        <section className="panel" aria-label="Dernière manche">
          <h2>Manche {view.lastRound.round}</h2>
          <AnimatePresence mode="wait">
            <motion.ul
              key={view.lastRound.round}
              className="log"
              variants={stagger}
              initial="hidden"
              animate="show"
              exit={{ opacity: 0 }}
            >
              {Object.entries(view.lastRound.actions).map(([heroId, action]) => (
                <motion.li key={heroId} variants={rise}>
                  {nameOf(heroId)} a choisi {ofVerb(describeAction(action, nameOf))}.
                </motion.li>
              ))}
              {view.lastRound.effects.map((effect) => (
                // Chaque combattant n'agit qu'une fois par manche : ce triplet identifie l'effet.
                <motion.li
                  key={`${effect.kind}-${effect.source}-${effect.target}`}
                  data-kind={effect.kind}
                  variants={rise}
                >
                  <b>
                    {effect.kind === 'damage' ? '-' : '+'}
                    {effect.amount}
                  </b>
                  {describeEffect(effect, nameOf)}.
                </motion.li>
              ))}
            </motion.ul>
          </AnimatePresence>
        </section>
      )}

      <AnimatePresence>
        {error && (
          <motion.p
            className="error"
            role="status"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </>
  )
}
