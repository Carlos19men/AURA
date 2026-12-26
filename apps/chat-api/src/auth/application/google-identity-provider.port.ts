import { GoogleIdTokenClaims } from '../domain/google-claims.types.js';

/** Parameters used to construct the Google OAuth authorization URL. */
export interface GoogleAuthUrlParams {
  state: string;
  nonce: string;
  hd?: string;
}

/** Port abstracting Google OAuth authorization URL generation and ID token verification. */
export interface GoogleIdentityProviderPort {
  /** Returns true when Google OAuth client credentials are configured. */
  isConfigured(): boolean;

  /** Builds the Google authorization URL for the authorization code flow. */
  buildAuthorizationUrl(params: GoogleAuthUrlParams): string;

  /** Exchanges an authorization code and returns the verified ID token claims. */
  exchangeCodeAndVerifyIdToken(code: string): Promise<GoogleIdTokenClaims>;
}
