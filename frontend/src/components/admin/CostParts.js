import { useState } from 'react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import FormError from '../common/FormError';
import { Confirmation, Problems, errorText } from './CreditChange';

// One line of a list: a name, a figure on the right, details underneath. It stacks on a phone instead of becoming a wide table.
export const FieldRow = ({ title, right, warn, data, children }) => (
  <li data-row={data} className="flex flex-col gap-1 px-4 py-3">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <span className="min-w-0 break-words text-sm font-medium text-ink-900">{title}</span>
      <span className="text-sm font-semibold text-ink-900" data-figure>{right}</span>
    </div>
    {children && <p className="break-words text-xs text-gray-500">{children}</p>}
    {warn && <p data-warn className="text-xs font-medium text-danger-700">{warn}</p>}
  </li>
);

// A change that needs a reason and the password. `build()` returns { values } or { problems }; `send(body)` makes the request.
export default function CostDialog({ id, title, submit, state, build, send, onClose, onDone, done, children }) {
  const [problems, setProblems] = useState([]);
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const go = async (e) => {
    e.preventDefault();
    const built = build ? build() : { values: {} };
    setProblems(built.problems || []);
    if (built.problems) return;
    try { const result = await send({ ...built.values, reason, password }).unwrap(); onDone(done(result)); } catch { /* shown below */ }
  };
  return (
    <Modal isOpen onClose={onClose} title={title} size="xl">
      <form id={id} onSubmit={go} className="flex flex-col gap-4" noValidate>
        <Problems list={problems} />
        <FormError message={errorText(state.error)} />
        {children}
        <Confirmation reason={reason} setReason={setReason} password={password} setPassword={setPassword} />
        <Button type="submit" isLoading={state.isLoading} disabled={state.isLoading || reason.trim().length < 3 || !password}>{submit}</Button>
      </form>
    </Modal>
  );
}
