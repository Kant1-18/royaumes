'use client'
import { type FormEvent, useEffect, useState } from 'react'
import { authClient } from '@/platform/auth/client'

/** Phrase que le joueur doit saisir pour confirmer la suppression de son compte. */
const CONFIRMATION = 'SUPPRIMER'

/**
 * Écran « Mes données » : export des données personnelles, et suppression du compte.
 * Il n'appartient à aucun module : les droits du joueur portent sur le jeu entier.
 */
export function AccountScreen() {
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Droit d'accès et à la portabilité : le navigateur télécharge le fichier JSON,
  // grâce à l'en-tête Content-Disposition renvoyé par l'API.
  const exportUrl = '/api/account/export'

  // Droit à l'effacement. La suppression est irréversible : elle n'est envoyée qu'après
  // la saisie de la phrase de confirmation.
  async function erase() {
    setBusy(true)
    const res = await fetch('/api/account', { method: 'DELETE' })
    if (res.ok) {
      // Le compte et ses sessions n'existent plus : retour à la page de connexion.
      window.location.href = '/login'
    } else {
      setBusy(false)
      setError("La suppression n'a pas abouti. Vous pouvez la relancer.")
    }
  }

  return (
    <>
      <h1>Mes données</h1>

      <EmailSection />

      <PasswordSection />

      <section className="panel" aria-label="Exporter mes données">
        <h2>Exporter mes données</h2>
        <p>
          Téléchargez, au format JSON, l'ensemble des données que le jeu conserve à votre sujet :
          compte, village, expéditions, offres, messages et classement.
        </p>
        <a className="button" href={exportUrl} download>
          Télécharger mes données
        </a>
      </section>

      <section className="panel" aria-label="Supprimer mon compte">
        <h2>Supprimer mon compte</h2>
        <p>
          Votre compte est supprimé. Votre nom et celui de votre village sont remplacés partout
          ailleurs par une mention neutre. Cette opération est irréversible.
        </p>
        <div className="row">
          <label htmlFor="confirmation">Saisissez {CONFIRMATION} pour confirmer</label>
          <input
            id="confirmation"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            autoComplete="off"
          />
          <button type="button" disabled={busy || confirmation !== CONFIRMATION} onClick={erase}>
            Supprimer mon compte
          </button>
        </div>
        {error && (
          <p className="error" role="status">
            {error}
          </p>
        )}
      </section>

      <section className="panel credits" aria-label="Crédits">
        <h2>Crédits</h2>
        <p className="muted">
          Icônes du jeu :{' '}
          <a href="https://game-icons.net" target="_blank" rel="noreferrer">
            game-icons.net
          </a>{' '}
          (Lorc, Delapouite et contributeurs), sous licence{' '}
          <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">
            CC BY 3.0
          </a>
          .
        </p>
      </section>
    </>
  )
}

/** Messages des erreurs du changement d'adresse. */
const EMAIL_ERRORS: Record<string, string> = {
  INVALID_PASSWORD: 'Mot de passe incorrect.',
  VALIDATION_ERROR: 'Adresse invalide.',
}

/** Adresse du compte, relue dans la session. */
async function current() {
  const { data } = await authClient.getSession({ query: { disableCookieCache: true } })
  return data?.user.email ?? null
}

/**
 * Adresse électronique du compte : elle se change sans lien de vérification, mais avec le mot
 * de passe actuel.
 */
function EmailSection() {
  const [email, setEmail] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    current().then(setEmail)
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const newEmail = String(form.get('newEmail')).trim().toLowerCase()
    setBusy(true)
    setMessage(null)
    const res = await fetch('/api/auth/change-email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ newEmail, password: String(form.get('password')) }),
    })
    const after = await current()
    setBusy(false)
    if (res.status === 429) {
      setMessage({ ok: false, text: 'Trop de tentatives : réessayez dans une minute.' })
      return
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string }
      const same = body.message === 'Email is the same'
      setMessage({
        ok: false,
        text: same
          ? 'C’est déjà votre adresse.'
          : ((body.code && EMAIL_ERRORS[body.code]) ?? 'Le changement a échoué.'),
      })
      return
    }
    // Une adresse déjà prise par un autre compte n'est pas attribuée, sans erreur du serveur.
    if (after !== newEmail) {
      setMessage({ ok: false, text: 'Cette adresse ne peut pas être utilisée.' })
      return
    }
    setEmail(after)
    formElement.reset()
    setMessage({ ok: true, text: 'Adresse changée.' })
  }

  return (
    <section className="panel" aria-label="Adresse électronique">
      <h2>Adresse électronique</h2>
      <p>
        Adresse actuelle : <b>{email ?? '…'}</b>. Elle sert à vous connecter.
      </p>
      <form className="email-form" onSubmit={submit}>
        <input
          name="newEmail"
          type="email"
          placeholder="Nouvelle adresse"
          aria-label="Nouvelle adresse"
          required
          autoComplete="email"
        />
        <input
          name="password"
          type="password"
          placeholder="Mot de passe actuel"
          aria-label="Mot de passe actuel"
          required
          autoComplete="current-password"
        />
        <button type="submit" disabled={busy}>
          {busy ? 'Changement…' : 'Changer d’adresse'}
        </button>
      </form>
      {message && (
        <p className={message.ok ? 'muted' : 'error'} role="status">
          {message.text}
        </p>
      )}
    </section>
  )
}

/** Messages des erreurs du changement de mot de passe. */
const PASSWORD_ERRORS: Record<string, string> = {
  INVALID_PASSWORD: 'Mot de passe actuel incorrect.',
  PASSWORD_TOO_SHORT: 'Le nouveau mot de passe doit comporter au moins 8 caractères.',
  PASSWORD_TOO_LONG: 'Le nouveau mot de passe doit comporter au plus 128 caractères.',
}

/**
 * Mot de passe du compte : il se change avec le mot de passe actuel. Les autres sessions
 * ouvertes sont fermées ; celle-ci reste ouverte.
 */
function PasswordSection() {
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const newPassword = String(form.get('newPassword'))
    if (newPassword !== String(form.get('confirm'))) {
      setMessage({ ok: false, text: 'Les deux nouveaux mots de passe ne sont pas identiques.' })
      return
    }
    setBusy(true)
    setMessage(null)
    const result = await authClient.changePassword({
      currentPassword: String(form.get('currentPassword')),
      newPassword,
      revokeOtherSessions: true,
    })
    setBusy(false)
    if (result.error) {
      const { status, code } = result.error
      setMessage({
        ok: false,
        text:
          status === 429
            ? 'Trop de tentatives : réessayez dans une minute.'
            : ((code && PASSWORD_ERRORS[code]) ?? 'Le changement a échoué.'),
      })
      return
    }
    formElement.reset()
    setMessage({
      ok: true,
      text: 'Mot de passe changé. Vos autres sessions ouvertes ont été fermées.',
    })
  }

  return (
    <section className="panel" aria-label="Mot de passe">
      <h2>Mot de passe</h2>
      <form className="email-form" onSubmit={submit}>
        <input
          name="currentPassword"
          type="password"
          placeholder="Mot de passe actuel"
          aria-label="Mot de passe actuel"
          required
          autoComplete="current-password"
        />
        <input
          name="newPassword"
          type="password"
          placeholder="Nouveau mot de passe (8 caractères minimum)"
          aria-label="Nouveau mot de passe"
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
        />
        <input
          name="confirm"
          type="password"
          placeholder="Confirmez le nouveau mot de passe"
          aria-label="Confirmez le nouveau mot de passe"
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
        />
        <button type="submit" disabled={busy}>
          {busy ? 'Changement…' : 'Changer le mot de passe'}
        </button>
      </form>
      {message && (
        <p className={message.ok ? 'muted' : 'error'} role="status">
          {message.text}
        </p>
      )}
    </section>
  )
}
