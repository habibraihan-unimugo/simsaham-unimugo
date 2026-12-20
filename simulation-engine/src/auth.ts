import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from 'jose';
import type { Config } from './config.js';

export interface Identity {
  userId: string;
  /** Kedaluwarsa token, epoch detik. */
  exp: number;
}

export type VerifyToken = (token: string) => Promise<Identity>;

/** Memverifikasi access token Supabase Auth (ES256/RS256 lewat JWKS, atau HS256 lama). */
export function createVerifier(config: Config): VerifyToken {
  const issuer = `${config.SUPABASE_URL}/auth/v1`;
  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
  const legacySecret = config.SUPABASE_JWT_SECRET ? new TextEncoder().encode(config.SUPABASE_JWT_SECRET) : null;

  return async (token) => {
    const options = { issuer, audience: 'authenticated' };
    const { payload } =
      legacySecret && decodeProtectedHeader(token).alg === 'HS256'
        ? await jwtVerify(token, legacySecret, { ...options, algorithms: ['HS256'] })
        : await jwtVerify(token, jwks, { ...options, algorithms: ['ES256', 'RS256'] });
    if (!payload.sub || !payload.exp) throw new Error('Token tidak lengkap');
    return { userId: payload.sub, exp: payload.exp };
  };
}
