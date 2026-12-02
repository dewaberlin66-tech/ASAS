import React from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';

interface OfflineBannerProps {
  pendingCount?: number;
  studentPendingCount?: number;
  isSyncing?: boolean;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({
  pendingCount = 0,
  studentPendingCount = 0,
  isSyncing = false,
}) => {
  const isOnline = useOnlineStatus();
  const totalPending = pendingCount + studentPendingCount;

  if (isOnline && totalPending === 0 && !isSyncing) {
    return null;
  }

  return (
    <div
      role="status"
      className={`border-b px-4 py-2 text-xs font-medium ${
        !isOnline
          ? 'border-amber-200 bg-amber-50 text-amber-900'
          : 'border-blue-200 bg-blue-50 text-blue-900'
      }`}
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {!isOnline ? (
            <>
              <CloudOff className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                Mode Offline — Soal &amp; jawaban siswa tetap tersimpan aman di perangkat
                (IndexedDB) dan otomatis tersinkron saat internet kembali aktif.
              </span>
            </>
          ) : (
            <>
              <RefreshCw
                className={`h-4 w-4 shrink-0 text-blue-700 ${isSyncing ? 'animate-spin' : ''}`}
              />
              <span>
                {isSyncing
                  ? 'Sedang menyinkronkan soal, jawaban siswa & data tersimpan ke server...'
                  : `${totalPending} data lokal (soal/jawaban) siap disinkronkan ke server.`}
              </span>
            </>
          )}
        </div>
        {totalPending > 0 && (
          <span className="tabular-nums font-semibold">
            {pendingCount > 0 && studentPendingCount > 0
              ? `${pendingCount} data guru · ${studentPendingCount} jawaban siswa`
              : pendingCount > 0
                ? `${pendingCount} data guru`
                : `${studentPendingCount} jawaban siswa`}
          </span>
        )}
      </div>
    </div>
  );
};
