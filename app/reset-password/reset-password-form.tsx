'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { authClient } from '@/platform/auth/client'
import { motion } from '@/ui/motion'

/** Messages des erreurs renvoyées par Better Auth. */
const ERRORS: Record<string, string> = {
  INVALID_TOKEN:
    'Ce lien n’est plus valable : il a déjà servi, ou il a expiré. Demandez-en un autre.',
  PASSWORD_TOO_SHORT: 'Le mot de passe doit comporter au moins 8 caractères.',
  PASSWORD_TOO_LONG: 'Le mot de passe doit comporter au plus 128 caractères.',
}

/** Formulaire du nouveau mot de passe, ouvert par le lien reçu par courriel. */
export function ResetPasswordForm() {
  const router = useRouter()
  // Le jeton est lu une fois, puis retiré de l'adresse affichée et de l'historique.
  const [token, setToken] = useState<string | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)

  const read = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    // Lu une seule fois : l'effet peut être rejoué, alors que l'adresse n'a plus le jeton.
    if (read.current === undefined) {
      const url = new URL(window.location.href)
      read.current = url.searchParams.get('token')
      if (read.current) window.history.replaceState(null, '', url.pathname)
    }
    setToken(read.current)
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token) return
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password'))
    if (password !== String(form.get('confirm'))) {
      setError('Les deux mots de passe ne sont pas identiques.')
      return
    }
    setPending(true)
    setError(null)
    const result = await authClient.resetPassword({ newPassword: password, token })
    setPending(false)
    if (result.error) {
      setError(
        result.error.status === 429
          ? 'Trop de tentatives : réessayez dans une minute.'
          : ((result.error.code && ERRORS[result.error.code]) ?? 'Le changement a échoué.'),
      )
      return
    }
    setDone(true)
    setTimeout(() => router.push('/login'), 2_500)
  }

  return (
    <div className="login auth-page">
      <motion.div
        className="panel card"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
      >
        <span className="eyebrow">Royaumes</span>
        <h1>Nouveau mot de passe</h1>
        {done ? (
          <p className="muted" role="status">
            Votre mot de passe est changé, et toutes vos sessions ont été fermées. Vous allez être
            redirigé vers la connexion.
          </p>
        ) : token === null ? (
          <p className="error">
            Ce lien est incomplet. <Link href="/forgot-password">Demandez-en un nouveau</Link>.
          </p>
        ) : (
          <form onSubmit={submit}>
            <input
              name="password"
              type="password"
              placeholder="Nouveau mot de passe (8 caractères minimum)"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
            />
            <input
              name="confirm"
              type="password"
              placeholder="Confirmez le mot de passe"
              required
              minLength={8}
              maxLength={128}
              autoComplete="new-password"
            />
            <motion.button type="submit" disabled={pending || !token} whileTap={{ scale: 0.96 }}>
              {pending ? 'Enregistrement…' : 'Changer le mot de passe'}
            </motion.button>
            {error && (
              <p className="error">
                {error}{' '}
                {error === ERRORS.INVALID_TOKEN && (
                  <Link href="/forgot-password">Nouveau lien</Link>
                )}
              </p>
            )}
          </form>
        )}
        <p>
          <Link href="/login">← Retour à la connexion</Link>
        </p>
      </motion.div>
    </div>
  )
}
