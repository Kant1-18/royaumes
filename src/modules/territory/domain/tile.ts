/**
 * Une case de la carte, en TypeScript pur : qui la tient, avec quelle garnison, et ce qui
 * arrive aux expéditions qui l'atteignent. Les règles de la bataille appartiennent au Village :
 * elles sont reçues en paramètre (Rules), et ce domaine ne dépend d'aucun autre module.
 */

/** Effectif de chaque sorte d'unités. */
export type Units = Record<string, number>

/** Règles de la bataille, fournies par la couche application. */
export interface Rules {
  /** Issue d'un assaut contre la garnison d'une case, du point de vue de l'assaillant. */
  fight(
    attackers: Units,
    defenders: Units,
    /** Bataille navale, sur une case d'eau : seuls les navires combattent. */
    naval?: boolean,
    /** Facteur d'attaque de l'assaillant. */
    might?: number,
  ): { victory: boolean; attackerLosses: Units; defenderLosses: Units }
}

/** Joueur qui tient la case. */
export interface Owner {
  id: string
  name: string
  /** Case où rentre la garnison rappelée : le village ou la colonie d'où elle est partie. */
  home?: string
}

export interface TileState {
  owner: Owner | null
  garrison: Units
  /**
   * Numéro d'ordre des changements de propriétaire : chaque annonce faite au Village le
   * porte, et le Village écarte une annonce plus ancienne que celle qu'il a déjà reçue.
   */
  seq: number
  /** Expéditions et rappels déjà traités : ils rendent les commandes idempotentes. */
  handled: Record<string, true>
  /**
   * Case unifiée : elle appartient pour de bon à son joueur, sans garnison. Elle ne se prend
   * plus, ne reçoit plus d'expédition, et les armées la traversent.
   */
  unified?: true
  /**
   * Lieu auquel appartient la case unifiée : la capitale ou le bourg (sa case). Elle passe
   * avec lui au vainqueur qui le prend. Absent pour les cases unifiées avant cette règle.
   */
  site?: string
}

export const initialState: TileState = { owner: null, garrison: {}, seq: 0, handled: {} }

// ---------------------------------------------------------------------------
// Événements
// ---------------------------------------------------------------------------

export type TileEvent =
  | {
      type: 'TileOccupied'
      data: {
        expeditionId: string
        playerId: string
        playerName: string
        units: Units
        /** Case d'où vient l'expédition, où rentrera la garnison. */
        returnTo?: string
        /** Vrai si la case était libre ; faux pour le renfort d'une garnison. */
        claimed: boolean
        seq: number
        at: number
      }
    }
  | {
      type: 'TileConquered'
      data: {
        expeditionId: string
        playerId: string
        playerName: string
        previousId: string
        previousName: string
        attackerLosses: Units
        defenderLosses: Units
        /** Survivants de l'assaut, qui forment la nouvelle garnison. */
        garrison: Units
        returnTo?: string
        seq: number
        at: number
      }
    }
  | {
      /**
       * Raid victorieux sur une case qu'il traverse : la garnison est défaite, la case libérée,
       * et les survivants poursuivent leur marche.
       */
      type: 'TileRaided'
      data: {
        expeditionId: string
        playerId: string
        playerName: string
        previousId: string
        previousName: string
        attackerLosses: Units
        defenderLosses: Units
        survivors: Units
        seq: number
        at: number
      }
    }
  | {
      type: 'AssaultRepelled'
      data: {
        expeditionId: string
        playerId: string
        playerName: string
        ownerId: string
        ownerName: string
        attackerLosses: Units
        defenderLosses: Units
        /** Vrai pour un raid de passage, dont la marche s'arrête là. */
        passing?: true
        at: number
      }
    }
  | {
      type: 'ExpeditionBlocked'
      data: {
        expeditionId: string
        playerId: string
        units: Units
        returnTo?: string
        passing?: true
        at: number
      }
    }
  | {
      /** Unification du territoire : la garnison disparaît, la case est acquise pour de bon. */
      type: 'TileUnified'
      data: {
        playerId: string
        unificationId: string
        /** Lieu auquel la case appartient désormais. */
        site?: string
        dissolved: Units
        /** Numéro d'annonce : le village apprend que la case est unifiée (absent jadis). */
        seq?: number
        /** Case sans maître revendiquée à l'unification (eau, montagne) : le nom du joueur. */
        claimedAs?: string
        at: number
      }
    }
  | {
      /** Terre d'un bourg conquis : elle passe, unifiée, à son nouveau maître. */
      type: 'TileTransferred'
      data: {
        transferId: string
        from: string
        to: string
        toName: string
        seq: number
        /** Lieu conquis, auquel la case continue d'appartenir. */
        site?: string
        at: number
      }
    }
  | {
      /** Nouvelle carte : la case est libérée, et sa garnison dissoute. */
      type: 'TileCleared'
      data: { world: number; seq: number; at: number }
    }
  | {
      type: 'GarrisonRecalled'
      data: {
        returnId: string
        playerId: string
        units: Units
        returnTo?: string
        seq: number
        at: number
      }
    }

// ---------------------------------------------------------------------------
// Commandes et erreurs
// ---------------------------------------------------------------------------

export type TileCommand =
  | {
      type: 'Arrive'
      expeditionId: string
      playerId: string
      playerName: string
      units: Units
      /** Case où les troupes rentreront ; à défaut, le village du joueur. */
      returnTo?: string
      /** Vrai si un village occupe la case : l'expédition ne peut pas s'y établir. */
      blocked: boolean
      /**
       * Raid qui traverse la case en route vers un village : vainqueur, il libère la case et
       * poursuit sa marche au lieu de s'y établir.
       */
      passing?: boolean
      /** Case d'eau : la bataille y est navale. */
      naval?: boolean
      /** Facteur d'attaque de l'armée. */
      might?: number
    }
  | { type: 'Recall'; playerId: string; returnId: string }
  /** Unification : la case, tenue par le joueur, lui est acquise pour de bon. */
  | { type: 'Unify'; playerId: string; unificationId: string; claimAs?: string; site?: string }
  /** Conquête d'un bourg : la terre de l'ancien maître passe au nouveau. */
  | {
      type: 'Transfer'
      transferId: string
      from: string
      to: string
      toName: string
      site?: string
    }
  | { type: 'Clear'; world: number }

export type TileError = { code: 'NOT_OWNER' } | { code: 'UNIFIED' }

export type Decision = { ok: true; events: TileEvent[] } | { ok: false; error: TileError }

// ---------------------------------------------------------------------------
// Règles
// ---------------------------------------------------------------------------

/** Ajoute (sign = 1) ou retire (sign = -1) des unités ; les effectifs nuls disparaissent. */
export function addUnits(units: Units, other: Units, sign: 1 | -1 = 1): Units {
  const result: Units = { ...units }
  for (const [unit, count] of Object.entries(other)) {
    const value = Math.max(0, (result[unit] ?? 0) + sign * count)
    if (value > 0) result[unit] = value
    else delete result[unit]
  }
  return result
}

/** Nombre total d'unités. */
export const headcount = (units: Units) => Object.values(units).reduce((sum, n) => sum + n, 0)

export function evolve(state: TileState, event: TileEvent): TileState {
  switch (event.type) {
    case 'TileOccupied': {
      const { data } = event
      const home = data.returnTo ?? state.owner?.home
      return {
        owner: { id: data.playerId, name: data.playerName, ...(home ? { home } : {}) },
        garrison: addUnits(state.garrison, data.units),
        seq: data.seq,
        handled: { ...state.handled, [data.expeditionId]: true },
      }
    }
    case 'TileConquered': {
      const { data } = event
      return {
        owner: {
          id: data.playerId,
          name: data.playerName,
          ...(data.returnTo ? { home: data.returnTo } : {}),
        },
        garrison: data.garrison,
        seq: data.seq,
        handled: { ...state.handled, [data.expeditionId]: true },
      }
    }
    case 'TileRaided':
      return {
        owner: null,
        garrison: {},
        seq: event.data.seq,
        handled: { ...state.handled, [event.data.expeditionId]: true },
      }
    case 'AssaultRepelled':
      return {
        ...state,
        garrison: addUnits(state.garrison, event.data.defenderLosses, -1),
        handled: { ...state.handled, [event.data.expeditionId]: true },
      }
    case 'ExpeditionBlocked':
      return { ...state, handled: { ...state.handled, [event.data.expeditionId]: true } }
    case 'TileUnified':
      return {
        ...state,
        ...(event.data.claimedAs
          ? { owner: { id: event.data.playerId, name: event.data.claimedAs } }
          : {}),
        garrison: {},
        unified: true,
        ...(event.data.site ? { site: event.data.site } : {}),
        seq: event.data.seq ?? state.seq,
        handled: { ...state.handled, [event.data.unificationId]: true },
      }
    case 'TileTransferred':
      return {
        owner: { id: event.data.to, name: event.data.toName },
        garrison: {},
        seq: event.data.seq,
        unified: true,
        ...(event.data.site ? { site: event.data.site } : {}),
        handled: { ...state.handled, [event.data.transferId]: true },
      }
    case 'TileCleared': {
      const { unified: _unified, ...rest } = state
      return { ...rest, owner: null, garrison: {}, seq: event.data.seq }
    }
    case 'GarrisonRecalled':
      return {
        owner: null,
        garrison: {},
        seq: event.data.seq,
        handled: { ...state.handled, [event.data.returnId]: true },
      }
  }
}

export const replay = (events: TileEvent[]) => events.reduce(evolve, initialState)

/** Ne garde que les effectifs strictement positifs. */
const positive = (units: Units): Units =>
  Object.fromEntries(Object.entries(units).filter(([, count]) => count > 0))

export function decide(
  state: TileState,
  command: TileCommand,
  now: number,
  rules: Rules,
): Decision {
  // Une case libre n'a rien à libérer.
  if (command.type === 'Clear') {
    if (!state.owner) return { ok: true, events: [] }
    return {
      ok: true,
      events: [
        { type: 'TileCleared', data: { world: command.world, seq: state.seq + 1, at: now } },
      ],
    }
  }
  // Une terre ne change de maître qu'une fois par conquête, et seulement si l'ancien la tient.
  if (command.type === 'Transfer') {
    if (command.transferId in state.handled || state.owner?.id !== command.from) {
      return { ok: true, events: [] }
    }
    const { transferId, from, to, toName, site } = command
    return {
      ok: true,
      events: [
        {
          type: 'TileTransferred',
          data: {
            transferId,
            from,
            to,
            toName,
            seq: state.seq + 1,
            ...(site ? { site } : {}),
            at: now,
          },
        },
      ],
    }
  }
  // Une case unifiée n'est unifiée qu'une fois.
  if (command.type === 'Unify') {
    if (state.unified) return { ok: true, events: [] }
    // Une case sans maître se revendique à l'unification, si la commande le demande.
    const claim = !state.owner && command.claimAs !== undefined
    if (!claim && state.owner?.id !== command.playerId) {
      return { ok: false, error: { code: 'NOT_OWNER' } }
    }
    return {
      ok: true,
      events: [
        {
          type: 'TileUnified',
          data: {
            playerId: command.playerId,
            unificationId: command.unificationId,
            ...(command.site ? { site: command.site } : {}),
            dissolved: state.garrison,
            seq: state.seq + 1,
            ...(claim ? { claimedAs: command.claimAs } : {}),
            at: now,
          },
        },
      ],
    }
  }
  // Une expédition ou un rappel déjà traité ne produit rien.
  const id = command.type === 'Arrive' ? command.expeditionId : command.returnId
  if (id in state.handled) return { ok: true, events: [] }

  switch (command.type) {
    case 'Arrive': {
      const { expeditionId, playerId, playerName } = command
      const returnTo = command.returnTo ? { returnTo: command.returnTo } : {}
      const passing = command.passing ? { passing: true as const } : {}
      const units = positive(command.units)
      // Une case unifiée ne reçoit plus d'expédition : l'armée fait demi-tour.
      if (command.blocked || state.unified) {
        return {
          ok: true,
          events: [
            {
              type: 'ExpeditionBlocked',
              data: { expeditionId, playerId, units, ...returnTo, ...passing, at: now },
            },
          ],
        }
      }
      // Case libre, ou tenue par le même joueur : l'expédition s'y établit sans combat.
      if (!state.owner || state.owner.id === playerId) {
        const claimed = !state.owner
        return {
          ok: true,
          events: [
            {
              type: 'TileOccupied',
              data: {
                expeditionId,
                playerId,
                playerName,
                units,
                ...returnTo,
                claimed,
                seq: claimed ? state.seq + 1 : state.seq,
                at: now,
              },
            },
          ],
        }
      }
      // Case ennemie : l'assaut contre la garnison.
      const battle = rules.fight(units, state.garrison, command.naval, command.might)
      if (!battle.victory) {
        return {
          ok: true,
          events: [
            {
              type: 'AssaultRepelled',
              data: {
                expeditionId,
                playerId,
                playerName,
                ownerId: state.owner.id,
                ownerName: state.owner.name,
                attackerLosses: battle.attackerLosses,
                defenderLosses: battle.defenderLosses,
                ...passing,
                at: now,
              },
            },
          ],
        }
      }
      if (command.passing) {
        return {
          ok: true,
          events: [
            {
              type: 'TileRaided',
              data: {
                expeditionId,
                playerId,
                playerName,
                previousId: state.owner.id,
                previousName: state.owner.name,
                attackerLosses: battle.attackerLosses,
                defenderLosses: battle.defenderLosses,
                survivors: positive(addUnits(units, battle.attackerLosses, -1)),
                seq: state.seq + 1,
                at: now,
              },
            },
          ],
        }
      }
      return {
        ok: true,
        events: [
          {
            type: 'TileConquered',
            data: {
              expeditionId,
              playerId,
              playerName,
              previousId: state.owner.id,
              previousName: state.owner.name,
              attackerLosses: battle.attackerLosses,
              defenderLosses: battle.defenderLosses,
              garrison: addUnits(units, battle.attackerLosses, -1),
              ...returnTo,
              seq: state.seq + 1,
              at: now,
            },
          },
        ],
      }
    }

    case 'Recall': {
      if (state.owner?.id !== command.playerId) return { ok: false, error: { code: 'NOT_OWNER' } }
      // Une case unifiée n'a plus de garnison à rappeler : elle reste au joueur.
      if (state.unified) return { ok: false, error: { code: 'UNIFIED' } }
      return {
        ok: true,
        events: [
          {
            type: 'GarrisonRecalled',
            data: {
              returnId: command.returnId,
              playerId: command.playerId,
              units: state.garrison,
              ...(state.owner.home ? { returnTo: state.owner.home } : {}),
              seq: state.seq + 1,
              at: now,
            },
          },
        ],
      }
    }
  }
}
