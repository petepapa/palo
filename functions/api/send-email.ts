import { sendContactEmail } from '../../src/utils/contact-email'
import { isAllowedContactOrigin, readContactRequest } from '../../src/utils/contact-request'
import { contactDeliveryConfig } from '../../.palo/contact-config.mjs'

interface Env {
  RESEND_API_KEY?: string
}

type PagesContext = {
  request: Request
  env: Env
}

function json(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  const originAllowed = isAllowedContactOrigin(
    {
      origin: request.headers.get('origin'),
      referer: request.headers.get('referer'),
      host: request.headers.get('host'),
      forwardedHost: request.headers.get('x-forwarded-host'),
    },
    contactDeliveryConfig.siteUrl,
  )
  if (!originAllowed) {
    return json({ error: 'Forbidden origin.' }, 403)
  }

  const requestResult = await readContactRequest(request)
  if (!requestResult.ok) return json(requestResult.body, requestResult.status)

  const result = await sendContactEmail(requestResult.payload, {
    apiKey: env.RESEND_API_KEY,
    ...contactDeliveryConfig,
  })

  if (result.diagnostic) console.error('[contact]', result.diagnostic)
  return json(result.body, result.status)
}
