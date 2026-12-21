/**
 * Who an Engineering user sees in HR (trd.md §6.4 HR: "A all · M team · S/E self"). A user reaches
 * people through their linked employee (users.employee); a Manager's team is every employee whose
 * `manager` is that employee.
 */
import type { Types } from 'mongoose';
import { can } from '@shared/permissions';
import type { Actor } from '../../middlewares/authenticate';
import { User } from '../users/user.model';
import { Employee } from './employee.model';

/** The employee this login belongs to, or null (Admin may have none; linking is optional). */
export async function linkedEmployeeOf(userId: string): Promise<Types.ObjectId | null> {
  const user = await User.findById(userId, { employee: 1 }).lean();
  return user?.employee ?? null;
}

/**
 * null = everyone (Admin); otherwise the employees this actor may see in that area: their team and
 * themself, or only themself.
 */
export async function visibleEmployeeIds(actor: Actor, area: 'attendance' | 'leave' = 'attendance'): Promise<Types.ObjectId[] | null> {
  if (can(actor.role, `${area}.all`)) return null;
  const me = await linkedEmployeeOf(actor.id);
  if (!me) return [];
  if (!can(actor.role, `${area}.team`)) return [me];
  const team = await Employee.find({ manager: me }, { _id: 1 }).lean();
  return [me, ...team.map((e) => e._id)];
}
