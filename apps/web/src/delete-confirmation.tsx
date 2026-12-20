import { Trash2 } from "lucide-react";
import { useState } from "react";

type RecordVersion = { campaignId: string; id: string; updatedAt: string };

/** Never carry a confirmation across a different selection or an edit from another seat. */
export function useDeleteConfirmation(record?: RecordVersion) {
  const version = record?.updatedAt && JSON.stringify([record.campaignId, record.id, record.updatedAt]);
  const [pending, setPending] = useState<string>();
  if (pending && pending !== version) setPending(undefined);
  return {
    enabled: !!version,
    armed: !!pending && pending === version,
    request: () => setPending(version),
    cancel: () => setPending(undefined),
  };
}

export function DeleteAction({ confirmation, label = "Delete", keep, busy, onRequest, onConfirm }: {
  confirmation: ReturnType<typeof useDeleteConfirmation>;
  label?: string;
  keep: string;
  busy: boolean;
  onRequest?(): void;
  onConfirm(): void;
}) {
  const disabled = busy || !confirmation.enabled;
  if (!confirmation.armed) {
    return <button className="ghost-button" type="button" disabled={disabled} onClick={() => {
      onRequest?.();
      confirmation.request();
    }}><Trash2 size={14} aria-hidden="true" /> {label}</button>;
  }
  return <>
    <button className="ghost-button" type="button" disabled={busy} onClick={confirmation.cancel}>{keep}</button>
    <button className="danger-button" type="button" disabled={disabled} onClick={() => onConfirm()}>
      <Trash2 size={14} aria-hidden="true" /> Confirm delete
    </button>
  </>;
}
