'use client';

import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, PlusCircle, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import {
  AppSelect,
  Button,
  Input,
  Label,
  Modal,
  Tabs,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { apiRequest } from '@/lib/api';

interface CashBoxModalProps {
  businessId: string;
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  defaultAction?: 'OWNER_DEPOSIT' | 'OWNER_WITHDRAWAL' | 'TRANSFER';
}

const LIQUID_ACCOUNTS = [
  { value: '1000', label: 'Cash in Hand (ক্যাশ)' },
  { value: '1010', label: 'Bank Account (ব্যাংক)' },
  { value: '1020', label: 'bKash / Nagad / MFS' },
];

export function CashBoxModal({
  businessId,
  open,
  onClose,
  onSuccess,
  defaultAction = 'OWNER_DEPOSIT',
}: CashBoxModalProps) {
  const [action, setAction] = useState<'OWNER_DEPOSIT' | 'OWNER_WITHDRAWAL' | 'TRANSFER'>(
    defaultAction,
  );
  const [amountBdt, setAmountBdt] = useState('');
  const [accountCode, setAccountCode] = useState('1000');
  const [fromAccountCode, setFromAccountCode] = useState('1000');
  const [toAccountCode, setToAccountCode] = useState('1010');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setAction(defaultAction);
    }
  }, [open, defaultAction]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const num = Number(amountBdt || 0);
    if (num <= 0) {
      toast.error('Enter an amount greater than ৳0');
      return;
    }
    if (action === 'TRANSFER' && fromAccountCode === toAccountCode) {
      toast.error('Choose two different accounts for transfer.');
      return;
    }

    setSaving(true);
    try {
      await apiRequest(`/businesses/${businessId}/ledger/cash-box`, {
        method: 'POST',
        body: {
          action,
          amountBdt: num,
          ...(action === 'TRANSFER'
            ? { fromAccountCode, toAccountCode }
            : { accountCode }),
          note: note.trim() || undefined,
        },
      });
      toast.success(
        action === 'OWNER_DEPOSIT'
          ? `Added ৳${num.toLocaleString()} to your business Cash/Bank Box!`
          : action === 'OWNER_WITHDRAWAL'
            ? `Recorded ৳${num.toLocaleString()} owner withdrawal.`
            : `Transferred ৳${num.toLocaleString()} cleanly.`,
      );
      setAmountBdt('');
      setNote('');
      onClose();
      onSuccess?.();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cash Box update failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cash & Bank Box (ক্যাশ ও ব্যাংক বক্স)"
      subtitle="Add starting cash/bank balance, withdraw money, or transfer between Cash, Bank & bKash — double-entry accounting posts automatically."
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-sm">
        <Tabs
          value={action}
          onValueChange={(v) =>
            setAction(v as 'OWNER_DEPOSIT' | 'OWNER_WITHDRAWAL' | 'TRANSFER')
          }
        >
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="OWNER_DEPOSIT">
              <PlusCircle className="mr-1 h-3.5 w-3.5" /> Add Money
            </TabsTrigger>
            <TabsTrigger value="OWNER_WITHDRAWAL">
              <Wallet className="mr-1 h-3.5 w-3.5" /> Withdraw
            </TabsTrigger>
            <TabsTrigger value="TRANSFER">
              <ArrowRightLeft className="mr-1 h-3.5 w-3.5" /> Transfer
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div>
          <Label className="mb-1.5 block">Amount (৳) *</Label>
          <Input
            type="number"
            step="0.01"
            min={0.01}
            required
            placeholder="e.g. 100000"
            value={amountBdt}
            onChange={(e) => setAmountBdt(e.target.value)}
            className="font-mono text-base font-bold"
          />
        </div>

        {action === 'TRANSFER' ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label className="mb-1.5 block">From Account</Label>
              <AppSelect
                value={fromAccountCode}
                onValueChange={setFromAccountCode}
                options={LIQUID_ACCOUNTS}
              />
            </div>
            <div>
              <Label className="mb-1.5 block">To Account</Label>
              <AppSelect
                value={toAccountCode}
                onValueChange={setToAccountCode}
                options={LIQUID_ACCOUNTS}
              />
            </div>
          </div>
        ) : (
          <div>
            <Label className="mb-1.5 block">
              {action === 'OWNER_DEPOSIT'
                ? 'Where are you adding this money?'
                : 'Which account are you withdrawing from?'}
            </Label>
            <AppSelect
              value={accountCode}
              onValueChange={setAccountCode}
              options={LIQUID_ACCOUNTS}
            />
          </div>
        )}

        <div>
          <Label className="mb-1.5 block">Short Note (Optional)</Label>
          <Input
            placeholder={
              action === 'OWNER_DEPOSIT'
                ? 'e.g. Opening cash balance / Owner investment'
                : action === 'OWNER_WITHDRAWAL'
                  ? 'e.g. Personal owner withdrawal'
                  : 'e.g. Deposited shop cash into bank'
            }
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="brand" disabled={saving}>
            {saving
              ? 'Saving...'
              : action === 'OWNER_DEPOSIT'
                ? 'Add Money to Cash Box'
                : action === 'OWNER_WITHDRAWAL'
                  ? 'Record Withdrawal'
                  : 'Complete Transfer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
