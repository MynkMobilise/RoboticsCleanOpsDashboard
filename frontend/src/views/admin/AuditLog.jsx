// Super admin: the audit log of every change on the platform, newest first.

import { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../../admin/adminApi.js';
import { usePage } from '../../admin/AdminLayout.jsx';
import { AuditTable } from '../../admin/AuditTable.jsx';
import { Card } from '../../components/ui.jsx';

export function AuditLog() {
  usePage('Audit log', 'Who changed what, and when, across every tenant');
  const [tenants, setTenants] = useState([]);
  useEffect(() => { adminApi.tenantOptions().then((d) => setTenants(d.tenants), () => {}); }, []);
  const load = useCallback((q) => adminApi.listAudit(q), []);
  return (
    <Card title="Activity" sub="Every change to tenants, users, robots, sites and contracts is recorded here and cannot be edited. Select a row for the details.">
      <AuditTable load={load} tenants={tenants} />
    </Card>
  );
}
