import { useEffect, useState } from 'react';
import api, { errMsg } from '../lib/api';
import { useToast } from './ui';
import CreatableSelect from './CreatableSelect';

// Referral drop-down for patient registration: the clinic's own list (AssessmentOption, Field 'referral'),
// with Add new / Edit / Delete inside the list. The patient keeps the chosen text, so renaming or deleting
// an entry later never changes saved patients.
export default function ReferralSelect({ value, onChange }) {
  const toast = useToast();
  const [list, setList] = useState([]);
  useEffect(() => {
    api.get('/assessment-options').then((r) => setList(r.data.filter((o) => o.Field === 'referral'))).catch((e) => toast(errMsg(e), 'error'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = value || '';
  const options = list.map((o) => ({ value: o.Label, label: o.Label, custom: true, id: o.OptionId }));
  if (cur && !options.some((o) => o.value === cur)) options.unshift({ value: cur, label: cur });

  return (
    <CreatableSelect aria-label="Referral" value={cur} options={options} placeholder="Type or pick…" allowClear
      onChange={(v) => onChange(v)}
      onAdd={async (t) => {
        try {
          const { data } = await api.post('/assessment-options', { Field: 'referral', Label: t });
          setList((l) => (l.some((o) => o.OptionId === data.OptionId) ? l : [...l, data]));
          onChange(data.Label);
          toast(`Added "${data.Label}" to Referral`);
        } catch (e) { throw new Error(errMsg(e)); }
      }}
      onEdit={async (o, t) => {
        try {
          const { data } = await api.put(`/assessment-options/${o.id}`, { Label: t });
          setList((l) => l.map((x) => (x.OptionId === o.id ? data : x)));
          if (cur === o.label) onChange(data.Label);
        } catch (e) { throw new Error(errMsg(e)); }
      }}
      onDelete={async (o) => {
        if (!window.confirm(`Remove "${o.label}" from the Referral list?`)) return;
        try {
          await api.delete(`/assessment-options/${o.id}`);
          setList((l) => l.filter((x) => x.OptionId !== o.id));
          if (cur === o.label) onChange('');
        } catch (e) { toast(errMsg(e), 'error'); }
      }} />
  );
}
