import { SETTING_DEFAULTS, SETTING_SCHEMAS, type SettingKey, type SettingValues } from '@shared/schemas/settings';
import { withTx } from '../../lib/db';
import * as audit from '../audit/audit.service';
import { Setting } from './setting.model';

/** Stored value, validated again on read; falls back to the default if missing. */
export async function get<K extends SettingKey>(key: K): Promise<SettingValues[K]> {
  const doc = await Setting.findById(key).lean();
  if (!doc) return SETTING_DEFAULTS[key];
  return parse(key, doc.value);
}

function parse<K extends SettingKey>(key: K, value: unknown): SettingValues[K];
function parse(key: SettingKey, value: unknown): SettingValues[SettingKey] {
  return SETTING_SCHEMAS[key].parse(value);
}

export async function put<K extends SettingKey>(key: K, value: unknown, actorId: string): Promise<SettingValues[K]> {
  const parsed = parse(key, value);
  await withTx(async (session) => {
    const before = await Setting.findById(key).session(session).lean();
    await Setting.updateOne({ _id: key }, { value: parsed, updatedBy: actorId }, { upsert: true, session });
    await audit.record(
      { actor: actorId, action: 'UPDATE', entity: 'Setting', before: before?.value ?? null, after: parsed, reason: key },
      session,
    );
  });
  return parsed;
}

/** Seed: writes defaults for keys that don't exist yet. */
export async function ensureDefaults(): Promise<void> {
  for (const key of Object.keys(SETTING_DEFAULTS) as SettingKey[]) {
    await Setting.updateOne({ _id: key }, { $setOnInsert: { value: SETTING_DEFAULTS[key] } }, { upsert: true });
  }
}
