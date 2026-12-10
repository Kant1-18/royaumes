'use client'
import Link from 'next/link'
import { type FormEvent, useState } from 'react'
import { authClient } from '@/platform/auth/client'
import { motion } from '@/ui/motion'

/**
 * Mot de passe oublié : le joueur donne son adresse, et reçoit un lien s'il a un compte. La
 * réponse est la même dans tous les cas, pour ne pas révéler quelles adresses sont inscrites.
 */
export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get('email'))
    setPending(true)
    setError(null)
    const result = await authClient.requestPasswordReset({ email })
    setPending(false)
    if (result.error) {
      setError(
        result.error.status === 429
          ? 'Trop de demandes : réessayez dans quelques minutes.'
          : 'La demande a échoué. Vérifiez l’adresse saisie.',
      )
      return
    }
    setSent(true)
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
        <h1>Mot de passe oublié</h1>
        {sent ? (
          <p className="muted" role="status">
            Si un compte existe pour cette adresse, un courriel vient de lui être envoyé. Son lien
            ne sert qu’une fois et expire dans 30 minutes. Pensez à regarder dans les indésirables.
          </p>
        ) : (
          <form onSubmit={submit}>
            <p className="muted">
              Indiquez l’adresse de votre compte : vous recevrez un lien pour choisir un nouveau mot
              de passe.
            </p>
            <input
              name="email"
              type="email"
              placeholder="Adresse électronique"
              required
              autoComplete="email"
            />
            <motion.button type="submit" disabled={pending} whileTap={{ scale: 0.96 }}>
              {pending ? 'Envoi…' : 'Recevoir le lien'}
            </motion.button>
            {error && <p className="error">{error}</p>}
          </form>
        )}
        <p>
          <Link href="/login">← Retour à la connexion</Link>
        </p>
      </motion.div>
    </div>
  )
}
