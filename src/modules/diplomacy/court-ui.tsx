'use client'
import { hc } from 'hono/client'
import { useState } from 'react'
import { titleOf } from '@/modules/territory/contracts'
import { Icon } from '@/ui/icons'
import type { DiplomacyApi } from './api'
import {
  CLAIM_PRESTIGE,
  type CourtView,
  DEMAND_PRESTIGE,
  DEMAND_RANK,
  DEMAND_SHARE,
  type DiplomacyView,
  ENFORCE_SCORE,
  UNJUST_WAR_PRESTIGE,
  WAR_GOAL_TEXTS,
  type WarAction,
  type WarView,
} from './contracts'

const client = hc<DiplomacyApi>('/api/diplomacy')

const date = (at: number) =>
  new Date(at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })

type Handle = (res: Promise<Response>, success?: () => void) => Promise<void>

/**
 * Règles féodales de la Diplomatie : guerres en cours, revendications, tributs exigés, et ce
 * qu'on peut entreprendre contre chaque seigneur.
 */
export function CourtSection({
  view,
  court,
  handle,
  onNotice,
}: {
  view: DiplomacyView
  court: CourtView
  handle: Handle
  onNotice: (text: string) => void
}) {
  const now = Date.now()
  const name = (seat: string) =>
    seat === view.me ? 'vous' : (view.lords.find((l) => l.seatId === seat)?.name ?? '?')
  const activeWars = court.wars.filter((w) => w.endedAt === null)
  const pastWars = court.wars.filter((w) => w.endedAt !== null)
  const incoming = court.demands.filter((d) => d.to === view.me && d.status === 'pending')

  const act = (war: WarView, action: WarAction, success: string) =>
    handle(
      client.wars[':id'][':action'].$post({
        param: { id: war.id, action },
      }) as unknown as Promise<Response>,
      () => onNotice(success),
    )

  return (
    <>
      <section className="panel" aria-label="Routes commerciales">
        <h2>
          <Icon name="coin" /> Routes commerciales · +{court.tradeGold.toFixed(1).replace('.', ',')}{' '}
          or/min
        </h2>
        <p className="muted">
          Chaque ville (capitale, colonie, bourg) ouvre une route, deux avec un port, puis une de
          plus à la Renaissance et à l’ère industrielle. Les routes se tracent d’elles-mêmes vers
          les villes les plus rentables : plus loin rapporte plus, une capitale ×1,5, une ville
          étrangère ×2 (avec un traité de commerce, de passage, d’alliance ou de vassalité), et d’un
          continent à l’autre, entre deux ports, ×1,5 encore.
        </p>
        {court.routes.length === 0 ? (
          <p className="muted">Aucune route pour le moment.</p>
        ) : (
          <ul className="games">
            {court.routes.map((r) => (
              <li key={`${r.from}-${r.to}`} className="game">
                <span>
                  <b>{r.fromName}</b> → {r.toName}
                  <span className="muted">
                    {r.foreign ? ` · ${name(r.partner)}` : ' · intérieure'}
                    {r.overseas ? ' · outre-mer' : ''}
                  </span>
                </span>
                <span className="cost">+{r.gold.toFixed(2).replace('.', ',')} or/min</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" aria-label="Guerres">
        <h2>
          <Icon name="swords" /> Guerres
        </h2>
        <p className="muted">
          Prendre une ville demande une guerre déclarée. Chaque bataille entre les deux camps fait
          bouger le score : à {ENFORCE_SCORE}, le camp en tête peut imposer la paix et obtenir son
          but. Une guerre dure sept jours au plus, puis la paix blanche tombe ; une trêve de trois
          jours suit chaque guerre.
        </p>
        {activeWars.length === 0 && <p className="muted">Aucune guerre en cours.</p>}
        {activeWars.map((war) => {
          const leader = war.attacker === view.me || war.defender === view.me
          const mine = war.attacker === view.me ? war.score : -war.score
          const onAttack = war.attackers.includes(view.me)
          return (
            <article key={war.id} className="war">
              <h3>
                {WAR_GOAL_TEXTS[war.goal].name}
                {war.siteName ? ` de ${war.siteName}` : ''} · {war.attackerName} contre{' '}
                {war.defenderName}
              </h3>
              <div className="war-score" role="img" aria-label={`Score : ${war.score}`}>
                <span
                  style={{
                    left: war.score >= 0 ? '50%' : `${50 + war.score / 2}%`,
                    width: `${Math.abs(war.score) / 2}%`,
                  }}
                  data-side={war.score >= 0 ? 'attack' : 'defense'}
                />
                <i />
              </div>
              <p className="muted">
                Score {war.score > 0 ? '+' : ''}
                {war.score} (attaquant) · vous êtes dans le camp{' '}
                {onAttack ? 'attaquant' : 'défenseur'}
                {' · '}
                Attaquants : {war.attackers.map(name).join(', ')} · Défenseurs :{' '}
                {war.defenders.map(name).join(', ')} · Fin au plus tard le {date(war.endsAt)}
              </p>
              {war.peaceOffer && (
                <p className="unify-count">Paix blanche proposée par {name(war.peaceOffer)}.</p>
              )}
              {leader && (
                <span className="actions">
                  <button
                    type="button"
                    disabled={mine < ENFORCE_SCORE}
                    title={
                      mine < ENFORCE_SCORE ? `Il faut un score de ${ENFORCE_SCORE}` : undefined
                    }
                    onClick={() => act(war, 'enforce', 'Paix imposée : la victoire est à vous.')}
                  >
                    Imposer la paix
                  </button>
                  {war.peaceOffer && war.peaceOffer !== view.me ? (
                    <button
                      type="button"
                      onClick={() => act(war, 'accept', 'Paix blanche signée.')}
                    >
                      Accepter la paix blanche
                    </button>
                  ) : war.peaceOffer === view.me ? (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => act(war, 'withdraw', 'Proposition retirée.')}
                    >
                      Retirer la proposition
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => act(war, 'offer', 'Paix blanche proposée.')}
                    >
                      Proposer la paix blanche
                    </button>
                  )}
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => {
                      if (window.confirm('Capituler ? L’adversaire obtient ce qu’il voulait.')) {
                        act(war, 'capitulate', 'Vous avez capitulé.')
                      }
                    }}
                  >
                    Capituler
                  </button>
                </span>
              )}
            </article>
          )
        })}
        {pastWars.length > 0 && (
          <ul className="games">
            {pastWars.map((war) => (
              <li key={war.id} className="game">
                <span>
                  {WAR_GOAL_TEXTS[war.goal].name} · {war.attackerName} contre {war.defenderName}
                </span>
                <span className="muted">
                  {war.outcome === 'victory'
                    ? `Victoire de ${war.attackerName}`
                    : war.outcome === 'defeat'
                      ? `Victoire de ${war.defenderName}`
                      : 'Paix blanche'}
                  {war.endedAt ? ` · ${date(war.endedAt)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {incoming.length > 0 && (
        <section className="panel" aria-label="Tributs exigés">
          <h2>Tributs exigés</h2>
          <ul className="games">
            {incoming.map((d) => (
              <li key={d.id} className="game">
                <span>
                  <b>{d.fromName}</b> exige {Math.round(DEMAND_SHARE * 100)} % de vos ressources.
                  <br />
                  <span className="muted">
                    Refuser (ou ne pas répondre avant le {date(d.expiresAt)}) lui donne une
                    revendication sur l’une de vos villes.
                  </span>
                </span>
                <span className="actions">
                  <button
                    type="button"
                    onClick={() =>
                      handle(
                        client.demands[':id'][':answer'].$post({
                          param: { id: d.id, answer: 'pay' },
                        }) as unknown as Promise<Response>,
                        () => onNotice('Tribut payé.'),
                      )
                    }
                  >
                    Payer
                  </button>
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      handle(
                        client.demands[':id'][':answer'].$post({
                          param: { id: d.id, answer: 'refuse' },
                        }) as unknown as Promise<Response>,
                        () => onNotice('Tribut refusé.'),
                      )
                    }
                  >
                    Refuser
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel" aria-label="Seigneurs">
        <h2>
          <Icon name="crown" /> Les seigneurs
        </h2>
        <p className="muted">
          Forgez une revendication sur une ville ({CLAIM_PRESTIGE} prestige, un jour ; moitié moins
          long en Intrigue), puis déclarez la guerre pour la prendre. Soumettre ou humilier un
          seigneur sans revendication coûte {UNJUST_WAR_PRESTIGE} de prestige. Comte et au-delà,
          vous pouvez exiger un tribut d’un seigneur de rang inférieur ({DEMAND_PRESTIGE} prestige,
          une fois par jour).
        </p>
        <ul className="lords">
          {court.profiles
            .filter((p) => p.seatId !== view.me)
            .map((p) => (
              <LordCard
                key={p.seatId}
                view={view}
                court={court}
                profile={p}
                now={now}
                handle={handle}
                onNotice={onNotice}
              />
            ))}
        </ul>
      </section>
    </>
  )
}

export function LordCard({
  view,
  court,
  profile,
  now,
  handle,
  onNotice,
}: {
  view: DiplomacyView
  court: CourtView
  profile: CourtView['profiles'][number]
  now: number
  handle: Handle
  onNotice: (text: string) => void
}) {
  const lord = view.lords.find((l) => l.seatId === profile.seatId)
  const [site, setSite] = useState(profile.sites[0]?.site ?? '')
  const [goal, setGoal] = useState<'conquest' | 'vassalize' | 'humiliate'>('conquest')
  const claims = court.claims.filter((c) => c.seat === view.me && c.target === profile.seatId)
  const ready = claims.filter((c) => c.status === 'ready')
  const [claimId, setClaimId] = useState('')
  const atWar = court.wars.some(
    (w) =>
      w.endedAt === null &&
      ((w.attackers.includes(view.me) && w.defenders.includes(profile.seatId)) ||
        (w.defenders.includes(view.me) && w.attackers.includes(profile.seatId))),
  )
  const truce = court.truces.find((t) => t.seat === profile.seatId)
  const bound = view.treaties.some(
    (t) =>
      t.status === 'active' &&
      ['non_aggression', 'defense', 'alliance', 'vassalage'].includes(t.kind) &&
      (t.from === profile.seatId || t.to === profile.seatId),
  )
  const canDemand =
    court.rank >= DEMAND_RANK && profile.rank < court.rank && court.nextDemandAt <= now
  const chosenClaim = goal === 'conquest' ? claimId || ready[0]?.id : claimId || undefined

  return (
    <li className="lord">
      <div>
        <b>{lord?.name ?? 'Seigneur'}</b>{' '}
        <span className="muted">
          · {titleOf(profile.rank) ?? 'sans titre'} · {profile.prestige} prestige ·{' '}
          {profile.boroughs} bourg{profile.boroughs > 1 ? 's' : ''}
        </span>
        {atWar && <span className="special-chip">En guerre</span>}
        {truce && <span className="special-chip">Trêve jusqu’au {date(truce.until)}</span>}
        {bound && <span className="special-chip">Traité de paix</span>}
      </div>
      {claims.length > 0 && (
        <p className="muted">
          Vos revendications :{' '}
          {claims
            .map(
              (c) =>
                `${c.siteName} (${c.status === 'ready' ? 'prête' : c.status === 'used' ? 'employée' : `prête le ${date(c.readyAt)}`})`,
            )
            .join(', ')}
        </p>
      )}
      <div className="lord-actions">
        <label>
          Ville
          <select value={site} onChange={(e) => setSite(e.target.value)}>
            {profile.sites.map((s) => (
              <option key={s.site} value={s.site}>
                {s.name}
                {s.capital ? ' (capitale)' : ''}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!site}
          onClick={() =>
            handle(
              client.claims.$post({
                json: { target: profile.seatId, site },
              }) as unknown as Promise<Response>,
              () => onNotice('Revendication en cours de forge.'),
            )
          }
        >
          Forger une revendication
        </button>
      </div>
      <div className="lord-actions">
        <label>
          But
          <select value={goal} onChange={(e) => setGoal(e.target.value as typeof goal)}>
            <option value="conquest">Conquête (revendication)</option>
            <option value="vassalize">Soumission</option>
            <option value="humiliate">Humiliation</option>
          </select>
        </label>
        {ready.length > 0 && (
          <label>
            Revendication
            <select value={claimId} onChange={(e) => setClaimId(e.target.value)}>
              {goal !== 'conquest' && <option value="">Aucune</option>}
              {ready.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.siteName}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          disabled={atWar || bound || !!truce || (goal === 'conquest' && ready.length === 0)}
          title={WAR_GOAL_TEXTS[goal].rule}
          onClick={() => {
            if (!window.confirm(`Déclarer la guerre à ${lord?.name ?? 'ce seigneur'} ?`)) return
            handle(
              client.wars.$post({
                json: {
                  target: profile.seatId,
                  goal,
                  ...(chosenClaim ? { claimId: chosenClaim } : {}),
                },
              }) as unknown as Promise<Response>,
              () => onNotice('La guerre est déclarée.'),
            )
          }}
        >
          <Icon name="swords" /> Déclarer la guerre
        </button>
        {court.rank >= DEMAND_RANK && (
          <button
            type="button"
            className="ghost"
            disabled={!canDemand}
            title={
              profile.rank >= court.rank
                ? 'Seulement à un seigneur de rang inférieur'
                : court.nextDemandAt > now
                  ? `Prochaine exigence le ${date(court.nextDemandAt)}`
                  : undefined
            }
            onClick={() =>
              handle(
                client.demands.$post({
                  json: { target: profile.seatId },
                }) as unknown as Promise<Response>,
                () => onNotice('Tribut exigé.'),
              )
            }
          >
            <Icon name="coin" /> Exiger un tribut
          </button>
        )}
      </div>
    </li>
  )
}
