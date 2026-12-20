import { prisma } from '../db';
import { decryptSecret, encryptSecret } from './crypto';
import { getIntegration, INTEGRATIONS, type IntegrationId } from './registry';

/** Credential store: encrypted tokens in IntegrationAccount rows. */

export type ConnectionStatus = {
  provider: IntegrationId;
  name: string;
  description: string;
  authType: string;
  status: 'connected' | 'error' | 'not_connected';
  scopes: string[];
  credentialHint: string;
  setupUrl: string;
  requiresOAuthClient: boolean;
  connectedAt: string | null;
  lastSyncAt: string | null;
  lastError: string | null;
};

export async function connectIntegration({
  provider,
  accessToken,
  refreshToken,
  expiresAt,
  scopes,
  meta,
  authType,
  label,
}: {
  provider: IntegrationId;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date | null;
  scopes?: string[];
  meta?: Record<string, unknown>;
  authType?: 'oauth' | 'token' | 'bot';
  label?: string;
}) {
  const definition = getIntegration(provider);
  if (!definition) throw new Error(`Unknown integration "${provider}".`);
  if (!accessToken || accessToken.length < 8) throw new Error('That credential looks too short.');

  return prisma.integrationAccount.upsert({
    where: { provider },
    update: {
      accessTokenEnc: encryptSecret(accessToken),
      ...(refreshToken ? { refreshTokenEnc: encryptSecret(refreshToken) } : {}),
      expiresAt: expiresAt ?? null,
      scopes: (scopes || definition.scopes).join(','),
      status: 'connected',
      lastError: null,
      authType: authType || definition.authType,
      meta: JSON.stringify(meta || {}),
      label: label || definition.name,
    },
    create: {
      provider,
      label: label || definition.name,
      authType: authType || definition.authType,
      status: 'connected',
      scopes: (scopes || definition.scopes).join(','),
      accessTokenEnc: encryptSecret(accessToken),
      refreshTokenEnc: refreshToken ? encryptSecret(refreshToken) : null,
      expiresAt: expiresAt ?? null,
      meta: JSON.stringify(meta || {}),
    },
  });
}

export async function disconnectIntegration(provider: IntegrationId) {
  // Delete the stored credentials entirely - revocation at the provider is
  // documented (Google: myaccount.google.com/permissions).
  await prisma.integrationAccount.deleteMany({ where: { provider } });
  return { ok: true };
}

export async function getCredentials(provider: IntegrationId): Promise<{
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
  meta: Record<string, unknown>;
} | null> {
  const row = await prisma.integrationAccount.findUnique({ where: { provider } });
  if (!row || row.status === 'disconnected' || !row.accessTokenEnc) return null;
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(row.meta || '{}');
  } catch {
    meta = {};
  }
  return {
    accessToken: decryptSecret(row.accessTokenEnc),
    refreshToken: row.refreshTokenEnc ? decryptSecret(row.refreshTokenEnc) : null,
    expiresAt: row.expiresAt,
    meta,
  };
}

export async function updateTokens(provider: IntegrationId, { accessToken, expiresAt }: { accessToken: string; expiresAt?: Date | null }) {
  await prisma.integrationAccount.update({
    where: { provider },
    data: { accessTokenEnc: encryptSecret(accessToken), expiresAt: expiresAt ?? null, status: 'connected', lastError: null },
  });
}

export async function markIntegrationError(provider: IntegrationId, message: string) {
  await prisma.integrationAccount
    .update({ where: { provider }, data: { status: 'error', lastError: message.slice(0, 500) } })
    .catch(() => {});
}

export async function touchLastSync(provider: IntegrationId) {
  await prisma.integrationAccount
    .update({ where: { provider }, data: { lastSyncAt: new Date() } })
    .catch(() => {});
}

export async function listConnectionStatuses(): Promise<ConnectionStatus[]> {
  const rows = await prisma.integrationAccount.findMany();
  const byProvider = new Map(rows.map((r) => [r.provider, r]));
  return INTEGRATIONS.map((definition) => {
    const row = byProvider.get(definition.id);
    return {
      provider: definition.id,
      name: definition.name,
      description: definition.description,
      authType: definition.authType,
      status: !row ? 'not_connected' : row.status === 'connected' ? 'connected' : 'error',
      scopes: (row?.scopes || definition.scopes.join(',')).split(',').filter(Boolean),
      credentialHint: definition.credentialHint,
      setupUrl: definition.setupUrl,
      requiresOAuthClient: Boolean(definition.requiresOAuthClient),
      connectedAt: row?.createdAt?.toISOString() || null,
      lastSyncAt: row?.lastSyncAt?.toISOString() || null,
      lastError: row?.lastError || null,
    };
  });
}
