import {
  companySettingSchema,
  SETTING_DEFAULTS,
  SETTING_SCHEMAS,
  type CompanySetting,
  type SettingKey,
  type SettingValues,
} from '@shared/schemas/settings';
import { withTx } from '../../lib/db';
import { AppError } from '../../lib/errors';
import { logoProblem } from '../../lib/pdf/logo';
import type { Actor } from '../../middlewares/authenticate';
import { kindOf } from '../../middlewares/upload';
import * as audit from '../audit/audit.service';
import * as files from '../files/files.service';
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
  return withTx(async (session) => {
    const before = await Setting.findById(key).session(session).lean();
    // The logo changes only through its upload, so the form can neither point it elsewhere nor undo one.
    const parsed = parse(key, key === 'company' ? withLogo(value, storedLogo(before?.value)) : value);
    await Setting.updateOne({ _id: key }, { value: parsed, updatedBy: actorId }, { upsert: true, session });
    await audit.record(
      { actor: actorId, action: 'UPDATE', entity: 'Setting', before: before?.value ?? null, after: parsed, reason: key },
      session,
    );
    return parsed;
  });
}

const storedLogo = (company: unknown): string | null => companySettingSchema.safeParse(company).data?.logoFile ?? null;
const withLogo = (value: unknown, logoFile: string | null): unknown =>
  typeof value === 'object' && value !== null ? { ...value, logoFile } : value;

/** Puts a new logo on every document from now on. Earlier files stay, as the audit log names them. */
export async function uploadLogo(upload: files.Upload, actor: Actor): Promise<CompanySetting> {
  const kind = kindOf(upload.originalname);
  if (kind !== 'png' && kind !== 'jpg') throw new AppError('VALIDATION_FAILED', 'Upload a .jpg or .png file.');
  const problem = logoProblem(upload.buffer, kind);
  if (problem) throw new AppError('VALIDATION_FAILED', problem);
  return files.store(upload, { type: 'COMPANY_LOGO', id: null }, actor, (save) =>
    withTx(async (session) => {
      const before = await Setting.findById('company').session(session).lean();
      const file = await save(session);
      const after: CompanySetting = { ...parse('company', before?.value ?? SETTING_DEFAULTS.company), logoFile: String(file._id) };
      await Setting.updateOne({ _id: 'company' }, { value: after, updatedBy: actor.id }, { upsert: true, session });
      await audit.record(
        { actor: actor.id, action: 'UPDATE', entity: 'Setting', before: before?.value ?? null, after, reason: 'company logo' },
        session,
      );
      return after;
    }),
  );
}

/** What every printed document starts with: the company and its logo. */
export async function letterhead(): Promise<{ company: CompanySetting; logo: Buffer | null }> {
  const company = await get('company');
  return { company, logo: company.logoFile ? await files.bytesForPrinting(company.logoFile) : null };
}

/** Seed: writes defaults for keys that don't exist yet. */
export async function ensureDefaults(): Promise<void> {
  for (const key of Object.keys(SETTING_DEFAULTS) as SettingKey[]) {
    await Setting.updateOne({ _id: key }, { $setOnInsert: { value: SETTING_DEFAULTS[key] } }, { upsert: true });
  }
}
