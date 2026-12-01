'use client';

import React, { useEffect, useState } from 'react';
import { Ban, ShieldAlert } from 'lucide-react';
import { ORDER_CANCEL_REASONS } from '@biznex/shared';
import { Button, Checkbox, Label, Modal, Textarea } from '@/components/ui';

export interface CancelOrderTarget {
  orderId: string;
  businessId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
}

interface CancelOrderModalProps {
  target: CancelOrderTarget | null;
  onClose: () => void;
  onConfirmCancel: (payload: {
    target: CancelOrderTarget;
    cancelReasonCode: string;
    cancelReasonNote: string;
    addToBlacklist: boolean;
  }) => Promise<void>;
}

export function CancelOrderModal({
  target,
  onClose,
  onConfirmCancel,
}: CancelOrderModalProps) {
  const [selectedCode, setSelectedCode] = useState<string>('NO_ANSWER');
  const [note, setNote] = useState('');
  const [addToBlacklist, setAddToBlacklist] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (target) {
      setSelectedCode('NO_ANSWER');
      setNote('');
      setAddToBlacklist(false);
    }
  }, [target]);

  const selectedReason = ORDER_CANCEL_REASONS.find((r) => r.code === selectedCode);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!target) return;
    setSubmitting(true);
    try {
      await onConfirmCancel({
        target,
        cancelReasonCode: selectedCode,
        cancelReasonNote: note.trim(),
        addToBlacklist,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open={Boolean(target)}
      onClose={onClose}
      title={target ? `Cancel ${target.orderNumber}` : 'Cancel Order'}
      subtitle={
        target
          ? `${target.customerName} (${target.customerPhone}) — structured cancel reason`
          : ''
      }
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-sm">
        <div>
          <Label className="mb-2 block font-semibold">
            Quick Cancellation Reason (কারণ নির্বাচন করুন)
          </Label>
          <div className="grid gap-2 sm:grid-cols-2">
            {ORDER_CANCEL_REASONS.map((reason) => {
              const active = selectedCode === reason.code;
              return (
                <Button
                  key={reason.code}
                  type="button"
                  variant={active ? 'destructive' : 'outline'}
                  onClick={() => {
                    setSelectedCode(reason.code);
                    if (reason.isFraudSignal) {
                      setAddToBlacklist(true);
                    }
                  }}
                  className={`h-auto flex-col items-start gap-0.5 px-3 py-2.5 text-left ${
                    active ? '' : 'hover:border-rose-400'
                  }`}
                >
                  <span className="text-sm font-bold leading-snug">
                    {reason.labelBn}
                  </span>
                  <span
                    className={`text-sm leading-snug ${
                      active ? 'text-rose-100' : 'text-muted-foreground'
                    }`}
                  >
                    {reason.labelEn}
                  </span>
                </Button>
              );
            })}
          </div>
        </div>

        <div>
          <Label className="mb-1.5 block">Moderator Note (Optional)</Label>
          <Textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g., Called 3 times, customer said busy until next month..."
            className="text-sm"
          />
        </div>

        <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-rose-200 bg-rose-50/70 p-3 text-sm dark:border-rose-900 dark:bg-rose-950/30">
          <Checkbox
            checked={addToBlacklist}
            onCheckedChange={(v) => setAddToBlacklist(Boolean(v))}
          />
          <span className="flex items-center gap-1.5 font-medium text-rose-900 dark:text-rose-200">
            <ShieldAlert className="h-4 w-4 text-rose-600" />
            Also block {target?.customerPhone} in Business Fraud Blacklist
            {selectedReason?.isFraudSignal ? ' (Recommended for Fake Orders)' : ''}
          </span>
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Keep Order
          </Button>
          <Button type="submit" variant="destructive" disabled={submitting}>
            <Ban className="h-4 w-4" />
            {submitting ? 'Cancelling...' : 'Confirm Cancellation'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
