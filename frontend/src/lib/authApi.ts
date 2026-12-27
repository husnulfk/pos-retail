import type { AuthUser } from '../stores'

export interface LoginResponse {
  access_token: string
  token_type: string
  expires_in: number
  user: AuthUser
}

interface ApiErrorResponse {
  error?: {
    code?: string
    message?: string
  }
}

export async function loginWithPassword(
  username: string,
  password: string,
  baseUrl = '/api/v1',
): Promise<LoginResponse> {
  const res = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: username.trim(),
      password,
    }),
  })

  if (!res.ok) {
    let message = `Login gagal (HTTP ${res.status})`
    try {
      const body = (await res.json()) as ApiErrorResponse
      if (body.error?.message) {
        message = body.error.message
      }
    } catch {
      // Keep HTTP status fallback message.
    }
    throw new Error(message)
  }

  const body = (await res.json()) as { data: LoginResponse }
  return body.data
}
