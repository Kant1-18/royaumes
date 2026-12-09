'use client'
import { hc } from 'hono/client'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { RECIPES } from '@/modules/forge/contracts'
import { useInventory } from '@/modules/forge/ui'
import { RESOURCES } from '@/modules/realm/contracts'
import { useChannel } from '@/platform/realtime/use-channel'
import { Affordability, affordable, Cost } from '@/ui/cost'
import { Entity } from '@/ui/entity'
import { AnimatePresence, motion, SPRING } from '@/ui/motion'
import { useResources } from '@/ui/resources'
import { MarketScene, type MarketStall } from '@/ui/scene'
import { look } from '@/ui/theme'
import type { MarketApi } from './api'
import {
  type Amounts,
  MARKET_CHANNEL,
  type MarketList,
  type OfferError,
  type OfferStatus,
  type OfferView,
} from './contracts'

/** Client HTTP typé, déduit de la sous-application Hono du module. */
const client = hc<MarketApi>('/api/market')

/** Libellé affiché pour chaque état de la connexion temps réel. */
const STATUS_LABELS = {
  connecting: 'Connexion...',
  open: 'Temps réel connecté',
  reconnecting: 'Reconnexion...',
} as const

/** Libellé de chaque état d'une offre. */
const OFFER_STATUS: Record<OfferStatus, string> = {
  reserving: 'Réservation en cours',
  open: 'Ouverte',
  settling: 'Règlement en cours',
  completed: 'Échange conclu',
  rejected: 'Refusée : stock insuffisant',
  withdrawn: 'Retirée',
}

/** Message affiché au joueur pour chaque erreur. */
const ERRORS: Record<OfferError['code'] | 'INVALID_INPUT', string> = {
  INVALID_INPUT: 'Saisie invalide.',
  OFFER_NOT_FOUND: 'Offre introuvable.',
  ALREADY_EXISTS: 'Offre déjà publiée.',
  NOT_OPEN: "L'offre n'est plus disponible.",
  OWN_OFFER: 'Vous ne pouvez pas accepter votre propre offre.',
  NOT_SELLER: 'Seul le vendeur peut retirer son offre.',
  EXPIRED: "L'offre a expiré.",
  NOT_EXPIRED: "L'offre n'a pas expiré.",
}

/** Biens d'un côté de l'offre : une ressource du Village, ou un objet de la Forge. */
type Goods = { good: string; amount: number }

/** Délai entre deux relectures, et nombre maximal de relectures, comme pour le Classement. */
const RETRY_MS = 1_000
const MAX_READS = 10

/** Affiche des quantités de biens : « 60 bois, 30 pierre » ou « 1 hache ». */
function AmountsText({ amounts }: { amounts: Amounts }) {
  return (
    <>
      {Object.entries(amounts).map(([good, amount], index) => (
        <span key={good}>
          {index > 0 && ', '}
          {amount} <Entity kind={good} />
        </span>
      ))}
    </>
  )
}

/** Quantités de biens en texte simple, pour les étiquettes de la scène : « 50 bois ». */
function amountsLabel(amounts: Amounts) {
  return Object.entries(amounts)
    .map(([good, amount]) => `${amount} ${look(good).label.toLowerCase()}`)
    .join(', ')
}

/** Compte rendu d'une commande, à partir de la vue de l'offre renvoyée par l'API. */
function outcomeOf(view: OfferView): string {
  if (view.missing && view.status === 'open') {
    const missing = Object.entries(view.missing)
      .map(([resource, amount]) => `${amount} ${look(resource).label.toLowerCase()}`)
      .join(', ')
    return `Paiement refusé : il vous manque ${missing}.`
  }
  return OFFER_STATUS[view.status]
}

/** Écran du Marché : publication d'une offre, offres du joueur et offres des autres joueurs. */
export function MarketScreen({ userId }: { userId: string }) {
  const [list, setList] = useState<MarketList | undefined>(undefined)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)
  // Formulaire de publication : un bien cédé et un bien demandé.
  const [give, setGive] = useState<Goods>({ good: 'wood', amount: 50 })
  const [want, setWant] = useState<Goods>({ good: 'stone', amount: 25 })
  // Objets possédés par le joueur, tenus à jour par la Forge et par son canal temps réel :
  // seuls ceux-là peuvent être cédés.
  const { inventory, refresh: refreshInventory } = useInventory(userId)
  // Ressources du village et objets forgés : de quoi payer ce que l'on cède ou accepte.
  const { stock, rates } = useResources()
  const holdings = stock ? { ...stock, ...inventory } : null
  const canPay = (cost: Amounts) => !holdings || affordable(cost, holdings)

  // REQUÊTE : la consultation distribue la boîte d'envoi, puis rattrape la projection.
  const refresh = useCallback(async () => {
    const res = await client.offers.$get()
    if (!res.ok) return 0
    const body = await res.json()
    setList(body)
    return body.position
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  // TEMPS RÉEL : même mécanisme que le Classement (TD8), la liste est relue jusqu'à ce que
  // la projection ait atteint la position de l'événement annoncé.
  const wanted = useRef(0)
  const following = useRef(false)
  const status = useChannel(MARKET_CHANNEL, async (event) => {
    wanted.current = Math.max(wanted.current, event.position)
    if (following.current) return
    following.current = true
    try {
      for (let read = 0; read < MAX_READS; read++) {
        if ((await refresh()) >= wanted.current) return
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
      }
    } finally {
      following.current = false
    }
  })

  // COMMANDES : chaque réponse contient la vue de l'offre, ou une erreur.
  async function handle(res: Response) {
    const body = (await res.json()) as { view: OfferView } | { error: { code: string } }
    if ('error' in body) {
      setMessage({ text: ERRORS[body.error.code as keyof typeof ERRORS] ?? 'Erreur.', error: true })
    } else {
      setMessage({ text: outcomeOf(body.view), error: body.view.status === 'rejected' })
    }
    await Promise.all([refresh(), refreshInventory()])
  }

  const publish = async () =>
    handle(
      await client.offers.$post({
        json: { give: { [give.good]: give.amount }, want: { [want.good]: want.amount } },
      }),
    )
  const acceptOffer = async (id: string) =>
    handle(await client.offers[':id'].accept.$post({ param: { id } }))
  const withdrawOffer = async (id: string) =>
    handle(await client.offers[':id'].withdraw.$post({ param: { id } }))

  const mine = list?.offers.filter((offer) => offer.mine) ?? []
  const others = list?.offers.filter((offer) => !offer.mine) ?? []

  // Biens proposés : toutes les ressources, puis les objets. Côté cédé, seuls les objets
  // en stock sont proposés, avec leur quantité.
  const items = RECIPES.filter((recipe) => (inventory[recipe] ?? 0) > 0)
  const giveOptions = [...RESOURCES, ...items]
  const wantOptions = [...RESOURCES, ...RECIPES]
  const optionLabel = (good: string) =>
    good in inventory ? `${look(good).label} (${inventory[good]} en stock)` : look(good).label

  /** Sélecteur d'un bien et de sa quantité. */
  const picker = (
    label: string,
    options: readonly string[],
    value: Goods,
    onChange: (value: Goods) => void,
    describe: (good: string) => string,
  ) => (
    <>
      <label htmlFor={`${label}-amount`}>{label}</label>
      <input
        id={`${label}-amount`}
        className="amount"
        type="number"
        min={1}
        value={value.amount}
        onChange={(e) => onChange({ ...value, amount: Number(e.target.value) })}
      />
      <select
        aria-label={`Bien : ${label}`}
        value={value.good}
        onChange={(e) => onChange({ ...value, good: e.target.value })}
      >
        {options.map((good) => (
          <option key={good} value={good}>
            {describe(good)}
          </option>
        ))}
      </select>
    </>
  )

  // Sélection partagée entre la scène 3D et les listes : un étal choisi en 3D fait défiler
  // la liste jusqu'à son offre.
  const [selected, setSelected] = useState<string | null>(null)
  const rows = useRef(new Map<string, HTMLLIElement>())
  const pick = (id: string) => {
    setSelected(id)
    rows.current.get(id)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  const rowRef = (id: string) => (element: HTMLLIElement | null) => {
    if (element) rows.current.set(id, element)
    else rows.current.delete(id)
  }

  const stalls: MarketStall[] = [...mine, ...others].map((offer) => ({
    id: offer.offerId,
    give: offer.give,
    want: offer.want,
    mine: offer.mine,
    pending: offer.status !== 'open',
    label: `${offer.mine ? 'Votre étal' : offer.sellerName} : ${amountsLabel(offer.give)} contre ${amountsLabel(offer.want)}`,
  }))

  const row = (offer: (typeof mine)[number], children: ReactNode) => (
    <motion.li
      key={offer.offerId}
      ref={rowRef(offer.offerId)}
      layout
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 16 }}
      transition={SPRING}
      data-selected={selected === offer.offerId}
      onMouseEnter={() => setSelected(offer.offerId)}
    >
      {children}
    </motion.li>
  )

  return (
    <>
      <div className="screen-head">
        <div>
          <span className="eyebrow">Place des échanges</span>
          <h1>
            <Entity kind="market" /> Marché
          </h1>
        </div>
        <span className="row">
          {list && (
            <span className="badge">
              {list.offers.length} offre{list.offers.length > 1 ? 's' : ''}
            </span>
          )}
          <span className="status" data-status={status}>
            {STATUS_LABELS[status]}
          </span>
        </span>
      </div>

      <MarketScene
        stalls={stalls}
        selected={selected}
        onSelect={pick}
        top={<span className="hint">Cliquez sur un étal pour voir son offre</span>}
      />

      <motion.section
        className="panel publish"
        aria-label="Publier une offre"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={SPRING}
      >
        <h2>Publier une offre</h2>
        <div className="publish-grid">
          <div className="publish-line">
            {picker('Je cède', giveOptions, give, setGive, optionLabel)}
          </div>
          <div className="publish-line">
            {picker('contre', wantOptions, want, setWant, (good) => look(good).label)}
          </div>
          <motion.button
            type="button"
            onClick={publish}
            disabled={!canPay({ [give.good]: give.amount })}
            whileTap={{ scale: 0.95 }}
          >
            Publier l'offre
          </motion.button>
        </div>
        <Affordability cost={{ [give.good]: give.amount }} stock={holdings} rates={rates} showOk />
      </motion.section>
      <AnimatePresence mode="wait">
        {message && (
          <motion.p
            key={message.text}
            className={message.error ? 'error' : 'muted'}
            role="status"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
          >
            {message.text}
          </motion.p>
        )}
      </AnimatePresence>

      <div className="duo">
        <section className="panel" aria-label="Vos offres">
          <h2>Vos offres</h2>
          {mine.length === 0 && <p className="muted">Aucune offre en cours.</p>}
          <ul className="offers">
            <AnimatePresence initial={false}>
              {mine.map((offer) =>
                row(
                  offer,
                  <>
                    <span>
                      <AmountsText amounts={offer.give} /> contre{' '}
                      <AmountsText amounts={offer.want} />{' '}
                      <span
                        className="badge"
                        data-tone={offer.status === 'open' ? 'ok' : undefined}
                      >
                        {OFFER_STATUS[offer.status]}
                      </span>
                    </span>
                    {offer.status === 'open' && (
                      <button type="button" onClick={() => withdrawOffer(offer.offerId)}>
                        Retirer
                      </button>
                    )}
                  </>,
                ),
              )}
            </AnimatePresence>
          </ul>
        </section>

        <section className="panel" aria-label="Offres des autres joueurs">
          <h2>Offres des autres joueurs</h2>
          {others.length === 0 && <p className="muted">Aucune offre disponible.</p>}
          <ul className="offers">
            <AnimatePresence initial={false}>
              {others.map((offer) =>
                row(
                  offer,
                  <>
                    <span className="offer-text">
                      <span>
                        <b>{offer.sellerName}</b> cède <AmountsText amounts={offer.give} />, contre
                        :
                      </span>
                      <span className="cost-block">
                        <Cost cost={offer.want} stock={holdings} />
                        <Affordability cost={offer.want} stock={holdings} rates={rates} />
                      </span>
                    </span>
                    <motion.button
                      type="button"
                      onClick={() => acceptOffer(offer.offerId)}
                      disabled={!canPay(offer.want)}
                      whileTap={{ scale: 0.95 }}
                    >
                      Accepter
                    </motion.button>
                  </>,
                ),
              )}
            </AnimatePresence>
          </ul>
        </section>
      </div>
    </>
  )
}
