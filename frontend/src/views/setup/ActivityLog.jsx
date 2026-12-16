// Tenant admin: the activity log for their own organisation.

import { useCallback } from 'react';
import { useAuth } from '../../auth/AuthContext.jsx';
import { tenantApi } from '../../tenant/tenantApi.js';
import { AuditTable } from '../../admin/AuditTable.jsx';
import { Card } from '../../components/ui.jsx';

export function ActivityLog() {
  const { session } = useAuth();
  const load = useCallback((q) => tenantApi.listAudit(q), []);
  if (session.user.role !== 'TENANT_ADMIN') return <Card title="Activity log" sub="Only tenant admins can see the activity log. Ask your admin if you need it." />;
  return (
    <Card title="Activity log" sub={`Who changed what in ${session.tenant?.name || 'your organisation'}, and when. Select a row for the details.`}>
      <AuditTable load={load} />
    </Card>
  );
}
