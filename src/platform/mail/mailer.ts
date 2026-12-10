/**
 * Envoi de courriels transactionnels (réinitialisation du mot de passe). Le port est minimal :
 * un destinataire, un objet, un texte et sa version HTML.
 *
 * En production, l'envoi passe par l'API HTTP de Resend, sans dépendance supplémentaire :
 * RESEND_API_KEY porte la clé, MAIL_FROM l'expéditeur (« Royaumes <noreply@exemple.fr> »).
 * En développement, sans ces variables, le courriel est écrit dans le journal du serveur.
 * En production sans configuration, rien n'est envoyé ni écrit : le lien ne doit jamais
 * apparaître dans les journaux.
 */
export interface Mail {
  to: string
  subject: string
  text: string
  html: string
}

export interface Mailer {
  send(mail: Mail): Promise<void>
}

/** Adresse de l'API d'envoi de Resend. */
const RESEND_URL = 'https://api.resend.com/emails'

/** Envoi par l'API de Resend ; une réponse en erreur lève une exception, sans le contenu. */
export function createResendMailer(
  apiKey: string,
  from: string,
  fetchFn: typeof fetch = fetch,
): Mailer {
  return {
    async send(mail) {
      const res = await fetchFn(RESEND_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from,
          to: [mail.to],
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        }),
      })
      if (!res.ok) throw new Error(`Envoi du courriel refusé par Resend (${res.status})`)
    },
  }
}

/** Mailer de l'environnement : Resend s'il est configuré, sinon le journal en développement. */
export function createMailerFromEnv(env: NodeJS.ProcessEnv = process.env): Mailer {
  const apiKey = env.RESEND_API_KEY
  const from = env.MAIL_FROM
  if (apiKey && from) return createResendMailer(apiKey, from)
  if (env.NODE_ENV === 'production') {
    return {
      async send() {
        console.error('Courriel non envoyé : RESEND_API_KEY et MAIL_FROM ne sont pas définis.')
      },
    }
  }
  return {
    async send(mail) {
      console.info(`[courriel de développement] à ${mail.to} : ${mail.subject}\n${mail.text}`)
    },
  }
}
