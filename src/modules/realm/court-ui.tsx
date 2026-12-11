'use client'
import { hc } from 'hono/client'
import { useState } from 'react'
import { compact } from '@/ui/cost'
import { Entity } from '@/ui/entity'
import { Icon } from '@/ui/icons'
import { useNow } from '@/ui/resources'
import { look } from '@/ui/theme'
import type { RealmApi } from './api'
import {
  type Army,
  armyAt,
  type CardEffect,
  COUNCIL_SEATS,
  COUNCIL_TEXTS,
  type CouncilSeat,
  type FeudalView,
  type GovernorView,
  headcount,
  TRAIT_TEXTS,
  UNITS,
  type Unit,
  type VillageView,
} from './contracts'

const client = hc<RealmApi>('/api/realm')

const ERRORS: Record<string, string> = {
  NOT_ENOUGH_PRESTIGE: 'Votre prestige ne suffit pas.',
  NOT_ENOUGH_PIETY: 'Votre piété ne suffit pas.',
  INSUFFICIENT_RESOURCES: 'Ressources insuffisantes.',
  GOVERNOR_NOT_FOUND: 'Ce bourg n’a pas de gouverneur.',
  IN_REVOLT: 'Ce bourg est en sécession.',
  NO_REVOLT: 'Ce bourg n’est plus en révolte.',
  CARD_NOT_FOUND: 'Cet événement est déjà passé.',
  EMPTY_ARMY: 'Choisissez au moins une unité.',
  NOT_ENOUGH_UNITS: 'Vous n’avez pas assez d’unités.',
  GAME_ENDED: 'La partie est terminée.',
}

/** Unités qui ne se battent pas contre des rebelles. */
const NOT_FIGHTING: readonly Unit[] = ['settler', 'transport', 'warship']

const hoursLeft = (ms: number) => {
  const hours = Math.max(0, ms) / 3_600_000
  return hours >= 1 ? `${Math.floor(hours)} h` : `${Math.ceil(hours * 60)} min`
}

const signed = (n: number) => (n > 0 ? `+${compact(n)}` : `−${compact(-n)}`)

/** Résumé lisible de l'effet d'un choix. */
function EffectChips({ effect }: { effect: CardEffect }) {
  const chips: { key: string; kind: string; text: string; bad: boolean }[] = []
  for (const [r, n] of Object.entries(effect.stock ?? {})) {
    if (n) chips.push({ key: r, kind: r, text: signed(n), bad: n < 0 })
  }
  for (const [u, n] of Object.entries(effect.units ?? {})) {
    if (n) chips.push({ key: u, kind: u, text: signed(n), bad: n < 0 })
  }
  if (effect.prestige) {
    chips.push({
      key: 'p',
      kind: 'prestige',
      text: signed(effect.prestige),
      bad: effect.prestige < 0,
    })
  }
  if (effect.piety) {
    chips.push({ key: 'f', kind: 'piety', text: signed(effect.piety), bad: effect.piety < 0 })
  }
  if (effect.science)
    chips.push({ key: 's', kind: 'science', text: signed(effect.science), bad: false })
  return (
    <span className="costs">
      {chips.map((c) => (
        <span key={c.key} className="cost" data-missing={c.bad || undefined}>
          <Entity kind={c.kind} /> {c.text}
        </span>
      ))}
      {effect.loyalty ? (
        <span className="cost" data-missing={effect.loyalty < 0 || undefined}>
          Loyauté {signed(effect.loyalty)}
        </span>
      ) : null}
      {effect.governorLoyalty ? (
        <span className="cost" data-missing={effect.governorLoyalty < 0 || undefined}>
          Loyauté du gouverneur {signed(effect.governorLoyalty)}
        </span>
      ) : null}
      {effect.modifier ? (
        <span className="cost" data-missing={effect.modifier.factor < 1 || undefined}>
          {effect.modifier.label} : production {effect.modifier.factor > 1 ? '+' : '−'}
          {Math.round(Math.abs(effect.modifier.factor - 1) * 100)} % pendant {effect.modifier.hours}{' '}
          h
        </span>
      ) : null}
      {chips.length === 0 && !effect.loyalty && !effect.governorLoyalty && !effect.modifier && (
        <span className="muted">Rien ne change.</span>
      )}
    </span>
  )
}

/** Barre de loyauté : la loyauté du moment, et l'équilibre vers lequel elle tend. */
function Loyalty({ loyalty, target }: { loyalty: number; target: number }) {
  const tone = loyalty < 20 ? 'danger' : loyalty < 40 ? 'warn' : 'ok'
  return (
    <div className="loyalty" data-tone={tone}>
      <div className="loyalty-track">
        <span style={{ width: `${loyalty}%` }} />
        <i style={{ left: `${target}%` }} title={`Tend vers ${target}`} />
      </div>
      <small>
        Loyauté {loyalty} {target > loyalty ? '↗' : target < loyalty ? '↘' : '='} {target}
        {loyalty < 20 && ' · risque de sécession'}
      </small>
    </div>
  )
}

/** Panneau de la Cour : prestige, piété, événement, gouverneurs, conseil, journal. */
export function CourtPanel({
  view,
  onView,
}: {
  view: VillageView
  onView: (view: VillageView) => void
}) {
  const feudal = view.feudal as FeudalView
  const now = useNow(1_000)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  async function run(request: Promise<Response>, success: string) {
    setBusy(true)
    const res = await request
    const body = (await res.json()) as { view?: VillageView; error?: { code: string } }
    setBusy(false)
    if (!res.ok || !body.view) {
      setMessage({ ok: false, text: ERRORS[body.error?.code ?? ''] ?? 'Action impossible.' })
      return
    }
    onView(body.view)
    setMessage({ ok: true, text: success })
  }

  const card = feudal.card
  const governed = feudal.governors.filter((g) => g.governor)

  return (
    <>
      <div className="screen-head">
        <div>
          <span className="eyebrow">Prestige, piété et vassaux</span>
          <h1>La Cour</h1>
        </div>
        <div className="court-standing">
          <span className="badge" title="Prestige">
            <Icon name="laurel" /> {compact(feudal.prestige)} prestige
          </span>
          <span className="badge" title="Piété">
            <Icon name="cross" /> {compact(feudal.piety)} piété ·{' '}
            {feudal.pietyPerHour.toFixed(1).replace('.', ',')}/h
          </span>
        </div>
      </div>
      <p className="muted court-intro">
        Le prestige se gagne par les armes, l’unification, les festins et les tournois ; il se perd
        par les défaites et le parjure. La piété vient des chapelles, de l’aumône et des
        pèlerinages. Tous deux paient les grandes décisions, les revendications et les guerres ; le
        prestige compte aussi pour la victoire de Prestige.
      </p>
      {(feudal.castle || feudal.crowned || feudal.reformed || feudal.modifiers.length > 0) && (
        <p className="court-marks">
          {feudal.castle && (
            <span className="special-chip">
              <Icon name="castle" /> Château : +20 % de défense
            </span>
          )}
          {feudal.crowned && (
            <span className="special-chip">
              <Icon name="crown" /> Couronné : +10 % de production
            </span>
          )}
          {feudal.reformed && (
            <span className="special-chip">
              <Icon name="laurel" /> Réforme impériale : +10 de loyauté
            </span>
          )}
          {feudal.modifiers.map((m) => (
            <span key={`${m.label}-${m.from}`} className="special-chip">
              {m.label} : production {m.factor > 1 ? '+' : '−'}
              {Math.round(Math.abs(m.factor - 1) * 100)} % · encore {hoursLeft(m.until - now)}
            </span>
          ))}
        </p>
      )}
      {message && (
        <p className={message.ok ? 'muted' : 'error'} role="status">
          {message.text}
        </p>
      )}

      {card && (
        <section className="court-card" aria-label="Événement">
          <span className="eyebrow">
            Événement · réponse avant {hoursLeft(card.expiresAt - now)}
          </span>
          <h2>{card.title}</h2>
          <p>{card.text}</p>
          <div className="court-choices">
            {card.choices.map((choice, i) => (
              <div key={choice.label} className="court-choice">
                <button
                  type="button"
                  disabled={busy || !choice.affordable}
                  onClick={() =>
                    run(
                      client.village.cards[':cardId'].$post({
                        param: { cardId: card.cardId },
                        json: { choice: i },
                      }),
                      `${card.title} : ${choice.label.toLowerCase()}.`,
                    )
                  }
                >
                  {choice.label}
                </button>
                <EffectChips effect={choice.effect} />
                {i === card.fallback && (
                  <small className="muted">Choix appliqué sans réponse.</small>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="court-section">
        <h2>
          <Icon name="houses" /> Gouverneurs des bourgs
        </h2>
        {feudal.governors.length === 0 && (
          <p className="muted">
            Chaque bourg (colonie unifiée, ou ville conquise) reçoit un gouverneur. Sa loyauté tend
            vers un équilibre : vos traits, votre prestige, un siège au conseil et la réforme
            impériale l’élèvent ; le parjure, l’impôt et les traits avides ou ambitieux l’abaissent.
            Sous 20, il peut faire sécession.
          </p>
        )}
        <div className="governors">
          {feudal.governors.map((g) => (
            <GovernorCard
              key={g.colonyId}
              entry={g}
              army={armyAt(view, now)}
              dismissCost={feudal.dismissCost}
              busy={busy}
              onDismiss={() => {
                if (
                  !window.confirm(
                    `Renvoyer ce gouverneur, contre ${feudal.dismissCost} de prestige ?`,
                  )
                )
                  return
                run(
                  client.village.governors[':colonyId'].dismiss.$post({
                    param: { colonyId: g.colonyId },
                  }),
                  'Un nouveau gouverneur est nommé.',
                )
              }}
              onQuell={(units) =>
                run(
                  client.village.colonies[':colonyId'].quell.$post({
                    param: { colonyId: g.colonyId },
                    json: { units },
                  }),
                  'Vos troupes ont affronté les rebelles.',
                )
              }
            />
          ))}
        </div>
      </section>

      <section className="court-section">
        <h2>
          <Icon name="crown" /> Conseil du royaume
        </h2>
        <p className="muted">
          Confiez chaque siège à un gouverneur : il en tire +15 de loyauté, et le royaume un bonus,
          doublé si le gouverneur a le trait de prédilection du siège.
        </p>
        <div className="council">
          {COUNCIL_SEATS.map((seat) => (
            <CouncilSeatCard
              key={seat}
              seat={seat}
              holder={feudal.council[seat]}
              governors={governed}
              busy={busy}
              onAppoint={(colonyId) =>
                run(
                  client.village.council.$post({ json: { seat, colonyId } }),
                  colonyId
                    ? `${COUNCIL_TEXTS[seat].name} nommé.`
                    : `Siège de ${COUNCIL_TEXTS[seat].name.toLowerCase()} libéré.`,
                )
              }
            />
          ))}
        </div>
      </section>

      <section className="court-section">
        <h2>
          <Icon name="laurel" /> Journal
        </h2>
        {feudal.ledger.length === 0 && <p className="muted">Rien encore.</p>}
        <ul className="ledger">
          {feudal.ledger.map((entry) => (
            <li key={`${entry.at}-${entry.reason}`}>
              <span className="muted">
                {new Date(entry.at).toLocaleString('fr-FR', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </span>{' '}
              {entry.reason}
              {entry.prestige !== 0 && (
                <span className="cost" data-missing={entry.prestige < 0 || undefined}>
                  <Entity kind="prestige" /> {signed(entry.prestige)}
                </span>
              )}
              {entry.piety !== 0 && (
                <span className="cost" data-missing={entry.piety < 0 || undefined}>
                  <Entity kind="piety" /> {signed(entry.piety)}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

function GovernorCard({
  entry,
  army,
  dismissCost,
  busy,
  onDismiss,
  onQuell,
}: {
  entry: GovernorView
  army: Army
  dismissCost: number
  busy: boolean
  onDismiss: () => void
  onQuell: (units: Partial<Army>) => void
}) {
  const [units, setUnits] = useState<Partial<Army>>({})
  const available = UNITS.filter((u) => !NOT_FIGHTING.includes(u) && army[u] > 0)
  if (entry.rebels) {
    return (
      <article className="governor" data-revolt>
        <h3>
          <Icon name="flame" /> {entry.colonyName} — en sécession
        </h3>
        <p className="muted">
          Le bourg ne vous obéit plus : votre production baisse de 10 %. Matez la révolte avec des
          troupes de la capitale ; victorieuses, elles y restent en garnison.
        </p>
        <p className="costs">
          Rebelles :
          {Object.entries(entry.rebels).map(([u, n]) => (
            <span key={u} className="cost">
              <Entity kind={u} /> {n}
            </span>
          ))}
        </p>
        <div className="quell">
          {available.map((u) => (
            <label key={u}>
              <Entity kind={u} />
              <input
                type="number"
                min={0}
                max={army[u]}
                value={units[u] ?? 0}
                aria-label={look(u).label}
                onChange={(e) =>
                  setUnits({
                    ...units,
                    [u]: Math.max(0, Math.min(army[u], Number(e.target.value))),
                  })
                }
              />
            </label>
          ))}
          {available.length === 0 && <span className="muted">Aucune troupe à la capitale.</span>}
        </div>
        <button
          type="button"
          disabled={busy || headcount(units) === 0}
          onClick={() => onQuell(units)}
        >
          Mater la révolte
        </button>
      </article>
    )
  }
  const g = entry.governor
  if (!g) return null
  return (
    <article className="governor">
      <h3>
        {g.name} <small className="muted">· {entry.colonyName}</small>
      </h3>
      <p className="traits">
        {g.traits.map((t) => (
          <span key={t} className="special-chip" title={TRAIT_TEXTS[t].effect}>
            {TRAIT_TEXTS[t].name}
          </span>
        ))}
        {entry.seat && (
          <span className="special-chip">
            <Icon name="crown" /> {COUNCIL_TEXTS[entry.seat].name}
          </span>
        )}
      </p>
      <p className="muted">{g.traits.map((t) => TRAIT_TEXTS[t].effect).join(' · ')}</p>
      <Loyalty loyalty={g.loyalty} target={g.target} />
      <button type="button" className="ghost" disabled={busy} onClick={onDismiss}>
        Renvoyer ({dismissCost} prestige)
      </button>
    </article>
  )
}

function CouncilSeatCard({
  seat,
  holder,
  governors,
  busy,
  onAppoint,
}: {
  seat: CouncilSeat
  holder: string | null
  governors: GovernorView[]
  busy: boolean
  onAppoint: (colonyId: string | null) => void
}) {
  const texts = COUNCIL_TEXTS[seat]
  const current = governors.find((g) => g.colonyId === holder)
  const strong = current?.governor?.traits.includes(texts.trait) === true
  return (
    <article className="council-seat" data-strong={strong || undefined}>
      <h3>{texts.name}</h3>
      <p className="muted">
        {texts.effect} ; {TRAIT_TEXTS[texts.trait].name.toLowerCase()} : {texts.strong}
      </p>
      <select
        value={holder ?? ''}
        disabled={busy || governors.length === 0}
        aria-label={`Titulaire : ${texts.name}`}
        onChange={(e) => onAppoint(e.target.value || null)}
      >
        <option value="">— Vacant —</option>
        {governors.map((g) => (
          <option key={g.colonyId} value={g.colonyId}>
            {g.governor?.name} ({g.colonyName})
          </option>
        ))}
      </select>
      {current && <p className="unify-count">{strong ? texts.strong : texts.effect}</p>}
    </article>
  )
}

/**
 * Gouverneur d'un bourg, depuis sa fiche sur la carte : traits, loyauté, siège au conseil,
 * renvoi, ou révolte à mater.
 */
export function GovernorPanel({
  view,
  colonyId,
  onView,
}: {
  view: VillageView
  colonyId: string
  onView: (view: VillageView) => void
}) {
  const now = useNow(5_000)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const entry = view.feudal?.governors.find((g) => g.colonyId === colonyId)
  if (!view.feudal || !entry) {
    return <p className="muted">Un gouverneur est nommé quand la colonie devient un bourg.</p>
  }
  const feudal = view.feudal

  async function run(request: Promise<Response>, success: string) {
    setBusy(true)
    const res = await request
    const body = (await res.json()) as { view?: VillageView; error?: { code: string } }
    setBusy(false)
    if (!res.ok || !body.view) {
      setMessage({ ok: false, text: ERRORS[body.error?.code ?? ''] ?? 'Action impossible.' })
      return
    }
    onView(body.view)
    setMessage({ ok: true, text: success })
  }

  return (
    <>
      <GovernorCard
        entry={entry}
        army={armyAt(view, now)}
        dismissCost={feudal.dismissCost}
        busy={busy}
        onDismiss={() => {
          if (
            !window.confirm(`Renvoyer ce gouverneur, contre ${feudal.dismissCost} de prestige ?`)
          ) {
            return
          }
          run(
            client.village.governors[':colonyId'].dismiss.$post({ param: { colonyId } }),
            'Un nouveau gouverneur est nommé.',
          )
        }}
        onQuell={(units) =>
          run(
            client.village.colonies[':colonyId'].quell.$post({
              param: { colonyId },
              json: { units },
            }),
            'Vos troupes ont affronté les rebelles.',
          )
        }
      />
      {entry.governor && (
        <label className="council-pick">
          Siège au conseil
          <select
            value={entry.seat ?? ''}
            disabled={busy}
            onChange={(e) => {
              const seat = (e.target.value || entry.seat) as CouncilSeat | null
              if (!seat) return
              run(
                client.village.council.$post({
                  json: { seat, colonyId: e.target.value ? colonyId : null },
                }),
                e.target.value ? `${COUNCIL_TEXTS[seat].name} nommé.` : 'Siège libéré.',
              )
            }}
          >
            <option value="">— Aucun —</option>
            {COUNCIL_SEATS.map((seat) => (
              <option key={seat} value={seat}>
                {COUNCIL_TEXTS[seat].name}
                {feudal.council[seat] && feudal.council[seat] !== colonyId ? ' (occupé)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {message && (
        <p className={message.ok ? 'muted' : 'error'} role="status">
          {message.text}
        </p>
      )}
    </>
  )
}
