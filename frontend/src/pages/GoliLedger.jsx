import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';

const CATEGORIES = {
  income: ['Subscription Revenue', 'One-time Payment', 'Consulting', 'Flash Job Fee', 'Other Income'],
  expense: ['Infrastructure', 'Software / SaaS', 'Payroll', 'Marketing', 'Legal / Compliance', 'Office', 'Tax', 'Other Expense'],
};

const EMPTY_FORM = {
  type: 'income',
  category: '',
  description: '',
  amount: '',
  entry_date: new Date().toISOString().slice(0, 10),
  notes: '',
  spent_by: '',
};

function fmt(n) {
  return Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export default function GoliLedger() {
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState({ total_income: 0, total_expenses: 0 });
  const [filterType, setFilterType] = useState('');
  const [filterYear, setFilterYear] = useState('');
  const [filterSpentBy, setFilterSpentBy] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);

  function load() {
    const params = {};
    if (filterType) params.type = filterType;
    if (filterYear) params.year = filterYear;
    if (filterSpentBy) params.spent_by = filterSpentBy;
    api.get('/api/ledger', { params }).then(r => setEntries(r.data));
    api.get('/api/ledger/summary', { params: filterYear ? { year: filterYear } : {} }).then(r => setSummary(r.data));
  }

  useEffect(() => { load(); }, [filterType, filterYear, filterSpentBy]);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setError('');
    setShowForm(true);
  }

  function openEdit(entry) {
    setEditing(entry.id);
    setForm({
      type: entry.type,
      category: entry.category,
      description: entry.description,
      amount: entry.amount,
      entry_date: entry.entry_date.slice(0, 10),
      notes: entry.notes || '',
      spent_by: entry.spent_by || '',
    });
    setError('');
    setShowForm(true);
  }

  async function save() {
    setError('');
    if (!form.category || !form.description || !form.amount || !form.entry_date) {
      setError('Please fill in all required fields.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/api/ledger/${editing}`, form);
      } else {
        await api.post('/api/ledger', form);
      }
      setShowForm(false);
      load();
    } catch (e) {
      setError(e.response?.data?.error || 'Failed to save.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    await api.delete(`/api/ledger/${deleteTarget}`);
    setDeleteTarget(null);
    load();
  }

  const net = Number(summary.total_income) - Number(summary.total_expenses);

  const years = [...new Set(entries.map(e => e.entry_date?.slice(0, 4)))].sort().reverse();
  const spentByOptions = [...new Set(entries.filter(e => e.spent_by).map(e => e.spent_by))].sort();

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <Link to="/admin" className="text-sm text-indigo-600 hover:underline mb-1 block">← Admin</Link>
            <h1 className="text-2xl font-bold text-gray-900">GOLI-LLC Ledger</h1>
          </div>
          <button
            onClick={openAdd}
            className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700"
          >
            + Add Entry
          </button>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-3 gap-4 mb-6">
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <div className="text-xs text-gray-500 uppercase tracking-wide mb-1">Total Income</div>
            <div className="text-xl font-bold text-green-600">{fmt(summary.total_income)}</div>
          </div>
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <div className="text-xs text-gray-500 uppercase tracking-wide mb-1">Total Expenses</div>
            <div className="text-xl font-bold text-red-500">{fmt(summary.total_expenses)}</div>
          </div>
          <div className="bg-white rounded-lg border border-gray-200 p-4">
            <div className="text-xs text-gray-500 uppercase tracking-wide mb-1">Net</div>
            <div className={`text-xl font-bold ${net >= 0 ? 'text-indigo-600' : 'text-red-600'}`}>{fmt(net)}</div>
          </div>
        </div>

        {/* Filters */}
        <div className="flex gap-3 mb-4 flex-wrap">
          <select
            value={filterType}
            onChange={e => setFilterType(e.target.value)}
            className="border border-gray-300 rounded-md px-3 py-1.5 text-sm"
          >
            <option value="">All types</option>
            <option value="income">Income</option>
            <option value="expense">Expense</option>
          </select>
          <select
            value={filterYear}
            onChange={e => setFilterYear(e.target.value)}
            className="border border-gray-300 rounded-md px-3 py-1.5 text-sm"
          >
            <option value="">All years</option>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          {spentByOptions.length > 0 && (
            <select
              value={filterSpentBy}
              onChange={e => setFilterSpentBy(e.target.value)}
              className="border border-gray-300 rounded-md px-3 py-1.5 text-sm"
            >
              <option value="">All people</option>
              {spentByOptions.map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          )}
        </div>

        {/* Table */}
        <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
          {entries.length === 0 ? (
            <div className="text-center text-gray-400 py-16 text-sm">No entries yet. Click "+ Add Entry" to get started.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 border-b border-gray-200">
                <tr>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Date</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Type</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Category</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Description</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Spent By</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Amount</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {entries.map(e => (
                  <tr key={e.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-gray-600 whitespace-nowrap">{e.entry_date?.slice(0, 10)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                        e.type === 'income' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'
                      }`}>
                        {e.type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-gray-600">{e.category}</td>
                    <td className="px-4 py-3 text-gray-800">
                      <div>{e.description}</div>
                      {e.notes && <div className="text-xs text-gray-400 mt-0.5">{e.notes}</div>}
                    </td>
                    <td className="px-4 py-3 text-gray-600 text-sm">
                      {e.spent_by ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-purple-100 text-purple-700">{e.spent_by}</span>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>
                    <td className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                      e.type === 'income' ? 'text-green-600' : 'text-red-500'
                    }`}>
                      {e.type === 'expense' ? '−' : '+'}{fmt(e.amount)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button onClick={() => openEdit(e)} className="text-indigo-500 hover:text-indigo-700 mr-3 text-xs">Edit</button>
                      <button onClick={() => setDeleteTarget(e.id)} className="text-red-400 hover:text-red-600 text-xs">Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Add/Edit modal */}
      {showForm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6">
            <h2 className="text-lg font-semibold mb-4">{editing ? 'Edit Entry' : 'New Entry'}</h2>

            <div className="space-y-3">
              {/* Type */}
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Type *</label>
                <div className="flex gap-2">
                  {['income', 'expense'].map(t => (
                    <button
                      key={t}
                      onClick={() => setForm(f => ({ ...f, type: t, category: '' }))}
                      className={`flex-1 py-2 rounded-md text-sm font-medium border transition ${
                        form.type === t
                          ? t === 'income' ? 'bg-green-50 border-green-400 text-green-700' : 'bg-red-50 border-red-400 text-red-600'
                          : 'border-gray-300 text-gray-500 hover:border-gray-400'
                      }`}
                    >
                      {t.charAt(0).toUpperCase() + t.slice(1)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Category */}
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Category *</label>
                <select
                  value={form.category}
                  onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                >
                  <option value="">Select a category</option>
                  {CATEGORIES[form.type].map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Description *</label>
                <input
                  type="text"
                  value={form.description}
                  onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                  placeholder="e.g. Acme Corp monthly subscription"
                />
              </div>

              {/* Amount + Date */}
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Amount (USD) *</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.amount}
                    onChange={e => setForm(f => ({ ...f, amount: e.target.value }))}
                    className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                    placeholder="0.00"
                  />
                </div>
                <div className="flex-1">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Date *</label>
                  <input
                    type="date"
                    value={form.entry_date}
                    onChange={e => setForm(f => ({ ...f, entry_date: e.target.value }))}
                    className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Spent By — expenses only */}
              {form.type === 'expense' && (
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Spent By</label>
                  <input
                    type="text"
                    value={form.spent_by}
                    onChange={e => setForm(f => ({ ...f, spent_by: e.target.value }))}
                    className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm"
                    placeholder="e.g. Olini, Lavan"
                    list="spent-by-list"
                  />
                  <datalist id="spent-by-list">
                    {spentByOptions.map(p => <option key={p} value={p} />)}
                  </datalist>
                </div>
              )}

              {/* Notes */}
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  className="w-full border border-gray-300 rounded-md px-3 py-2 text-sm resize-none"
                  placeholder="Optional"
                />
              </div>

              {error && <p className="text-red-500 text-xs">{error}</p>}
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setShowForm(false)} className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800">Cancel</button>
              <button
                onClick={save}
                disabled={saving}
                className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirm */}
      {deleteTarget && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl p-6 max-w-sm w-full">
            <h2 className="text-base font-semibold mb-2">Delete entry?</h2>
            <p className="text-sm text-gray-500 mb-4">This cannot be undone.</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeleteTarget(null)} className="px-4 py-2 text-sm text-gray-600">Cancel</button>
              <button onClick={confirmDelete} className="bg-red-500 text-white px-4 py-2 rounded-lg text-sm hover:bg-red-600">Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
