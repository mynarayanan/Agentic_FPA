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
  | 'view'
  | 'generate'
  | 'validate'
  | 'authorise'
  | 'reject'
  | 'modify'
  | 'use_ai'
  | 'manage_users'
  | 'load_data';

const FINANCE_BASE: Capability[] = ['view', 'generate', 'use_ai', 'reject', 'modify'];
// Loading data changes every figure on every screen, so it is limited to finance managers, the controller, the CFO and administrators.
const MATRIX: Record<UserRole, readonly Capability[]> = {
  VIEWER: ['view'],
  FINANCE_BUSINESS_PARTNER: [...FINANCE_BASE, 'validate'],
  FINANCE_MANAGER: [...FINANCE_BASE, 'validate', 'load_data'],
  CONTROLLER: [...FINANCE_BASE, 'authorise', 'load_data'],
  CFO: [...FINANCE_BASE, 'authorise', 'load_data'],
  // Administrators manage accounts. They deliberately hold NO approval authority.
  ADMIN: ['view', 'manage_users', 'load_data'],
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
