import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Save, Pencil, RotateCcw } from 'lucide-react';
import api, { errMsg } from '../../lib/api';
import { Badge, Button, Card, Field, Input, PageHeader, Select, Table, useToast } from '../../components/ui';

const ROLES = ['Admin', 'Doctor', 'Reception'];
const blank = { UserName: '', FullName: '', Password: '', Role: 'Reception', IsActive: true };

export default function UserMaster() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [staff, setStaff] = useState(null); // Staff Registration: [{ Name, EmpType }], null while loading
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const load = () => api.get('/users').then((r) => setRows(r.data));
  useEffect(() => {
    load();
    api.get('/employees').then((r) => setStaff(r.data)).catch((e) => { setStaff([]); toast(errMsg(e), 'error'); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  // Full Name comes from Staff Registration: doctors for Doctor, reception staff for Reception. Staff
  // have no Admin type, so an Admin can be anyone on the staff.
  const staffNames = (role) => [...new Set((staff || []).filter((s) => role === 'Admin' || s.EmpType === role).map((s) => s.Name))];
  // A user saved earlier with a name that is not in Staff Registration keeps it as a choice.
  const savedUser = f.UserId ? rows.find((r) => r.UserId === f.UserId) : null;
  const namesFor = (role) => {
    const names = staffNames(role);
    const old = savedUser?.Role === role ? savedUser.FullName : null;
    return old && !names.includes(old) ? [old, ...names] : names;
  };
  const names = namesFor(f.Role);
  // New user: the chosen Full Name is also filled in as the User Name (it can still be changed after).
  // Editing leaves the User Name alone, so nobody's sign-in name changes by accident.
  const withName = (FullName) => {
    if (f.UserId) return { FullName };
    const filled = f.UserName === (f.FullName || ''); // clearing the name also clears what it filled in
    return { FullName, UserName: FullName || (filled ? '' : f.UserName) };
  };
  // Changing the role drops a name that does not belong to the new role.
  const setRole = (e) => {
    const Role = e.target.value;
    setF({ ...f, Role, ...(namesFor(Role).includes(f.FullName) ? {} : withName('')) });
  };

  const save = async () => {
    setBusy(true);
    try { await api.post('/users', f); toast(f.UserId ? 'User updated' : 'User created'); setF(blank); load(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };

  return (
    <div className="w-full">
      <PageHeader title="User Accounts" subtitle="Admin users see every screen. Other users see only the screens given in Access Permissions." />
      <Card title={f.UserId ? `Edit ${f.UserName}` : 'New User'}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Role"><Select value={f.Role} onChange={setRole}>{ROLES.map((r) => <option key={r}>{r}</option>)}</Select></Field>
          <div>
            <Field label="Full Name">
              <Select value={f.FullName || ''} onChange={(e) => setF({ ...f, ...withName(e.target.value) })} disabled={!staff}>
                <option value="">{staff ? '— Select —' : 'Loading…'}</option>
                {names.map((n) => <option key={n}>{n}</option>)}
              </Select>
            </Field>
            {staff && !names.length && (
              <p className="mt-0.5 text-11 text-ink-500">
                No {f.Role === 'Admin' ? '' : `${f.Role} `}staff yet. Add them in <Link to="/registration/employee" className="font-semibold text-brand-700 underline">Staff Registration</Link>.
              </p>
            )}
          </div>
          <Field label="User Name" required><Input value={f.UserName} onChange={set('UserName')} autoComplete="off" /></Field>
          <Field label="Password" required={!f.UserId} hint={f.UserId ? 'Leave blank to keep the current password' : ''}>
            <Input type="password" value={f.Password || ''} onChange={set('Password')} autoComplete="new-password" />
          </Field>
          <Field label="Active">
            <label className="flex h-[38px] items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-brand-600" checked={!!f.IsActive} onChange={(e) => setF({ ...f, IsActive: e.target.checked })} /> Active
            </label>
          </Field>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          {f.UserId && <Button variant="secondary" icon={RotateCcw} onClick={() => setF(blank)}>Cancel</Button>}
          <Button icon={Save} loading={busy} onClick={save}>Save</Button>
        </div>
      </Card>
      <div className="mt-5">
        <Table keyField="UserId" rows={rows} columns={[
          { label: 'User Name', key: 'UserName' },
          { label: 'Full Name', key: 'FullName' },
          { label: 'Role', render: (r) => <Badge color={r.Role === 'Admin' ? 'teal' : 'slate'}>{r.Role}</Badge> },
          { label: 'Active', render: (r) => (r.IsActive ? <Badge color="green">Active</Badge> : <Badge color="red">Inactive</Badge>) },
          { label: '', className: 'text-right', render: (r) => <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setF({ ...r, Password: '' })} /> },
        ]} />
      </div>
    </div>
  );
}
