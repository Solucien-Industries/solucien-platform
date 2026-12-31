/**
 * Role-based access control model shared by the API (authoritative enforcement)
 * and the front-ends (UI hints only — never a security boundary).
 */
export const PERMISSIONS = {
  'admin.access': 'Sign in to the admin panel',
  'dashboard.view': 'View dashboard and analytics',
  'user.view': 'View users',
  'user.manage': 'Suspend users and change their status',
  'role.view': 'View roles and permissions',
  'role.manage': 'Create roles, edit permissions and grant roles',
  'config.view': 'View platform configuration',
  'config.manage': 'Change modules, authentication methods and branding',
  'audit.view': 'View the audit log',
  'template.view': 'View template management area',
  'template.create': 'Register new templates',
  'template.edit_metadata': 'Edit catalogue metadata and preview media',
  'template.manage_source': 'Manage approved sources, GitHub connection and pinned versions',
  'template.submit_review': 'Submit templates and versions for review',
  'template.review': 'Record review notes',
  'template.approve': 'Approve or reject templates and versions',
  'template.publish': 'Publish and unpublish approved versions',
  'template.deprecate': 'Deprecate templates',
  'template.archive': 'Archive and restore templates',
  'template.view_provisioning': 'View provisioning jobs and summaries',
  'template.retry_provisioning': 'Retry failed provisioning jobs',
  'template.cancel_provisioning': 'Cancel eligible provisioning jobs',
  'project.support_view': 'Search and inspect customer projects (non-secret data only)',
  'project.grant_access': 'Authorise time-limited exceptional access to private project data',
  'payment.view': 'View transactions and payment configuration',
  'payment.refund': 'Issue refunds',
  'payment.configure': 'Configure payment methods, providers and routing',
  'promotion.view': 'View coupons, vouchers and campaigns',
  'promotion.manage': 'Create and edit coupons, vouchers and campaigns',
  'subscription.view': 'View subscription plans and team workspaces',
  'subscription.manage': 'Manage subscription plans and team quotas',
  'lead.view': 'View sales leads pipeline',
  'lead.manage': 'Update lead status, quotes and follow-ups',
  'support.view': 'View customer support tickets and help articles',
  'support.manage': 'Respond to tickets and manage help centre content',
  'announcement.manage': 'Publish and manage in-app announcements',
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export interface RoleDefinition {
  id: string;
  label: string;
  description: string;
  permissions: Array<Permission | '*'>;
  system: boolean;
}

const ADMIN_EXCLUDED: Permission[] = ['role.manage', 'project.grant_access'];

export const DEFAULT_ROLES: RoleDefinition[] = [
  { id: 'super_admin', label: 'Super Admin', system: true, description: 'Unrestricted access, including role administration.', permissions: ['*'] },
  { id: 'admin', label: 'Admin', system: true, description: 'Operates the platform. Cannot grant roles or exceptional project access.',
    permissions: ALL_PERMISSIONS.filter((p) => !ADMIN_EXCLUDED.includes(p)) },
  { id: 'manager', label: 'Manager', system: true, description: 'Runs catalogue, promotions and reporting.',
    permissions: ['admin.access', 'dashboard.view', 'user.view', 'template.view', 'template.create', 'template.edit_metadata', 'template.submit_review',
      'template.review', 'template.approve', 'template.view_provisioning', 'payment.view', 'promotion.view', 'promotion.manage', 'subscription.view', 'lead.view', 'lead.manage', 'support.view', 'announcement.manage'] },
  { id: 'support', label: 'Support', system: true, description: 'Inspects users, transactions and provisioning. No refunds, secrets or role changes.',
    permissions: ['admin.access', 'dashboard.view', 'user.view', 'template.view', 'template.view_provisioning', 'project.support_view', 'payment.view', 'support.view', 'support.manage', 'lead.view'] },
  { id: 'catalogue_editor', label: 'Catalogue Editor', system: false, description: 'Writes and maintains catalogue metadata. Cannot publish or touch the GitHub connection.',
    permissions: ['admin.access', 'template.view', 'template.create', 'template.edit_metadata', 'template.submit_review'] },
  { id: 'reviewer', label: 'Reviewer', system: false, description: 'Records review decisions on submitted templates.',
    permissions: ['admin.access', 'template.view', 'template.review', 'template.approve'] },
  { id: 'publisher', label: 'Publisher', system: false, description: 'Publishes approved versions and manages deprecation.',
    permissions: ['admin.access', 'template.view', 'template.publish', 'template.deprecate', 'template.archive', 'template.view_provisioning'] },
  { id: 'user', label: 'Customer', system: true, description: 'Standard customer account. No admin access.', permissions: [] },
];

export interface Principal { role?: string; permissions: ReadonlyArray<string> }

export function hasPermission(p: Principal | null | undefined, permission: Permission): boolean {
  if (!p) return false;
  return p.permissions.includes('*') || p.permissions.includes(permission);
}
export function hasAny(p: Principal | null | undefined, perms: Permission[]): boolean {
  return perms.some((x) => hasPermission(p, x));
}
export function hasAll(p: Principal | null | undefined, perms: Permission[]): boolean {
  return perms.every((x) => hasPermission(p, x));
}
export function isPermission(v: string): v is Permission { return v in PERMISSIONS; }

/** Group permissions by their prefix for matrix UIs. */
export function groupPermissions(): Record<string, Permission[]> {
  const out: Record<string, Permission[]> = {};
  for (const p of ALL_PERMISSIONS) (out[p.split('.')[0]!] ??= []).push(p);
  return out;
}
