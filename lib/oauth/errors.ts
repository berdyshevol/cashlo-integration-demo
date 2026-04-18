export type OAuthErrorCode = 'denied' | 'state_mismatch' | 'token_invalid' | 'provider_error'

export class OAuthError extends Error {
  constructor(public code: OAuthErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'OAuthError'
  }
}
