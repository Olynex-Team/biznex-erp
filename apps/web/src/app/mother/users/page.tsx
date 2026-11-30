'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Download, Search, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { USER_ROLES, UserRole } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  AppSelect,
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  PageHeader,
  SlideOver,
  Switch,
  exportToCsv,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface StaffUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  isSuperAdmin: boolean;
  isActive: boolean;
  totpEnabled: boolean;
  memberships: Array<{
    id: string;
    businessId: string;
    role: UserRole;
    business: { id: string; name: string; invoicePrefix: string };
  }>;
}

interface BusinessOption {
  id: string;
  name: string;
}

export default function UsersManagementPage() {
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [businesses, setBusinesses] = useState<BusinessOption[]>([]);
  const [search, setSearch] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [assignBusinessId, setAssignBusinessId] = useState('');
  const [assignRole, setAssignRole] = useState<UserRole>('SALES_MODERATOR');
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    try {
      const [u, b] = await Promise.all([
        apiRequest<StaffUser[]>('/users'),
        apiRequest<BusinessOption[]>('/businesses'),
      ]);
      setUsers(u);
      setBusinesses(b);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load staff');
    }
  }

  useEffect(() => {
    load();
  }, []);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.memberships.some((m) => m.business.name.toLowerCase().includes(q)),
    );
  }, [users, search]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiRequest('/users', {
        method: 'POST',
        body: {
          fullName,
          email,
          phone: phone || undefined,
          password,
          isSuperAdmin,
          assignments:
            !isSuperAdmin && assignBusinessId
              ? [{ businessId: assignBusinessId, role: assignRole }]
              : [],
        },
      });
      toast.success('Staff account created');
      setFullName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setIsSuperAdmin(false);
      setDrawerOpen(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create staff');
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleStatus(user: StaffUser) {
    try {
      await apiRequest(`/users/${user.id}/status`, {
        method: 'PATCH',
        body: { isActive: !user.isActive },
      });
      toast.success(
        user.isActive
          ? 'User deactivated & sessions revoked'
          : 'User reactivated',
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed');
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          title="Staff & Per-Business Role Matrix"
          subtitle="Each staff member has one login and accesses only the businesses and permissions assigned here."
          badge={`${users.filter((u) => u.isActive).length} Active`}
          actions={
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  exportToCsv(
                    'biznex-staff-matrix.csv',
                    ['Name', 'Email', 'Phone', 'Super Admin', 'Status', 'Businesses'],
                    filteredUsers.map((u) => [
                      u.fullName,
                      u.email,
                      u.phone || '',
                      u.isSuperAdmin ? 'YES' : 'NO',
                      u.isActive ? 'ACTIVE' : 'SUSPENDED',
                      u.memberships
                        .map((m) => `${m.business.name}:${m.role}`)
                        .join('; '),
                    ]),
                  )
                }
              >
                <Download className="h-3.5 w-3.5" />
                <span>CSV</span>
              </Button>
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => setDrawerOpen(true)}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Add Staff Login</span>
              </Button>
            </>
          }
        />

        <Card>
          <CardContent className="pt-5">
            <div className="mb-4 max-w-sm">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by name, email, or business..."
                  className="pl-8"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted-foreground">
                  <tr>
                    <th className="py-3 pr-3 font-semibold">User</th>
                    <th className="py-3 pr-3 font-semibold">Assigned Access</th>
                    <th className="py-3 pr-3 font-semibold">Status</th>
                    <th className="py-3 text-right font-semibold">Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-muted/30">
                      <td className="py-3 pr-3">
                        <p className="font-bold text-foreground">{u.fullName}</p>
                        <p className="text-muted-foreground">{u.email}</p>
                      </td>
                      <td className="py-3 pr-3">
                        {u.isSuperAdmin ? (
                          <Badge>SUPER ADMIN (All Businesses)</Badge>
                        ) : u.memberships.length === 0 ? (
                          <span className="text-muted-foreground">
                            No business assigned
                          </span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {u.memberships.map((m) => (
                              <Badge key={m.id} variant="secondary">
                                {m.business.name}: {m.role.replace(/_/g, ' ')}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <Badge variant={u.isActive ? 'success' : 'destructive'}>
                          {u.isActive ? 'Active' : 'Suspended'}
                        </Badge>
                      </td>
                      <td className="py-3 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => toggleStatus(u)}
                        >
                          {u.isActive ? 'Suspend' : 'Activate'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>

      <SlideOver
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Create Staff Login"
        subtitle="Provision unified credentials with strict per-business role isolation."
        width="md"
      >
        <form onSubmit={handleCreate} className="space-y-4 text-sm">
          <div className="space-y-1.5">
            <Label>Full Name *</Label>
            <Input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g., Hasan Mahmud"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Login Email *</Label>
            <Input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@company.com"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Phone</Label>
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="017XXXXXXXX"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Initial Password (min 8 chars) *</Label>
            <Input
              required
              type="password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border bg-muted/40 p-3.5">
            <div>
              <p className="font-bold text-foreground">Grant Super Admin</p>
              <p className="text-xs text-muted-foreground">
                Mother Dashboard + All Businesses
              </p>
            </div>
            <Switch
              checked={isSuperAdmin}
              onCheckedChange={setIsSuperAdmin}
            />
          </div>

          {!isSuperAdmin && (
            <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-3.5">
              <div className="space-y-1.5">
                <Label>Assign Business</Label>
                <AppSelect
                  value={assignBusinessId}
                  onValueChange={setAssignBusinessId}
                  options={[
                    { value: '', label: 'Select business...' },
                    ...businesses.map((b) => ({
                      value: b.id,
                      label: b.name,
                    })),
                  ]}
                />
              </div>

              <div className="space-y-1.5">
                <Label>Role inside Business</Label>
                <AppSelect
                  value={assignRole}
                  onValueChange={(v) => setAssignRole(v as UserRole)}
                  options={USER_ROLES.filter((r) => r !== 'SUPER_ADMIN').map((role) => ({
                    value: role,
                    label: role.replace(/_/g, ' '),
                  }))}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDrawerOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="brand" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Staff Account'}
            </Button>
          </div>
        </form>
      </SlideOver>
    </AppShell>
  );
}
