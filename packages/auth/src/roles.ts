import type { Role as ApprovalRole } from '@fpa/audit';

export type UserRole =
  'VIEWER' | 'FINANCE_BUSINESS_PARTNER' | 'FINANCE_MANAGER' | 'CONTROLLER' | 'CFO' | 'ADMIN';
export const USER_ROLES: readonly UserRole[] = [
  'VIEWER',
  'FINANCE_BUSINESS_PARTNER',
  'FINANCE_MANAGER',
  'CONTROLLER',
  'CFO',
  'ADMIN',
];

export type Capability =
  'view' | 'generate' | 'validate' | 'authorise' | 'reject' | 'modify' | 'use_ai' | 'manage_users';

const FINANCE_BASE: Capability[] = ['view', 'generate', 'use_ai', 'reject', 'modify'];
const MATRIX: Record<UserRole, readonly Capability[]> = {
  VIEWER: ['view'],
  FINANCE_BUSINESS_PARTNER: [...FINANCE_BASE, 'validate'],
  FINANCE_MANAGER: [...FINANCE_BASE, 'validate'],
  CONTROLLER: [...FINANCE_BASE, 'authorise'],
  CFO: [...FINANCE_BASE, 'authorise'],
  // Administrators manage accounts. They deliberately hold NO approval authority.
  ADMIN: ['view', 'manage_users'],
};

export const can = (role: UserRole, cap: Capability): boolean =>
  MATRIX[role]?.includes(cap) ?? false;
export const capabilitiesOf = (role: UserRole): readonly Capability[] => MATRIX[role] ?? [];
export const isUserRole = (v: unknown): v is UserRole =>
  typeof v === 'string' && (USER_ROLES as readonly string[]).includes(v);

/** The role the approval state machine sees. Roles without approval authority map to VIEWER, which can do nothing. */
export function toApprovalRole(role: UserRole): ApprovalRole {
  return role === 'ADMIN' ? 'VIEWER' : (role as ApprovalRole);
}

export const ROLE_LABEL: Record<UserRole, string> = {
  VIEWER: 'Viewer',
  FINANCE_BUSINESS_PARTNER: 'Finance business partner',
  FINANCE_MANAGER: 'Finance manager',
  CONTROLLER: 'Controller',
  CFO: 'CFO',
  ADMIN: 'Administrator',
};
