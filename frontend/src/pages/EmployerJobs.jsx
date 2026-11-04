import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';
import EmployerNav from '../components/EmployerNav';
import Tooltip from '../components/Tooltip';
import CrossMemberModal from '../components/CrossMemberModal';
import { useAuth } from '../context/AuthContext';

const WORK_REQUIREMENTS = ['US Citizen', 'Green Card', 'H1B Sponsorship Available', 'Any'];
const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'C2C', 'W2'];

function BulletList({ text, className = '' }) {
  if (!text) return null;
  const lines = text.split('\n').filter(l => l.trim());
  if (!lines.length) return null;
  return (
    <ul className={`list-disc pl-4 space-y-0.5 ${className}`}>
      {lines.map((line, i) => <li key={i} className="text-sm text-gray-600">{line.trim()}</li>)}
    </ul>
  );
}

function ConfirmModal({ message, onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
      <div className="bg-white rounded-2xl p-6 shadow-xl max-w-sm w-full mx-4">
        <p className="text-gray-800 font-medium mb-1">Are you sure?</p>
        <p className="text-gray-500 text-sm mb-6">{message}</p>
        <div className="flex gap-3 justify-end">
          <button onClick={onCancel}
            className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50 transition">
            Cancel
          </button>
          <button onClick={onConfirm}
            className="px-4 py-2 text-sm bg-red-600 text-white rounded-lg hover:bg-red-700 transition">
            Delete permanently
          </button>
        </div>
      </div>
    </div>
  );
}

function JobForm({ initial, defaultIsPublic, onSubmit, onCancel, submitLabel }) {
  const [title, setTitle] = useState(initial?.title || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [location, setLocation] = useState(initial?.location || '');
  const [workRequirement, setWorkRequirement] = useState(initial?.work_requirement || '');
  const [employmentType, setEmploymentType] = useState(initial?.employment_type || '');
  const [salaryRange, setSalaryRange] = useState(initial?.salary_range || '');
  const [responsibilities, setResponsibilities] = useState(initial?.responsibilities || '');
  const [requirements, setRequirements] = useState(initial?.requirements || '');
  const [isPublic, setIsPublic] = useState(initial ? !!initial.is_public : defaultIsPublic !== false);
  const [expiresAt, setExpiresAt] = useState(initial?.expires_at ? initial.expires_at.slice(0, 10) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await onSubmit({ title, description, location, workRequirement, employmentType, salaryRange,
                       responsibilities, requirements, isPublic, expiresAt: expiresAt || null });
    } catch (err) {
      setError(err.response?.data?.error || 'Something went wrong');
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && <p className="text-sm text-red-500">{error}</p>}
      <input type="text" placeholder="Job title" required value={title}
        onChange={e => setTitle(e.target.value)}
        className="w-full border border-gray-300 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-teal-500" />
      <textarea rows={3} placeholder="About the role (brief summary)" value={description}
        onChange={e => setDescription(e.target.value)}
        className="w-full border border-gray-300 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-teal-500" />
      <div className="grid md:grid-cols-2 gap-4">
        <input type="text" placeholder="Location (e.g. Austin, TX or Remote)" value={location}
          onChange={e => setLocation(e.target.value)}
          className="border border-gray-300 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-teal-500" />
        <select value={employmentType} onChange={e => setEmploymentType(e.target.value)}
          className="border border-gray-300 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white">
          <option value="">Employment type...</option>
          {EMPLOYMENT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <select value={workRequirement} onChange={e => setWorkRequirement(e.target.value)}
          className="border border-gray-300 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-teal-500">
          <option value="">Work requirement...</option>
          {WORK_REQUIREMENTS.map(w => <option key={w} value={w}>{w}</option>)}
        </select>
        <input type="text" placeholder="Salary range (e.g. $80k–$120k or DOE)" value={salaryRange}
          onChange={e => setSalaryRange(e.target.value)}
          className="border border-gray-300 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-teal-500" />
      </div>
      <div>
        <label className="block text-sm text-gray-600 mb-1">Responsibilities <span className="text-gray-400">(one per line)</span></label>
        <textarea rows={4} placeholder="• Coordinate resource assignments&#10;• Monitor project budgets&#10;• Prepare weekly reports" value={responsibilities}
          onChange={e => setResponsibilities(e.target.value)}
          className="w-full border border-gray-300 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-teal-500" />
      </div>
      <div>
        <label className="block text-sm text-gray-600 mb-1">Requirements <span className="text-gray-400">(one per line)</span></label>
        <textarea rows={4} placeholder="• Bachelor's degree in related field&#10;• 3+ years of experience&#10;• Strong communication skills" value={requirements}
          onChange={e => setRequirements(e.target.value)}
          className="w-full border border-gray-300 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-teal-500" />
      </div>
      <div>
        <label className="block text-sm text-gray-600 mb-1">Posting expires</label>
        <input type="date" value={expiresAt} onChange={e => setExpiresAt(e.target.value)}
          className="border border-gray-300 rounded-lg px-4 py-3 focus:outline-none focus:ring-2 focus:ring-teal-500" />
        <p className="text-xs text-gray-400 mt-1">Optional — leave blank for no expiration. Expired postings are hidden from Open Roles automatically.</p>
      </div>
      <div>
        <div className="flex items-center gap-1.5 mb-1">
          <label className="text-sm text-gray-600">Visibility</label>
          <Tooltip text="Open to Public appears on the public Open Roles page and can be boosted with Flash. Vendor Only is hidden from the public — only your approved vendors can see it and submit candidates.">
            <span className="text-gray-400 cursor-default text-xs leading-none">ⓘ</span>
          </Tooltip>
        </div>
        <div className="flex bg-gray-100 rounded-lg p-1 max-w-xs">
          {[[true, 'Open to Public'], [false, 'Vendor Only']].map(([val, label]) => (
            <button key={label} type="button" onClick={() => setIsPublic(val)}
              className={`flex-1 py-2 rounded-md text-sm font-medium transition ${isPublic === val ? 'bg-white shadow text-teal-700' : 'text-gray-500'}`}>
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-gray-400 mt-1">
          {isPublic
            ? 'Shown on the public Open Roles page — anyone can apply.'
            : 'Hidden from Open Roles — only your approved vendors can see and submit candidates.'}
        </p>
      </div>
      <div className="flex gap-3">
        <button type="submit" disabled={saving}
          className="bg-teal-600 text-white px-6 py-2 rounded-lg font-medium hover:bg-teal-700 transition disabled:opacity-50">
          {saving ? 'Saving…' : submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="border border-gray-300 px-6 py-2 rounded-lg hover:bg-gray-50 transition">
          Cancel
        </button>
      </div>
    </form>
  );
}

function JobCard({ job, currentUserId, onUpdated, onDeleted }) {
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [crossModal, setCrossModal] = useState(null); // { action, label }

  const isExpired = job.expires_at && new Date(job.expires_at) < new Date();
  const isCrossMember = job.employer_id !== currentUserId;

  function withCrossCheck(label, action) {
    if (isCrossMember) {
      setCrossModal({ label, action });
    } else {
      action(null);
    }
  }

  async function togglePublic(note) {
    await api.patch(`/api/employer/jobs/${job.id}`, { isPublic: !job.is_public, note });
    onUpdated();
  }

  async function toggleStatus(note) {
    await api.patch(`/api/employer/jobs/${job.id}`, { status: job.status === 'active' ? 'closed' : 'active', note });
    onUpdated();
  }

  async function handleDelete(note) {
    await api.delete(`/api/employer/jobs/${job.id}`, { data: { note } });
    setConfirmingDelete(false);
    onDeleted();
  }

  async function requestFlash() {
    await api.post(`/api/employer/jobs/${job.id}/flash`);
    onUpdated();
  }

  if (editing) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-5 md:col-span-2">
        <h3 className="font-semibold mb-4">Edit Job Posting</h3>
        <JobForm
          initial={job}
          submitLabel="Save Changes"
          onSubmit={async data => {
            if (isCrossMember) {
              setCrossModal({ label: 'edit this job', action: async (note) => {
                await api.patch(`/api/employer/jobs/${job.id}`, { ...data, note });
                setEditing(false);
                onUpdated();
              }});
            } else {
              await api.patch(`/api/employer/jobs/${job.id}`, data);
              setEditing(false);
              onUpdated();
            }
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5">
      {crossModal && (
        <CrossMemberModal
          ownerName={job.created_by_name}
          actionLabel={crossModal.label}
          onConfirm={async (note) => { await crossModal.action(note); setCrossModal(null); }}
          onCancel={() => setCrossModal(null)}
        />
      )}
      {confirmingDelete && (
        <ConfirmModal
          message="This will permanently delete the job posting and all its applicants. This cannot be undone."
          onConfirm={() => withCrossCheck('delete this job', handleDelete)}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}

      <div className="flex justify-between items-start">
        <div>
          <div className="flex items-center gap-2">
            <div className="font-semibold text-gray-800">{job.title}</div>
            {job.flash_status === 'active' && (
              <span className="text-xs bg-orange-100 text-orange-700 px-2 py-0.5 rounded-full font-medium">🔥 Flash</span>
            )}
            {job.flash_status === 'pending_payment' && (
              <span className="text-xs bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded-full font-medium">Flash Pending</span>
            )}
          </div>
          <div className="text-xs text-gray-400 mt-0.5">
            {[job.location, job.work_requirement].filter(Boolean).join(' · ') || 'No location/requirement set'}
          </div>
          {job.expires_at && (
            <div className={`text-xs mt-0.5 ${isExpired ? 'text-red-500' : 'text-gray-400'}`}>
              {isExpired ? 'Expired' : 'Expires'} {new Date(job.expires_at).toLocaleDateString()}
            </div>
          )}
          {job.flash_status === 'active' && job.flash_expires_at && (
            <div className="text-xs text-orange-600 mt-0.5">
              Flash featured until {new Date(job.flash_expires_at).toLocaleDateString()}
            </div>
          )}
        </div>
        <span className={`text-xs px-2.5 py-1 rounded-full font-medium whitespace-nowrap ml-3 ${job.status === 'active' && !isExpired ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
          {isExpired ? 'Expired' : job.status === 'active' ? 'Active' : 'Closed'}
        </span>
      </div>

      <div className="flex flex-wrap gap-2 mt-2">
        {job.employment_type && (
          <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full font-medium">{job.employment_type}</span>
        )}
        {job.salary_range && (
          <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full font-medium">{job.salary_range}</span>
        )}
      </div>
      {job.description && <p className="text-sm text-gray-600 mt-2 line-clamp-2">{job.description}</p>}
      {job.responsibilities && (
        <div className="mt-2">
          <p className="text-xs font-medium text-gray-500 mb-1">Responsibilities</p>
          <BulletList text={job.responsibilities} />
        </div>
      )}
      {job.requirements && (
        <div className="mt-2">
          <p className="text-xs font-medium text-gray-500 mb-1">Requirements</p>
          <BulletList text={job.requirements} />
        </div>
      )}

      {job.flash_status === 'pending_payment' && (
        <p className="text-xs text-yellow-700 bg-yellow-50 rounded-lg px-3 py-2 mt-3">
          Flash request received — we'll follow up with payment instructions, then feature this on the home page for 7 days once confirmed.
        </p>
      )}

      {isCrossMember && job.created_by_name && (
        <div className="mt-2 text-xs text-teal-700">
          Posted by <span className="font-medium">{job.created_by_name}</span>
        </div>
      )}

      <div className="flex items-center justify-between mt-4 pt-4 border-t border-gray-100">
        <Link to={`/employer/jobs/${job.id}/applicants`} className="text-sm text-teal-600 hover:underline font-medium">
          {(() => {
            const direct = parseInt(job.applicant_count) || 0;
            const vendor = parseInt(job.vendor_submission_count) || 0;
            const total = direct + vendor;
            if (total === 0) return '0 candidates →';
            if (vendor === 0) return `${direct} applicant${direct !== 1 ? 's' : ''} →`;
            if (direct === 0) return `${vendor} vendor submission${vendor !== 1 ? 's' : ''} →`;
            return `${total} candidates (${direct} direct · ${vendor} via vendor) →`;
          })()}
        </Link>
        <div className="flex gap-3">
          <button onClick={() => setEditing(true)} className="text-xs text-gray-500 hover:text-teal-600 transition">
            Edit
          </button>
          <button onClick={() => withCrossCheck('toggle visibility', togglePublic)} className="text-xs text-gray-500 hover:text-teal-600 transition">
            {job.is_public ? '✓ Open to Public' : 'Vendor Only'}
          </button>
          {!job.flash_status && job.is_public && (
            <Tooltip text="Paid featured placement on the home page for 7 days. Payment is confirmed manually — we'll follow up after you request.">
              <button onClick={requestFlash}
                className="text-xs text-orange-600 hover:text-orange-800 transition">
                🔥 Make Flash Job
              </button>
            </Tooltip>
          )}
          <button onClick={() => withCrossCheck(`${job.status === 'active' ? 'close' : 'reopen'} this job`, toggleStatus)} className="text-xs text-gray-500 hover:text-gray-700 transition">
            {job.status === 'active' ? 'Close' : 'Reopen'}
          </button>
          <button onClick={() => setConfirmingDelete(true)} className="text-xs text-gray-500 hover:text-red-600 transition">
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

export default function EmployerJobs() {
  const { user } = useAuth();
  const [jobs, setJobs] = useState([]);
  const [showNew, setShowNew] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [defaultIsPublic, setDefaultIsPublic] = useState(true);
  const [owner, setOwner] = useState('all');
  const [showImport, setShowImport] = useState(false);
  const [importUrl, setImportUrl] = useState('');
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState('');
  const [foundJobs, setFoundJobs] = useState([]);
  const [selectedIdxs, setSelectedIdxs] = useState(new Set());
  const [bulkImporting, setBulkImporting] = useState(false);

  function load() {
    api.get(`/api/employer/jobs?owner=${owner}`).then(r => {
      setJobs(r.data);
      setLoaded(true);
    });
  }

  async function findJobs() {
    if (!importUrl.trim()) return;
    setImportLoading(true);
    setImportError('');
    setFoundJobs([]);
    setSelectedIdxs(new Set());
    try {
      const r = await api.post('/api/employer/jobs/import-from-careers', { careersUrl: importUrl.trim() });
      setFoundJobs(r.data.jobs);
      setSelectedIdxs(new Set(r.data.jobs.map((_, i) => i)));
    } catch (err) {
      setImportError(err.response?.data?.error || 'Failed to read that URL.');
    } finally {
      setImportLoading(false);
    }
  }

  async function importSelected() {
    const toImport = foundJobs.filter((_, i) => selectedIdxs.has(i));
    if (!toImport.length) return;
    setBulkImporting(true);
    try {
      await api.post('/api/employer/jobs/bulk-import', { jobs: toImport });
      setShowImport(false);
      setImportUrl('');
      setFoundJobs([]);
      setSelectedIdxs(new Set());
      load();
    } catch (err) {
      setImportError(err.response?.data?.error || 'Import failed.');
    } finally {
      setBulkImporting(false);
    }
  }

  function toggleSelectAll() {
    if (selectedIdxs.size === foundJobs.length) {
      setSelectedIdxs(new Set());
    } else {
      setSelectedIdxs(new Set(foundJobs.map((_, i) => i)));
    }
  }

  useEffect(() => {
    load();
  }, [owner]);

  useEffect(() => {
    api.get('/api/settings').then(r => setDefaultIsPublic(r.data.default_job_is_public !== false));
  }, []);

  return (
    <div className="min-h-screen bg-gray-50">
      <EmployerNav />

      <main className="max-w-4xl mx-auto px-8 py-10">
        <div className="flex justify-between items-center mb-8">
          <div>
            <Link to="/employer/dashboard" className="text-sm text-teal-600 hover:underline">← Candidate Pipeline</Link>
            <div className="flex items-center gap-3 mt-2">
              {jobs.length > 0 && jobs[0].logo_url && (
                <img src={jobs[0].logo_url} alt="" className="h-8 object-contain"
                  onError={e => { e.currentTarget.style.display = 'none'; }} />
              )}
              <h1 className="text-2xl font-bold">Job Postings</h1>
            </div>
            <p className="text-gray-500 text-sm mt-1">Post openings and review applicants.</p>
            <div className="flex gap-4 mt-2">
              <Link to="/employer/vendor-network" className="text-xs text-teal-600 hover:underline">Vendor Network →</Link>
              <Link to="/employer/vendor-jobs" className="text-xs text-teal-600 hover:underline">Vendor Jobs →</Link>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex bg-gray-100 rounded-lg p-1">
              {[['all', 'All Company'], ['mine', 'My Work']].map(([val, label]) => (
                <button key={val} onClick={() => setOwner(val)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${owner === val ? 'bg-white shadow text-teal-700' : 'text-gray-500 hover:text-gray-700'}`}>
                  {label}
                </button>
              ))}
            </div>
            {!showNew && !showImport && (
              <>
                <button onClick={() => setShowImport(true)}
                  className="border border-teal-600 text-teal-600 px-4 py-2 rounded-lg font-medium hover:bg-teal-50 transition text-sm">
                  ↓ Import from careers page
                </button>
                <button onClick={() => setShowNew(true)}
                  className="bg-teal-600 text-white px-5 py-2 rounded-lg font-medium hover:bg-teal-700 transition">
                  + Post a Job
                </button>
              </>
            )}
          </div>
        </div>

        {showImport && (
          <div className="bg-white rounded-2xl border border-gray-200 p-8 mb-8">
            <div className="flex justify-between items-start mb-5">
              <div>
                <h2 className="font-semibold">Import from careers page</h2>
                <p className="text-sm text-gray-400 mt-0.5">Paste your careers page URL and VM will extract all job listings automatically.</p>
              </div>
              <button onClick={() => { setShowImport(false); setFoundJobs([]); setImportError(''); }}
                className="text-gray-400 hover:text-gray-600 text-xl leading-none">×</button>
            </div>

            <div className="flex gap-3">
              <input type="url" placeholder="https://yourcompany.com/careers"
                value={importUrl} onChange={e => setImportUrl(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && findJobs()}
                className="flex-1 border border-gray-300 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500" />
              <button onClick={findJobs} disabled={importLoading || !importUrl.trim()}
                className="bg-teal-600 text-white px-5 py-2.5 rounded-lg font-medium hover:bg-teal-700 transition disabled:opacity-50 whitespace-nowrap text-sm">
                {importLoading ? 'Reading page…' : 'Find Jobs'}
              </button>
            </div>

            {importLoading && (
              <div className="mt-5 text-sm text-gray-400 space-y-1">
                <p>Fetching careers page and extracting job listings with AI…</p>
                <p className="text-xs">This may take 15–30 seconds if detail pages are followed.</p>
              </div>
            )}

            {importError && (
              <p className="mt-4 text-sm text-red-500">{importError}</p>
            )}

            {foundJobs.length > 0 && (
              <div className="mt-6">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-sm font-medium text-gray-700">{foundJobs.length} job{foundJobs.length !== 1 ? 's' : ''} found</p>
                  <button onClick={toggleSelectAll} className="text-xs text-teal-600 hover:underline">
                    {selectedIdxs.size === foundJobs.length ? 'Deselect all' : 'Select all'}
                  </button>
                </div>

                <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                  {foundJobs.map((job, i) => (
                    <label key={i} className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${selectedIdxs.has(i) ? 'border-teal-300 bg-teal-50' : 'border-gray-200 hover:border-gray-300'}`}>
                      <input type="checkbox" checked={selectedIdxs.has(i)}
                        onChange={() => {
                          const next = new Set(selectedIdxs);
                          next.has(i) ? next.delete(i) : next.add(i);
                          setSelectedIdxs(next);
                        }}
                        className="mt-0.5 accent-teal-600 flex-shrink-0" />
                      <div className="min-w-0">
                        <div className="font-medium text-sm text-gray-800">{job.title}</div>
                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                          {job.location && <span className="text-xs text-gray-500">📍 {job.location}</span>}
                          {job.employment_type && <span className="text-xs text-blue-600">{job.employment_type}</span>}
                          {job.salary_range && <span className="text-xs text-gray-500">💰 {job.salary_range}</span>}
                        </div>
                        {job.description && <p className="text-xs text-gray-400 mt-1 line-clamp-2">{job.description}</p>}
                        {(job.responsibilities || job.requirements) && (
                          <p className="text-xs text-teal-600 mt-1">✓ Full details extracted</p>
                        )}
                      </div>
                    </label>
                  ))}
                </div>

                <div className="flex items-center gap-4 mt-5 pt-4 border-t border-gray-100">
                  <button onClick={importSelected} disabled={bulkImporting || selectedIdxs.size === 0}
                    className="bg-teal-600 text-white px-6 py-2.5 rounded-lg font-medium hover:bg-teal-700 transition disabled:opacity-50">
                    {bulkImporting ? 'Importing…' : `Import ${selectedIdxs.size} selected job${selectedIdxs.size !== 1 ? 's' : ''}`}
                  </button>
                  <p className="text-xs text-gray-400">Imported jobs are set to Open to Public. You can edit visibility after.</p>
                </div>
              </div>
            )}

            {!importLoading && !importError && importUrl && foundJobs.length === 0 && (
              <p className="mt-4 text-sm text-gray-400">No jobs found. The site may render listings via JavaScript — try pasting individual job URLs instead.</p>
            )}
          </div>
        )}

        {showNew && (
          <div className="bg-white rounded-2xl border border-gray-200 p-8 mb-8">
            <h2 className="font-semibold mb-4">New Job Posting</h2>
            <JobForm
              submitLabel="Post Job"
              defaultIsPublic={defaultIsPublic}
              onSubmit={async data => {
                await api.post('/api/employer/jobs', data);
                setShowNew(false);
                load();
              }}
              onCancel={() => setShowNew(false)}
            />
          </div>
        )}

        {!loaded ? (
          <div className="text-center py-20 text-gray-400">Loading...</div>
        ) : jobs.length === 0 ? (
          <div className="text-center py-20 text-gray-400">
            <div className="text-5xl mb-4">📋</div>
            <p>{owner === 'mine' ? 'No job postings by you yet.' : 'No job postings yet.'}</p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4">
            {jobs.map(job => (
              <JobCard key={job.id} job={job} currentUserId={user?.id} onUpdated={load} onDeleted={load} />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
