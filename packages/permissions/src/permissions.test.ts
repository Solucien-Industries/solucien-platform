import { describe, it, expect } from 'vitest';
import { DEFAULT_ROLES, hasPermission, ALL_PERMISSIONS } from './index';

const role = (id: string) => DEFAULT_ROLES.find((r) => r.id === id)!;

describe('default roles', () => {
  it('super admin holds everything', () => { expect(hasPermission(role('super_admin'), 'role.manage')).toBe(true); });
  it('catalogue editors cannot publish or manage source', () => {
    const r = role('catalogue_editor');
    expect(hasPermission(r, 'template.edit_metadata')).toBe(true);
    expect(hasPermission(r, 'template.publish')).toBe(false);
    expect(hasPermission(r, 'template.manage_source')).toBe(false);
  });
  it('support can inspect provisioning but not retry or manage source', () => {
    const r = role('support');
    expect(hasPermission(r, 'template.view_provisioning')).toBe(true);
    expect(hasPermission(r, 'template.retry_provisioning')).toBe(false);
    expect(hasPermission(r, 'template.manage_source')).toBe(false);
    expect(hasPermission(r, 'payment.refund')).toBe(false);
  });
  it('admin cannot grant roles', () => { expect(hasPermission(role('admin'), 'role.manage')).toBe(false); });
  it('customers hold no permissions', () => { expect(ALL_PERMISSIONS.some((p) => hasPermission(role('user'), p))).toBe(false); });
});
