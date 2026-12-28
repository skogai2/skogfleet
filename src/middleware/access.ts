import type { NextFunction, Request, Response } from 'express';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { isLoopback } from '../live/bridge.ts';

export interface AccessConfig {
  /** The one public hostname, such as fleet.example.com. */
  host: string;
  /** The Cloudflare Access team domain, such as team.cloudflareaccess.com. */
  team: string;
  /** The Access application's audience tag. */
  aud: string;
  /** Who gets in: the Access policy may be wider than this. */
  allow: string[];
}

/** Null when no public host is set; throws when one is set without the rest. */
export function accessConfig(env: NodeJS.ProcessEnv): AccessConfig | null {
  const host = env.FLEET_PUBLIC_HOST?.trim().toLowerCase();
  if (!host) return null;
  const team = env.FLEET_ACCESS_TEAM?.trim();
  const aud = env.FLEET_ACCESS_AUD?.trim();
  const allow = (env.FLEET_ACCESS_ALLOW ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  if (!team || !aud || allow.length === 0) {
    throw new Error('FLEET_PUBLIC_HOST needs FLEET_ACCESS_TEAM, FLEET_ACCESS_AUD and FLEET_ACCESS_ALLOW.');
  }
  return { host, team, aud, allow };
}

/**
 * This machine passes. The public host needs a Cloudflare Access token for an allowed person.
 * Any other name is refused: another site can point its own name at 127.0.0.1.
 */
export function guardHost(config: AccessConfig | null, keys?: JWTVerifyGetKey) {
  const issuer = config && `https://${config.team}`;
  const getKey = keys ?? (issuer ? createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`)) : null);

  return async (req: Request, res: Response, next: NextFunction) => {
    const host = (req.hostname ?? '').replace(/^\[|\]$/g, '').toLowerCase();
    // cloudflared also connects from loopback, so its headers must not pass as this machine.
    const viaCloudflare = Boolean(req.get('cf-ray') || req.get('cf-connecting-ip'));
    if (isLoopback(host) && !viaCloudflare) return next();
    if (!config || !issuer || !getKey || host !== config.host) {
      res.status(403).json({ error: 'The fleet is not served to this host.' });
      return;
    }
    const token = req.get('cf-access-jwt-assertion');
    if (!token) {
      res.status(401).json({ error: 'access_token_required' });
      return;
    }
    let email: unknown;
    try {
      const { payload } = await jwtVerify(token, getKey, {
        issuer,
        audience: config.aud,
        algorithms: ['RS256'],
      });
      email = payload.email;
    } catch {
      res.status(401).json({ error: 'access_token_invalid' });
      return;
    }
    if (typeof email !== 'string' || !config.allow.includes(email.toLowerCase())) {
      res.status(403).json({ error: 'This account is not allowed here.' });
      return;
    }
    next();
  };
}
