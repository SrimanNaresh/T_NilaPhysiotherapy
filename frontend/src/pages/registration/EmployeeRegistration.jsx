import { useEffect, useState } from 'react';
import { Save, Pencil, Trash2, RotateCcw } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { Badge, Button, Card, Field, Input, PageHeader, Select, Table, Textarea, useToast } from '../../components/ui';

const blank = { Name: '', MobileNo: '', EmpType: 'Reception', Address: '' };

export default function EmployeeRegistration() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const load = () => api.get('/employees').then((r) => setRows(r.data));
  useEffect(() => { load(); }, []);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    setBusy(true);
    try { await api.post('/employees', f); toast(f.EmployeeId ? 'Employee updated' : 'Employee registered'); setF(blank); load(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const edit = (r) => setF({ ...blank, EmployeeId: r.EmployeeId, Name: r.Name, MobileNo: r.MobileNo, EmpType: r.EmpType, Address: r.Address });
  const del = async (r) => {
    if (!confirm(`Remove ${r.Name}?`)) return;
    await api.delete(`/employees/${r.EmployeeId}`); load();
  };

  return (
    <div className="w-full">
      <PageHeader title="Staff Registration" subtitle="Reception staff and doctors." />
      <Card title={f.EmployeeId ? `Edit ${f.Name}` : 'New Employee'}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Name" required><Input value={f.Name} onChange={set('Name')} /></Field>
          <Field label="Mobile No"><Input inputMode="numeric" maxLength={10} value={f.MobileNo || ''} onChange={(e) => setF({ ...f, MobileNo: e.target.value.replace(/\D/g, '') })} /></Field>
          <Field label="Type" required><Select value={f.EmpType} onChange={set('EmpType')}><option>Reception</option><option>Doctor</option></Select></Field>
          <Field label="Address" className="sm:col-span-full"><Textarea rows={2} value={f.Address || ''} onChange={set('Address')} /></Field>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          {f.EmployeeId && <Button variant="secondary" icon={RotateCcw} onClick={() => setF(blank)}>Cancel</Button>}
          <Button icon={Save} loading={busy} onClick={save}>Save</Button>
        </div>
      </Card>
      <div className="mt-5">
        <Table keyField="EmployeeId" rows={rows} columns={[
          { label: 'Name', key: 'Name' },
          { label: 'Mobile No', key: 'MobileNo' },
          { label: 'Type', render: (r) => <Badge color={r.EmpType === 'Doctor' ? 'teal' : 'slate'}>{r.EmpType}</Badge> },
          { label: '', className: 'text-right', render: (r) => (
            <div className="flex justify-end gap-1">
              <Button size="sm" variant="ghost" icon={Pencil} onClick={() => edit(r)} />
              <Button size="sm" variant="ghost" icon={Trash2} onClick={() => del(r)} />
            </div>) },
        ]} />
      </div>
    </div>
  );
}
