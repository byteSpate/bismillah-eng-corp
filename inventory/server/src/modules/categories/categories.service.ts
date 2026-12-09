import type { Types } from 'mongoose';
import type {
  CategoryInput,
  CategoryView,
  MasterListQuery,
  UpdateCategoryInput,
} from '@shared/schemas/catalog';
import { withTx } from '../../lib/db';
import { AppError, CASE_INSENSITIVE, isDuplicateKeyError, notFound } from '../../lib/errors';
import { escapeRegex } from '../../lib/pagination';
import * as audit from '../audit/audit.service';
import { countProductsBy } from '../products/product-counts';
import { Product } from '../products/product.model';
import { Category, type CategoryDoc } from './category.model';

type Row = Pick<CategoryDoc, 'name' | 'isActive'> & { _id: Types.ObjectId };

function toView(c: Row, productCount: number): CategoryView {
  return { id: String(c._id), name: c.name, isActive: c.isActive, productCount };
}

const duplicate = (): AppError =>
  new AppError('DUPLICATE', 'A category with this name already exists.', [
    { path: 'name', message: 'Another category already has this name' },
  ]);

export async function list(q: MasterListQuery): Promise<CategoryView[]> {
  const filter: Record<string, unknown> = {};
  if (q.active) filter.isActive = q.active === 'true';
  if (q.q) filter.name = new RegExp(escapeRegex(q.q), 'i');
  const [rows, counts] = await Promise.all([
    Category.find(filter, { name: 1, isActive: 1 }).collation(CASE_INSENSITIVE).sort({ name: 1 }).lean(),
    countProductsBy('category'),
  ]);
  return rows.map((c) => toView(c, counts.get(String(c._id)) ?? 0));
}

export async function create(input: CategoryInput, actorId: string): Promise<CategoryView> {
  try {
    return await withTx(async (session) => {
      const [created] = await Category.create([input], { session });
      if (!created) throw new Error('category was not created');
      await audit.record(
        { actor: actorId, action: 'CREATE', entity: 'Category', entityId: created._id, after: input },
        session,
      );
      return toView(created.toObject(), 0);
    });
  } catch (err) {
    throw isDuplicateKeyError(err) ? duplicate() : err;
  }
}

export async function update(id: string, input: UpdateCategoryInput, actorId: string): Promise<CategoryView> {
  try {
    return await withTx(async (session) => {
      const category = await Category.findById(id).session(session);
      if (!category) throw notFound('Category');
      const before = { name: category.name, isActive: category.isActive };
      if (input.name !== undefined) category.name = input.name;
      if (input.isActive !== undefined) category.isActive = input.isActive;
      await category.save({ session });
      await audit.record(
        {
          actor: actorId,
          action: 'UPDATE',
          entity: 'Category',
          entityId: category._id,
          before,
          after: input,
        },
        session,
      );
      const productCount = await Product.countDocuments({ category: category._id }).session(session);
      return toView(category.toObject(), productCount);
    });
  } catch (err) {
    throw isDuplicateKeyError(err) ? duplicate() : err;
  }
}

/** Masters are deleted only when nothing uses them (schema.md §0); otherwise deactivate. */
export async function remove(id: string, actorId: string): Promise<void> {
  await withTx(async (session) => {
    const category = await Category.findById(id).session(session);
    if (!category) throw notFound('Category');
    const used = await Product.countDocuments({ category: category._id }).session(session);
    if (used > 0) {
      throw new AppError(
        'BUSINESS_RULE',
        `${used} product${used === 1 ? '' : 's'} use this category. Move them or deactivate the category instead.`,
      );
    }
    await category.deleteOne({ session });
    await audit.record(
      {
        actor: actorId,
        action: 'DELETE',
        entity: 'Category',
        entityId: category._id,
        before: { name: category.name },
      },
      session,
    );
  });
}
