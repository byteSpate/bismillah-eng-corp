import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { ClientSession, Types } from 'mongoose';
import type { Role } from '@shared/enums';
import { ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_DAYS } from '../../config/constants';
import { env } from '../../config/env';
import { RefreshToken } from './refresh-token.model';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}
export interface TokenSubject {
  _id: Types.ObjectId;
  role: Role;
  tokenVersion: number;
}
export interface ClientInfo {
  ip: string | null;
  userAgent: string | null;
}

export const hashToken = (raw: string): string => createHash('sha256').update(raw).digest('hex');

export function signAccessToken(user: TokenSubject): string {
  return jwt.sign({ role: user.role, ver: user.tokenVersion }, env().JWT_ACCESS_SECRET, {
    subject: String(user._id),
    algorithm: 'HS256',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  });
}

export async function issueTokens(
  user: TokenSubject,
  client: ClientInfo,
  familyId: string = randomUUID(),
  session?: ClientSession,
): Promise<IssuedTokens> {
  const refreshToken = randomBytes(32).toString('base64url');
  await RefreshToken.create(
    [
      {
        user: user._id,
        tokenHash: hashToken(refreshToken),
        familyId,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000),
        ip: client.ip,
        userAgent: client.userAgent,
      },
    ],
    { session: session ?? null },
  );
  return { accessToken: signAccessToken(user), refreshToken };
}

export async function revokeAllForUser(userId: Types.ObjectId | string, session?: ClientSession): Promise<void> {
  await RefreshToken.updateMany({ user: userId, revokedAt: null }, { revokedAt: new Date() }, session ? { session } : {});
}
