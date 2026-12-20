import { prisma } from '../../db';

/** Small key/value settings store (e.g. whether automatic memory is enabled). */

export async function getSetting(key: string, fallback: string): Promise<string> {
  try {
    const row = await prisma.setting.findUnique({ where: { key } });
    return row ? row.value : fallback;
  } catch {
    return fallback;
  }
}

export async function setSetting(key: string, value: string) {
  return prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

export async function listSettings() {
  return prisma.setting.findMany();
}

export async function isAutoMemoryEnabled(): Promise<boolean> {
  return (await getSetting('autoMemoryEnabled', 'true')) === 'true';
}
