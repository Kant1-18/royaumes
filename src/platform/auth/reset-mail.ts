import type { Mail } from '../mail/mailer'

/** Échappe un texte pour l'insérer dans du HTML. */
const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  )

/** Mise en page commune des courriels : un paragraphe par ligne, et un bouton facultatif. */
function layout(paragraphs: string[], action?: { label: string; href: string }) {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px">${escapeHtml(p)}</p>`).join('')
  const button = action
    ? `<p style="margin:22px 0"><a href="${escapeHtml(action.href)}" style="background:#e2a94f;color:#141a26;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(action.label)}</a></p>`
    : ''
  return `<div style="font-family:system-ui,sans-serif;color:#1d2433;max-width:520px;line-height:1.5"><h1 style="font-size:20px">Royaumes</h1>${body}${button}</div>`
}

/** Courriel du lien de réinitialisation du mot de passe. */
export function resetPasswordMail(
  user: { email: string; name: string },
  link: string,
  ttlSeconds: number,
): Mail {
  const minutes = Math.round(ttlSeconds / 60)
  const lines = [
    `Bonjour ${user.name},`,
    'Une réinitialisation du mot de passe de votre compte Royaumes a été demandée.',
    `Ce lien ne sert qu'une fois et expire dans ${minutes} minutes. Choisir un nouveau mot de passe fermera toutes vos sessions ouvertes.`,
    "Si vous n'êtes pas à l'origine de cette demande, ignorez ce courriel : votre mot de passe reste inchangé.",
  ]
  return {
    to: user.email,
    subject: 'Réinitialisation de votre mot de passe Royaumes',
    text: [
      ...lines.slice(0, 2),
      `Choisir un nouveau mot de passe : ${link}`,
      ...lines.slice(2),
    ].join('\n\n'),
    html: layout(lines, { label: 'Choisir un nouveau mot de passe', href: link }),
  }
}

/** Courriel d'avertissement, après un changement de mot de passe. */
export function passwordChangedMail(user: { email: string; name: string }, help: string): Mail {
  const lines = [
    `Bonjour ${user.name},`,
    'Le mot de passe de votre compte Royaumes vient d’être changé, et toutes vos sessions ont été fermées.',
    `Si vous n'êtes pas à l'origine de ce changement, réinitialisez votre mot de passe sans attendre : ${help}`,
  ]
  return {
    to: user.email,
    subject: 'Votre mot de passe Royaumes a été changé',
    text: lines.join('\n\n'),
    html: layout(lines),
  }
}

/** Courriel d'avertissement, à l'ancienne adresse, après un changement d'adresse. */
export function emailChangedMail(
  user: { email: string; name: string },
  newEmail: string,
  help: string,
): Mail {
  const lines = [
    `Bonjour ${user.name},`,
    `L'adresse de votre compte Royaumes vient d'être remplacée par ${newEmail}.`,
    `Si vous n'êtes pas à l'origine de ce changement, réinitialisez votre mot de passe sans attendre : ${help}`,
  ]
  return {
    to: user.email,
    subject: 'L’adresse de votre compte Royaumes a été changée',
    text: lines.join('\n\n'),
    html: layout(lines),
  }
}
