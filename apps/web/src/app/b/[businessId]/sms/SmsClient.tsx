'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { KeyRound, MessageSquare, RefreshCw, Send } from 'lucide-react';
import { toast } from 'sonner';
import {
  BusinessOperationalSettings,
  DEFAULT_OPERATIONAL_SETTINGS,
  parseOperationalSettings,
} from '@biznex/shared';
import { AppShell } from '@/components/AppShell';
import {
  Badge,
  Button,
  EmptyState,
  Input,
  Label,
  PageHeader,
  StatusBadge,
  Switch,
  Textarea,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface SmsLogRow {
  id: string;
  recipientPhone: string;
  eventType: string;
  message: string;
  provider: string;
  status: 'SENT' | 'SIMULATED' | 'FAILED';
  providerResponse?: string | null;
  createdAt: string;
}

export function SmsClient({ businessId }: { businessId: string }) {
  const [settings, setSettings] = useState<BusinessOperationalSettings>(
    DEFAULT_OPERATIONAL_SETTINGS,
  );
  const [hasSmsCreds, setHasSmsCreds] = useState(false);
  const [logs, setLogs] = useState<SmsLogRow[]>([]);
  const [savingRules, setSavingRules] = useState(false);

  // Manual SMS state
  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState('');
  const [sending, setSending] = useState(false);

  async function load() {
    try {
      const [biz, logRows] = await Promise.all([
        apiRequest<{
          operationalSettings?: BusinessOperationalSettings;
          integrationCredentials: Array<{ provider: string; isActive: boolean }>;
        }>(`/businesses/${businessId}`),
        apiRequest<SmsLogRow[]>(`/businesses/${businessId}/notifications/sms-logs`),
      ]);
      setSettings(parseOperationalSettings(biz.operationalSettings));
      setHasSmsCreds(
        biz.integrationCredentials.some(
          (c) => c.provider === 'SMS_GATEWAY' && c.isActive,
        ),
      );
      setLogs(logRows);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load SMS automation');
    }
  }

  useEffect(() => {
    load();
  }, [businessId]);

  async function saveSmsRules(e: React.FormEvent) {
    e.preventDefault();
    setSavingRules(true);
    try {
      await apiRequest(`/businesses/${businessId}/operational-settings`, {
        method: 'PATCH',
        body: { smsRules: settings.smsRules },
      });
      toast.success('SMS automation triggers & templates saved');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save SMS rules');
    } finally {
      setSavingRules(false);
    }
  }

  async function handleSendManualSms(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    try {
      const log = await apiRequest<SmsLogRow>(
        `/businesses/${businessId}/notifications/sms/send`,
        {
          method: 'POST',
          body: { phone: testPhone, message: testMessage, eventType: 'MANUAL' },
        },
      );
      toast.success(`SMS status: ${log.status}`);
      setTestMessage('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'SMS send failed');
    } finally {
      setSending(false);
    }
  }

  return (
    <AppShell activeBusinessId={businessId}>
      <div className="space-y-5">
        <PageHeader
          title="SMS Automation & BulkSMSBD Logs"
          subtitle="Automated customer SMS alerts on Order Placed, Confirmed, Dispatched & Delivered"
          actions={
            <>
              <Button asChild variant="outline">
                <Link href={`/b/${businessId}?tab=integrations`}>
                  <KeyRound className="h-4 w-4 text-teal-600" />
                  {hasSmsCreds ? 'SMS Gateway Connected' : 'Configure BulkSMSBD Keys'}
                </Link>
              </Button>
              <Button type="button" variant="outline" onClick={load}>
                <RefreshCw className="h-4 w-4" /> Refresh Logs
              </Button>
            </>
          }
        />

        {!hasSmsCreds && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/35 dark:text-amber-200">
            BulkSMSBD credentials are not saved in this business&apos;s Vault yet — SMS
            triggers will log as <strong>SIMULATED</strong> until you save{' '}
            <code>SMS_GATEWAY</code> credentials in{' '}
            <Link
              href={`/b/${businessId}?tab=integrations`}
              className="font-bold underline"
            >
              Vault &amp; Websites
            </Link>
            .
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-3">
          {/* Automation Triggers & Templates */}
          <form
            onSubmit={saveSmsRules}
            className="space-y-4 rounded-xl border border-border bg-card p-6 shadow-xs lg:col-span-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-foreground">
                  Lifecycle SMS Triggers
                </h2>
                <p className="text-sm text-muted-foreground">
                  Variables: {'{name}'}, {'{orderNumber}'}, {'{total}'}, {'{trackingUrl}'},{' '}
                  {'{businessName}'}
                </p>
              </div>
              <Button type="submit" variant="brand" disabled={savingRules}>
                {savingRules ? 'Saving...' : 'Save SMS Rules'}
              </Button>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  {
                    flag: 'onOrderPlaced',
                    tplKey: 'placed',
                    title: '1. On Order Placed',
                  },
                  {
                    flag: 'onOrderConfirmed',
                    tplKey: 'confirmed',
                    title: '2. On Order Confirmed',
                  },
                  {
                    flag: 'onOrderDispatched',
                    tplKey: 'dispatched',
                    title: '3. On Dispatched (With Tracking Link)',
                  },
                  {
                    flag: 'onOrderDelivered',
                    tplKey: 'delivered',
                    title: '4. On Delivered (Thank You)',
                  },
                ] as const
              ).map((item) => (
                <div
                  key={item.flag}
                  className="space-y-2.5 rounded-xl border border-border bg-muted/35 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-foreground">{item.title}</span>
                    <Switch
                      checked={settings.smsRules[item.flag]}
                      onCheckedChange={(v) =>
                        setSettings((prev) => ({
                          ...prev,
                          smsRules: {
                            ...prev.smsRules,
                            [item.flag]: Boolean(v),
                          },
                        }))
                      }
                    />
                  </div>
                  <Textarea
                    rows={2}
                    value={settings.smsRules.templates[item.tplKey]}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        smsRules: {
                          ...prev.smsRules,
                          templates: {
                            ...prev.smsRules.templates,
                            [item.tplKey]: e.target.value,
                          },
                        },
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          </form>

          {/* Manual / Test SMS Box */}
          <form
            onSubmit={handleSendManualSms}
            className="space-y-4 rounded-xl border border-border bg-card p-6 shadow-xs"
          >
            <h2 className="text-base font-bold text-foreground">
              Send Manual / Test SMS
            </h2>
            <div className="space-y-1.5">
              <Label>Recipient Phone *</Label>
              <Input
                required
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="017XXXXXXXX"
                className="font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <Label>SMS Message *</Label>
              <Textarea
                required
                rows={4}
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                placeholder="Write a test or customer follow-up SMS..."
              />
            </div>
            <Button type="submit" variant="brand" disabled={sending} className="w-full">
              <Send className="h-4 w-4" />
              {sending ? 'Sending...' : 'Send SMS'}
            </Button>
          </form>
        </div>

        {/* SMS Logs Table */}
        <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-xs">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/60 text-sm uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-semibold">Timestamp</th>
                <th className="px-3.5 py-3 font-semibold">Phone</th>
                <th className="px-3.5 py-3 font-semibold">Event</th>
                <th className="px-3.5 py-3 font-semibold">Message</th>
                <th className="px-4 py-3 font-semibold">Status &amp; Response</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6">
                    <EmptyState
                      icon={MessageSquare}
                      title="No SMS activity recorded yet"
                      description="Enable triggers above or send a manual test SMS."
                    />
                  </td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3 text-sm text-muted-foreground">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="px-3.5 py-3 font-mono font-bold text-foreground">
                      {l.recipientPhone}
                    </td>
                    <td className="px-3.5 py-3">
                      <Badge variant="outline">{l.eventType}</Badge>
                    </td>
                    <td className="max-w-md px-3.5 py-3 text-foreground">{l.message}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={l.status} />
                      {l.providerResponse && (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {l.providerResponse}
                        </p>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
