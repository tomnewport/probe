import { createSign } from 'node:crypto'
import type { Voice } from './cast'
import { SYNTHESIS } from './plan'

/** Google Cloud Text-to-Speech over REST, with the credential from the `GCP_TTS_KEY` Actions secret. */
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
}>

export const SYNTHESIZE_URL = 'https://texttospeech.googleapis.com/v1/text:synthesize'
const SCOPE = 'https://www.googleapis.com/auth/cloud-platform'

const base64url = (data: string | Buffer) => Buffer.from(data).toString('base64url')

/** A signed JWT for the service-account OAuth exchange (RFC 7523). */
export function serviceAccountJwt(account: { client_email: string; private_key: string; token_uri: string }, now: number): string {
  const iat = Math.floor(now / 1000)
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = base64url(JSON.stringify({ iss: account.client_email, scope: SCOPE, aud: account.token_uri, iat, exp: iat + 3600 }))
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(account.private_key)
  return `${header}.${claims}.${base64url(signature)}`
}

/**
 * Request headers for the credential: a service-account key (JSON) is exchanged for an
 * OAuth access token; anything else is sent as an API key. Errors never include the credential.
 */
export async function authHeaders(credential: string, fetch: FetchLike, now = Date.now()): Promise<Record<string, string>> {
  const secret = credential.trim()
  if (!secret) throw new Error('GCP_TTS_KEY is not available to this run')
  if (!secret.startsWith('{')) return { 'X-Goog-Api-Key': secret }
  let account: { client_email?: string; private_key?: string; token_uri?: string }
  try {
    account = JSON.parse(secret)
  } catch {
    throw new Error('GCP_TTS_KEY looks like JSON but does not parse')
  }
  if (!account.client_email || !account.private_key) throw new Error('GCP_TTS_KEY is missing client_email or private_key')
  const tokenUri = account.token_uri ?? 'https://oauth2.googleapis.com/token'
  let assertion: string
  try {
    assertion = serviceAccountJwt({ client_email: account.client_email, private_key: account.private_key, token_uri: tokenUri }, now)
  } catch (e) {
    throw new Error(`Google service account key could not sign a token request: ${(e as Error).name}`)
  }
  const response = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
  })
  if (!response.ok) throw new Error(`Google service account authentication failed: HTTP ${response.status}`)
  const token = ((await response.json()) as { access_token?: string }).access_token
  if (!token) throw new Error('Google service account authentication returned no access token')
  return { Authorization: `Bearer ${token}` }
}

/** Raised when Google refuses a voice; names the voice so a cast failure is never silently papered over. */
export class VoiceError extends Error {}

/** Synthesises `text` with exactly `voice` (no substitution) and returns Google's LINEAR16 (WAV) audio. */
export async function synthesize(text: string, voice: Voice, headers: Record<string, string>, fetch: FetchLike): Promise<Buffer> {
  const response = await fetch(SYNTHESIZE_URL, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      input: { [SYNTHESIS.input]: text },
      voice: { languageCode: voice.languageCode, name: voice.name },
      audioConfig: { audioEncoding: SYNTHESIS.audioEncoding },
    }),
  })
  if (!response.ok) {
    let detail = ''
    try {
      detail = ((await response.json()) as { error?: { message?: string } }).error?.message ?? ''
    } catch {
      // No JSON body.
    }
    throw new VoiceError(`Voice ${voice.name} (${voice.languageCode}) failed: HTTP ${response.status}${detail ? `: ${detail}` : ''}`)
  }
  const audio = ((await response.json()) as { audioContent?: string }).audioContent
  if (!audio) throw new VoiceError(`Voice ${voice.name} (${voice.languageCode}) returned no audio`)
  return Buffer.from(audio, 'base64')
}
