import type { Metadata } from 'next'
import { ResetPasswordForm } from './reset-password-form'

/**
 * Le lien du courriel porte un jeton secret dans son adresse : la page ne le transmet à aucun
 * autre site (pas d'en-tête Referer), et n'est pas indexée.
 */
export const metadata: Metadata = {
  title: 'Nouveau mot de passe · Royaumes',
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
}

export default function ResetPasswordPage() {
  return <ResetPasswordForm />
}
