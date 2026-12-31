import { ALL_PERMISSIONS, DEFAULT_ROLES } from '@solucien/permissions';
import { now } from '@solucien/database';
import type { Tables } from '../context';

export class RbacService {
  constructor(private t: Tables) {}
  seedDefaults() {
    for (const r of DEFAULT_ROLES) {
      if (this.t.roles.get(r.id)) continue;
      this.t.roles.insert({ id: r.id, label: r.label, description: r.description, permissions: r.permissions, isSystem: r.system, createdAt: now(), updatedAt: now() });
    }
  }
  permissionsFor(roleId: string): string[] {
    const r = this.t.roles.get(roleId);
    if (!r) return [];
    const perms: string[] = r.permissions ?? [];
    return perms.includes('*') ? ['*', ...ALL_PERMISSIONS] : perms;
  }
  exists(roleId: string) { return !!this.t.roles.get(roleId); }
}
