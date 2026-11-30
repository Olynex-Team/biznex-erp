'use client';

import React, { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { USER_ROLES, UserRole } from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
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
      toast.success(user.isActive ? 'User deactivated & sessions revoked' : 'User reactivated');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status update failed');
    }
  }

  return (
    <AppShell>
      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleCreate}
          className="h-fit rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-4"
        >
          <div className="mb-4 flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-teal-600" />
            <h2 className="text-sm font-bold text-slate-900">
              Create Staff Login
            </h2>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Full Name *
              </span>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g., Hasan Mahmud"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Login Email *
              </span>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@company.com"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Phone
              </span>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-700">
                Initial Password (min 8 chars) *
              </span>
              <input
                required
                type="password"
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-600 focus:outline-none"
              />
            </label>

            <label className="flex items-center gap-2 pt-1 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={isSuperAdmin}
                onChange={(e) => setIsSuperAdmin(e.target.checked)}
                className="h-4 w-4 accent-teal-600"
              />
              Grant Super Admin (Mother Dashboard + All Businesses)
            </label>

            {!isSuperAdmin && (
              <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Assign Business
                  </span>
                  <select
                    value={assignBusinessId}
                    onChange={(e) => setAssignBusinessId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="">Select business...</option>
                    {businesses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-700">
                    Role inside Business
                  </span>
                  <select
                    value={assignRole}
                    onChange={(e) => setAssignRole(e.target.value as UserRole)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {USER_ROLES.filter((r) => r !== 'SUPER_ADMIN').map((role) => (
                      <option key={role} value={role}>
                        {role.replace(/_/g, ' ')}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-slate-900 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting ? 'Creating...' : 'Create Staff Account'}
            </button>
          </div>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8">
          <h2 className="mb-1 text-base font-bold text-slate-900">
            Staff & Per-Business Role Matrix
          </h2>
          <p className="mb-4 text-xs text-slate-500">
            Each staff member has one login and sees only the businesses and permissions assigned here.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-semibold">User</th>
                  <th className="py-2 pr-3 font-semibold">Assigned Access</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 text-right font-semibold">Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 pr-3">
                      <p className="font-bold text-slate-900">{u.fullName}</p>
                      <p className="text-slate-500">{u.email}</p>
                    </td>
                    <td className="py-3 pr-3">
                      {u.isSuperAdmin ? (
                        <span className="rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                          SUPER ADMIN (All Businesses)
                        </span>
                      ) : u.memberships.length === 0 ? (
                        <span className="text-slate-400">No business assigned</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {u.memberships.map((m) => (
                            <span
                              key={m.id}
                              className="rounded bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800"
                            >
                              {m.business.name}: {m.role.replace(/_/g, ' ')}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                          u.isActive
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      <button
                        type="button"
                        onClick={() => toggleStatus(u)}
                        className="rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {u.isActive ? 'Suspend' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
