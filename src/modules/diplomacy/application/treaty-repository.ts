import type { TreatyKind, TreatyStatus, VassalTerms } from '../contracts'

export interface TreatyRecord {
  id: string
  gameId: string
  kind: TreatyKind
  fromSeat: string
  toSeat: string
  status: TreatyStatus
  proposedAt: number
  startedAt: number | null
  endedAt: number | null
  brokenBy: string | null
  perjury: boolean
  lastTributeAt: number | null
  /** Vassalité : les clauses du contrat (absentes : un tribut de 10 %). */
  terms?: VassalTerms | null
}

/** Port de persistance des traités. */
export interface TreatyRepository {
  insert(treaty: TreatyRecord): Promise<void>
  get(id: string): Promise<TreatyRecord | null>
  update(id: string, patch: Partial<TreatyRecord>): Promise<void>
  /** Traités dont le siège est l'une des deux parties. */
  involving(seat: string): Promise<TreatyRecord[]>
}
