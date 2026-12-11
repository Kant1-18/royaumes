'use client'
import { hc } from 'hono/client'
import { type FormEvent, useCallback, useEffect, useState } from 'react'
import { LIFESTYLE_TEXTS } from '@/modules/realm/contracts'
import { Icon } from '@/ui/icons'
import type { DiplomacyApi } from './api'
import {
  DEFAULT_TERMS,
  type DiplomacyView,
  TREATY_KINDS,
  TREATY_TEXTS,
  type TreatyKind,
  type TreatyView,
  type VassalTerms,
} from './contracts'
import { CourtSection, LordCard } from './court-ui'

/** Client HTTP typé, déduit de la sous-application Hono du module. */
const client = hc<DiplomacyApi>('/api/diplomacy')

const ERRORS: Record<string, string> = {
  SELF: 'Un seigneur ne traite pas avec lui-même.',
  LORD_NOT_FOUND: 'Ce seigneur ne joue pas dans cette partie.',
  PERJURED: 'Parjure : personne n’écoute vos propositions pour le moment.',
  LIMIT: 'Vous tenez déjà autant de traités que vous le pouvez.',
  ALREADY: 'Un tel traité vous lie déjà à ce seigneur, ou attend sa réponse.',
  TREATY_NOT_FOUND: 'Ce traité n’existe plus.',
  NOT_ALLOWED: 'Seule l’autre partie peut faire cela.',
  TRIBUTE_NOT_READY: 'Le tribut a déjà été perçu aujourd’hui.',
  GAME_ENDED: 'La partie est terminée : elle se consulte, sans plus se jouer.',
  NOT_FEUDAL: 'Réservé aux nouvelles parties.',
  SITE_NOT_FOUND: 'Cette ville n’appartient plus à ce seigneur.',
  NOT_ENOUGH_PRESTIGE: 'Votre prestige ne suffit pas.',
  CLAIM_REQUIRED: 'Il faut une revendication prête sur cette ville.',
  PEACE_TREATY: 'Un traité de paix vous lie à ce seigneur : rompez-le d’abord.',
  TRUCE: 'Une trêve vous lie encore à ce seigneur.',
  WAR_NOT_FOUND: 'Cette guerre est terminée.',
  SCORE_TOO_LOW: 'Votre score de guerre ne suffit pas pour imposer la paix.',
  TITLE_REQUIRED: 'Il faut être au moins comte.',
  NOT_WEAKER: 'On n’exige un tribut que d’un seigneur de rang inférieur.',
  DEMAND_NOT_READY: 'Vous avez déjà exigé un tribut aujourd’hui.',
  DEMAND_NOT_FOUND: 'Cette exigence n’attend plus de réponse.',
  TOO_WEAK: 'Il vous faut au moins autant de bourgs que votre suzerain pour vous révolter.',
}

const date = (at: number) =>
  new Date(at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })

/** Onglet Diplomatie : les seigneurs de la partie, les traités, et les propositions. */
export function DiplomacyScreen() {
  const [view, setView] = useState<DiplomacyView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [to, setTo] = useState('')
  const [kind, setKind] = useState<TreatyKind>('non_aggression')
  const [terms, setTerms] = useState<VassalTerms>(DEFAULT_TERMS)

  const load = useCallback(async () => {
    const res = await client.index.$get()
    if (res.ok) setView((await res.json()).view)
  }, [])
  useEffect(() => {
    load()
    const timer = setInterval(load, 15_000)
    return () => clearInterval(timer)
  }, [load])

  async function handle(res: Response, success?: (body: Record<string, unknown>) => void) {
    const body = (await res.json()) as Record<string, unknown> & {
      view?: DiplomacyView
      error?: { code: string }
    }
    if (!res.ok) {
      setError(ERRORS[body.error?.code ?? ''] ?? 'Action impossible.')
      return
    }
    setError(null)
    if (body.view) setView(body.view)
    success?.(body)
  }

  async function propose(event: FormEvent) {
    event.preventDefault()
    if (!to) return
    const json = kind === 'vassalage' && view?.court ? { to, kind, terms } : { to, kind }
    await handle(await client.index.$post({ json }), () =>
      setNotice(`Proposition envoyée : ${TREATY_TEXTS[kind].name}.`),
    )
  }

  const act = async (id: string, action: 'accept' | 'refuse' | 'break' | 'tribute' | 'revolt') => {
    if (action === 'revolt') {
      const sure = window.confirm(
        'Se révolter ? Votre vassalité est suspendue, et une guerre d’indépendance commence : victorieux, vous êtes libre sans parjure ; vaincu, vous restez vassal.',
      )
      if (!sure) return
    }
    if (action === 'break') {
      const treaty = view?.treaties.find((t) => t.id === id)
      const early = treaty?.bindingUntil && treaty.bindingUntil > Date.now()
      const sure = window.confirm(
        early
          ? 'Rompre ce traité avant son terme fera de vous un parjure : aucune proposition, et des décisions plus chères pendant un temps. Rompre quand même ?'
          : 'Rompre ce traité ?',
      )
      if (!sure) return
    }
    const route = client[':id'][action]
    await handle(await route.$post({ param: { id } }), (body) => {
      if (action === 'tribute') {
        const paid = (body.paid ?? {}) as Record<string, number>
        const total = Object.values(paid).reduce((sum, n) => sum + n, 0)
        setNotice(`Tribut perçu : ${total} ressources.`)
      } else if (action === 'revolt') {
        setNotice('La révolte est déclarée.')
      } else if (action === 'break') {
        setNotice(body.perjury ? 'Traité rompu : vous voilà parjure.' : 'Traité rompu.')
      } else setNotice(null)
    })
  }

  if (!view) return <h1>Diplomatie</h1>
  const others = view.lords.filter((l) => l.seatId !== view.me)
  const incoming = view.treaties.filter((t) => t.status === 'proposed' && t.to === view.me)
  const outgoing = view.treaties.filter((t) => t.status === 'proposed' && t.from === view.me)
  const active = view.treaties.filter((t) => t.status === 'active')
  const past = view.treaties.filter((t) => !['proposed', 'active'].includes(t.status)).slice(0, 10)
  const partner = (t: TreatyView) => (t.from === view.me ? t.toName : t.fromName)

  return (
    <>
      <div className="screen-head">
        <div>
          <span className="eyebrow">Cours et chancelleries</span>
          <h1>Diplomatie</h1>
        </div>
        <span className="badge">
          {view.used} / {view.limit} traités
        </span>
      </div>
      {view.perjuredUntil && (
        <p className="error" role="status">
          Parjure jusqu’au {date(view.perjuredUntil)} : vos propositions ne sont pas reçues, vos
          décisions coûtent moitié plus, et l’impôt rapporte moitié moins.
        </p>
      )}
      {error && (
        <p className="error" role="status">
          {error}
        </p>
      )}
      {notice && (
        <p className="muted" role="status">
          {notice}
        </p>
      )}

      {view.court && (
        <CourtSection
          view={view}
          court={view.court}
          handle={async (res, success) => handle(await res, success ? () => success() : undefined)}
          onNotice={setNotice}
        />
      )}

      {incoming.length > 0 && (
        <section className="panel" aria-label="Propositions reçues">
          <h2>Propositions reçues</h2>
          <ul className="games">
            {incoming.map((t) => (
              <li key={t.id} className="game">
                <span>
                  <b>{TREATY_TEXTS[t.kind].name}</b> de {t.fromName}
                  <br />
                  <span className="muted">{TREATY_TEXTS[t.kind].rule}</span>
                </span>
                <span className="actions">
                  <button type="button" onClick={() => act(t.id, 'accept')}>
                    Accepter
                  </button>
                  <button type="button" className="ghost" onClick={() => act(t.id, 'refuse')}>
                    Refuser
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel" aria-label="Traités en vigueur">
        <h2>Traités en vigueur</h2>
        {active.length === 0 && <p className="muted">Aucun traité ne vous lie.</p>}
        <ul className="games">
          {active.map((t) => (
            <li key={t.id} className="game">
              <span>
                <b>{TREATY_TEXTS[t.kind].name}</b> avec {partner(t)}
                {t.kind === 'vassalage' && (
                  <span className="muted">
                    {' '}
                    · {t.from === view.me ? 'votre vassal' : 'votre suzerain'}
                  </span>
                )}
                {t.terms && (
                  <span className="muted">
                    {' '}
                    · tribut {Math.round(t.terms.tribute * 100)} %{t.terms.ost ? ' · ost' : ''}
                    {t.terms.protection ? ' · protection' : ''}
                  </span>
                )}
                <br />
                <span className="muted">
                  {t.bindingUntil && t.bindingUntil > Date.now()
                    ? `Engagé jusqu’au ${date(t.bindingUntil)}`
                    : 'Peut être rompu sans parjure'}
                </span>
              </span>
              <span className="actions">
                {t.canRevolt && (
                  <button type="button" onClick={() => act(t.id, 'revolt')}>
                    <Icon name="swords" /> Se révolter
                  </button>
                )}
                {t.kind === 'vassalage' && t.from === view.me && (t.terms?.tribute ?? 0.1) > 0 && (
                  <button
                    type="button"
                    disabled={(t.nextTributeAt ?? 0) > Date.now()}
                    title={
                      (t.nextTributeAt ?? 0) > Date.now()
                        ? `Prochain tribut le ${date(t.nextTributeAt ?? 0)}`
                        : undefined
                    }
                    onClick={() => act(t.id, 'tribute')}
                  >
                    <Icon name="coin" /> Percevoir le tribut
                  </button>
                )}
                <button type="button" className="ghost" onClick={() => act(t.id, 'break')}>
                  Rompre
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel" aria-label="Proposer un traité">
        <h2>Proposer un traité</h2>
        {others.length === 0 ? (
          <p className="muted">Aucun autre seigneur dans cette partie pour le moment.</p>
        ) : (
          <form className="create-form" onSubmit={propose}>
            <select aria-label="Seigneur" value={to} onChange={(e) => setTo(e.target.value)}>
              <option value="">Choisir un seigneur…</option>
              {others.map((l) => (
                <option key={l.seatId} value={l.seatId}>
                  {l.name}
                  {l.lifestyle ? ` (${LIFESTYLE_TEXTS[l.lifestyle].name})` : ''}
                </option>
              ))}
            </select>
            <fieldset className="lifestyles">
              <legend>Traité</legend>
              {TREATY_KINDS.map((k) => (
                <label key={k} className="lifestyle" data-selected={kind === k}>
                  <input
                    type="radio"
                    name="treaty"
                    value={k}
                    checked={kind === k}
                    onChange={() => setKind(k)}
                  />
                  <b>{TREATY_TEXTS[k].name}</b>
                  <span className="muted">{TREATY_TEXTS[k].rule}</span>
                </label>
              ))}
            </fieldset>
            {kind === 'vassalage' && view.court && (
              <fieldset className="terms">
                <legend>Contrat de vassalité</legend>
                <label>
                  Tribut
                  <select
                    value={terms.tribute}
                    onChange={(e) =>
                      setTerms({
                        ...terms,
                        tribute: Number(e.target.value) as VassalTerms['tribute'],
                      })
                    }
                  >
                    <option value={0}>Aucun</option>
                    <option value={0.1}>10 % par jour</option>
                    <option value={0.2}>20 % par jour</option>
                  </select>
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={terms.ost}
                    onChange={(e) => setTerms({ ...terms, ost: e.target.checked })}
                  />{' '}
                  Ost : le vassal rejoint les guerres du suzerain
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={terms.protection}
                    onChange={(e) => setTerms({ ...terms, protection: e.target.checked })}
                  />{' '}
                  Protection : le suzerain défend son vassal
                </label>
              </fieldset>
            )}
            <button type="submit" disabled={!to || view.perjuredUntil !== null}>
              Envoyer la proposition
            </button>
          </form>
        )}
        {outgoing.length > 0 && (
          <ul className="games">
            {outgoing.map((t) => (
              <li key={t.id} className="game">
                <span>
                  <b>{TREATY_TEXTS[t.kind].name}</b> proposé à {t.toName}
                </span>
                <button type="button" className="ghost" onClick={() => act(t.id, 'refuse')}>
                  Retirer
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {past.length > 0 && (
        <section className="panel" aria-label="Historique">
          <h2>Historique</h2>
          <ul className="games">
            {past.map((t) => (
              <li key={t.id} className="game">
                <span>
                  <b>{TREATY_TEXTS[t.kind].name}</b> avec {partner(t)}
                </span>
                <span className="muted">
                  {t.status === 'broken'
                    ? `Rompu par ${t.brokenBy === view.me ? 'vous' : partner(t)}${t.perjury ? ' (parjure)' : ''}`
                    : t.status === 'refused'
                      ? 'Refusé'
                      : 'Retiré'}
                  {t.endedAt ? ` · ${date(t.endedAt)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

/**
 * Relations avec un seigneur, depuis la fiche de sa ville sur la carte : les traités qui
 * vous lient, une proposition, et (règles féodales) revendications, guerre et tribut.
 */
export function LordDiplomacy({ seatId }: { seatId: string }) {
  const [view, setView] = useState<DiplomacyView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [kind, setKind] = useState<TreatyKind>('non_aggression')

  const load = useCallback(async () => {
    const res = await client.index.$get()
    if (res.ok) setView((await res.json()).view)
  }, [])
  useEffect(() => {
    load()
  }, [load])

  async function handle(res: Response, success?: () => void) {
    const body = (await res.json()) as { view?: DiplomacyView; error?: { code: string } }
    if (!res.ok) {
      setError(ERRORS[body.error?.code ?? ''] ?? 'Action impossible.')
      return
    }
    setError(null)
    if (body.view) setView(body.view)
    success?.()
  }

  if (!view) return <p className="muted">Chargement des relations…</p>
  const lord = view.lords.find((l) => l.seatId === seatId)
  const bonds = view.treaties.filter(
    (t) =>
      (t.status === 'active' || t.status === 'proposed') && (t.from === seatId || t.to === seatId),
  )
  const profile = view.court?.profiles.find((p) => p.seatId === seatId)
  return (
    <div className="lord-diplomacy">
      {lord?.lifestyle && (
        <p className="muted">Mode de vie : {LIFESTYLE_TEXTS[lord.lifestyle].name}</p>
      )}
      {bonds.length === 0 ? (
        <p className="muted">Aucun traité ne vous lie à ce seigneur.</p>
      ) : (
        <ul className="games">
          {bonds.map((t) => (
            <li key={t.id} className="game">
              <span>
                <b>{TREATY_TEXTS[t.kind].name}</b>{' '}
                <span className="muted">
                  {t.status === 'proposed'
                    ? t.from === view.me
                      ? '· proposé par vous'
                      : '· à accepter dans l’onglet Diplomatie'
                    : t.kind === 'vassalage'
                      ? t.from === view.me
                        ? '· votre vassal'
                        : '· votre suzerain'
                      : '· en vigueur'}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="lord-actions">
        <label>
          Traité
          <select value={kind} onChange={(e) => setKind(e.target.value as TreatyKind)}>
            {TREATY_KINDS.map((k) => (
              <option key={k} value={k}>
                {TREATY_TEXTS[k].name}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={view.perjuredUntil !== null}
          title={TREATY_TEXTS[kind].rule}
          onClick={async () =>
            handle(await client.index.$post({ json: { to: seatId, kind } }), () =>
              setNotice(`Proposition envoyée : ${TREATY_TEXTS[kind].name}.`),
            )
          }
        >
          Proposer
        </button>
      </div>
      {view.court && profile && (
        <ul className="lords">
          <LordCard
            view={view}
            court={view.court}
            profile={profile}
            now={Date.now()}
            handle={async (res, success) => handle(await res, success)}
            onNotice={setNotice}
          />
        </ul>
      )}
      {error && (
        <p className="error" role="status">
          {error}
        </p>
      )}
      {notice && (
        <p className="muted" role="status">
          {notice}
        </p>
      )}
    </div>
  )
}
