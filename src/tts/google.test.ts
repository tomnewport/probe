import { describe, expect, it, vi } from 'vitest'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { authHeaders, serviceAccountJwt, synthesize, SYNTHESIZE_URL, VoiceError, type FetchLike } from './google'

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})
const account = { client_email: 'tts@probe.iam.gserviceaccount.com', private_key: privateKey, token_uri: 'https://oauth2.example/token' }

const reply = (status: number, body: unknown) => ({ ok: status < 400, status, json: async () => body })

describe('serviceAccountJwt', () => {
  it('signs a cloud-platform token request with the service account key', () => {
    const jwt = serviceAccountJwt(account, 1_700_000_000_000)
    const [header, claims, signature] = jwt.split('.')
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      aud: account.token_uri,
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    })
    expect(createVerify('RSA-SHA256').update(`${header}.${claims}`).verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true)
  })
})

describe('authHeaders', () => {
  it('exchanges a service account key for a bearer token', async () => {
    const fetch = vi.fn<FetchLike>(async () => reply(200, { access_token: 'tok' }))
    expect(await authHeaders(JSON.stringify(account), fetch)).toEqual({ Authorization: 'Bearer tok' })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(account.token_uri)
    expect(new URLSearchParams(init.body).get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer')
  })

  it('sends anything else as an API key', async () => {
    const fetch = vi.fn<FetchLike>()
    expect(await authHeaders(' key123\n', fetch)).toEqual({ 'X-Goog-Api-Key': 'key123' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('fails without leaking the credential', async () => {
    await expect(authHeaders('', vi.fn())).rejects.toThrow(/GCP_TTS_KEY is not available/)
    const err = await authHeaders(JSON.stringify(account), async () => reply(401, { error: 'invalid_grant' })).catch((e: Error) => e)
    expect(String(err)).toMatch(/authentication failed: HTTP 401/)
    expect(String(err)).not.toContain('PRIVATE KEY')
  })
})

describe('synthesize', () => {
  const voice = { languageCode: 'de-DE', name: 'de-DE-Chirp3-HD-Kore' }

  it('asks for exactly the given voice as plain text, with no prosody settings', async () => {
    const fetch = vi.fn<FetchLike>(async () => reply(200, { audioContent: Buffer.from('RIFF').toString('base64') }))
    expect((await synthesize('Sehr gut.', voice, { Authorization: 'Bearer t' }, fetch)).toString()).toBe('RIFF')
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(SYNTHESIZE_URL)
    expect(init.headers).toMatchObject({ Authorization: 'Bearer t', 'Content-Type': 'application/json' })
    expect(JSON.parse(init.body)).toEqual({ input: { text: 'Sehr gut.' }, voice, audioConfig: { audioEncoding: 'LINEAR16' } })
  })

  it('names the voice when Google refuses it', async () => {
    const fetch: FetchLike = async () => reply(400, { error: { message: 'Voice does not exist.' } })
    const err = await synthesize('Hallo', voice, {}, fetch).catch((e: Error) => e)
    expect(err).toBeInstanceOf(VoiceError)
    expect(String(err)).toMatch(/de-DE-Chirp3-HD-Kore \(de-DE\) failed: HTTP 400: Voice does not exist\./)
  })
})
