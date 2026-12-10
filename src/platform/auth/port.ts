/**
 * Port d'authentification de la plateforme.
 * Le reste de l'application ne dépend que de ce contrat, et jamais de la bibliothèque
 * qui le met en œuvre : Better Auth en est un adaptateur, les tests en fournissent un autre.
 */
export interface AuthPort {
  /** Traite les requêtes d'authentification (/api/auth/*) : inscription, connexion, déconnexion. */
  handler(request: Request): Promise<Response>

  /** Renvoie l'utilisateur connecté à l'origine d'une requête, ou null s'il n'y en a aucun. */
  getUser(headers: Headers): Promise<AuthUser | null>

  /** Gestion des comptes par un administrateur ; absente d'un adaptateur qui ne l'offre pas. */
  admin?: AuthAdmin
}

/** Compte tel que le back-office le présente. */
export interface AccountSummary {
  id: string
  name: string
  email: string
  isAdmin: boolean
  createdAt: string
  /** Sessions ouvertes en ce moment. */
  sessions: number
}

/** Issue d'un changement de mot de passe par un administrateur. */
export type SetPasswordResult = 'ok' | 'not_found' | 'too_short' | 'too_long'

/** Opérations du back-office sur les comptes, réservées aux administrateurs. */
export interface AuthAdmin {
  /** Comptes dont le nom ou l'adresse contient le texte cherché (tous sans recherche). */
  listUsers(query?: string): Promise<AccountSummary[]>
  /** Remplace le mot de passe d'un compte, et ferme toutes ses sessions. */
  setPassword(userId: string, password: string): Promise<SetPasswordResult>
  /** Donne ou retire le rôle d'administrateur ; faux si le compte n'existe pas. */
  setAdmin(userId: string, isAdmin: boolean): Promise<boolean>
}

/** Ce que l'application sait d'un utilisateur connecté. */
export interface AuthUser {
  id: string
  name: string
  /** Vrai pour un administrateur, désigné en base (colonne is_admin de la table des comptes). */
  isAdmin?: boolean
}
