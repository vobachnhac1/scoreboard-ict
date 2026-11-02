import React from "react";
import { cloudApi } from "../../../../common/cloudApi";

/**
 * Trạng thái sao lưu đám mây (qua máy chủ DigiSports) cho màn Đồng bộ & sao lưu.
 */
export function useCloudBackup() {
  const [status, setStatus] = React.useState(null);
  const [backups, setBackups] = React.useState([]);
  const [quota, setQuota] = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const [listError, setListError] = React.useState(null);
  const [busy, setBusy] = React.useState(null); // 'backup' | 'restore' | null

  const refresh = React.useCallback(async () => {
    setLoading(true);
    try {
      const st = await cloudApi.status().catch(() => null);
      setStatus(st);
      if (st?.connected) {
        try {
          const res = await cloudApi.listBackups();
          setBackups(res?.items || []);
          setQuota(res?.quota || st.quota || null);
          setListError(null);
        } catch (e) {
          setListError(e.message);
          setQuota(st.quota || null);
        }
      } else {
        setBackups([]);
        setQuota(st?.quota || null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  const backupNow = React.useCallback(
    async (label) => {
      setBusy("backup");
      try {
        const res = await cloudApi.createBackup(label);
        await refresh();
        return res;
      } finally {
        setBusy(null);
      }
    },
    [refresh]
  );

  const restore = React.useCallback(async (id) => {
    setBusy("restore");
    try {
      return await cloudApi.restoreBackup(id);
    } finally {
      setBusy(null);
    }
  }, []);

  const latest = backups.reduce(
    (acc, b) => (!acc || new Date(b.createdAt) > new Date(acc.createdAt) ? b : acc),
    null
  );

  return { status, backups, quota, loading, listError, busy, latest, refresh, backupNow, restore };
}
