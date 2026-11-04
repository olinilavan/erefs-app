const express = require('express');
const multer = require('multer');
const db = require('../db');
const auth = require('../middleware/auth');
const { sendEmployerContactRequest, sendVendorLinkRequest, sendVendorLinkApproved, sendVendorLinkDeclined, sendVendorLinkRevoked, sendVendorSubmissionNotification, sendVendorJobAlert } = require('../services/email');
const { matchCandidatesToJob } = require('../services/matching');
const { parseResumeFile } = require('../services/resumeParser');

const { getCompanyMemberIds, getUserCompanyId, logActivity } = require('../utils/company');
const log = require('../utils/logger');

const router = express.Router();

const ALLOWED_RESUME_EXTENSIONS = ['pdf', 'doc', 'docx'];
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
  fileFilter(req, file, cb) {
    const ext = (file.originalname.split('.').pop() || '').toLowerCase();
    if (!ALLOWED_RESUME_EXTENSIONS.includes(ext)) {
      return cb(new Error('Only .pdf, .doc, and .docx resumes are accepted'));
    }
    cb(null, true);
  },
});

// GET /api/employer/candidates?archived=true|false&owner=all|mine
router.get('/candidates', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const archived = req.query.archived === 'true';
  const memberIds = req.query.owner === 'mine' ? [req.user.id] : await getCompanyMemberIds(req.user.id);
  const result = await db.query(
    `SELECT rr.*,
       u.name AS created_by_name,
       COUNT(DISTINCT rf.id) AS total_referrers,
       COUNT(DISTINCT rf.id) FILTER (WHERE rf.submitted_at IS NOT NULL) AS completed_referrers
     FROM referral_requests rr
     LEFT JOIN referrers rf ON rf.referral_request_id = rr.id
     LEFT JOIN users u ON u.id = rr.requester_id
     WHERE rr.requester_id = ANY($1::uuid[]) AND rr.archived_at IS ${archived ? 'NOT NULL' : 'NULL'}
     GROUP BY rr.id, u.name
     ORDER BY ${archived ? 'rr.archived_at' : 'rr.created_at'} DESC`,
    [memberIds]
  );
  res.json(result.rows);
});

// PATCH /api/employer/candidates/:id/archive
router.patch('/candidates/:id/archive', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const result = await db.query(
    `UPDATE referral_requests SET archived_at = NOW()
     WHERE id = $1 AND requester_id = $2 AND archived_at IS NULL RETURNING id`,
    [req.params.id, req.user.id]
  );
  if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
  res.json({ success: true });
});

// PATCH /api/employer/candidates/:id/unarchive
router.patch('/candidates/:id/unarchive', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const result = await db.query(
    `UPDATE referral_requests SET archived_at = NULL
     WHERE id = $1 AND requester_id = $2 AND archived_at IS NOT NULL RETURNING id`,
    [req.params.id, req.user.id]
  );
  if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
  res.json({ success: true });
});

// DELETE /api/employer/candidates/:id — only allowed if archived
router.delete('/candidates/:id', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const result = await db.query(
    `DELETE FROM referral_requests
     WHERE id = $1 AND requester_id = $2 AND archived_at IS NOT NULL RETURNING id`,
    [req.params.id, req.user.id]
  );
  if (!result.rows.length) return res.status(400).json({ error: 'Only archived candidates can be deleted' });
  res.json({ success: true });
});

// GET /api/employer/jobs — company job postings, with applicant counts
router.get('/jobs', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const memberIds = req.query.owner === 'mine' ? [req.user.id] : await getCompanyMemberIds(req.user.id);
  const result = await db.query(
    `SELECT j.*,
       COUNT(DISTINCT ja.id) AS applicant_count,
       COUNT(DISTINCT vs.id) AS vendor_submission_count,
       u.name AS created_by_name,
       m.name AS last_modified_by_name,
       co.logo_url
     FROM jobs j
     LEFT JOIN job_applications ja ON ja.job_id = j.id
     LEFT JOIN vendor_submissions vs ON vs.job_id = j.id
     LEFT JOIN users u ON u.id = j.employer_id
     LEFT JOIN users m ON m.id = j.last_modified_by
     LEFT JOIN companies co ON co.id = u.company_id
     WHERE j.employer_id = ANY($1::uuid[])
     GROUP BY j.id, u.name, m.name, co.logo_url
     ORDER BY j.created_at DESC`,
    [memberIds]
  );
  res.json(result.rows);
});

// POST /api/employer/jobs
router.post('/jobs', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const { title, description, location, workRequirement, isPublic, expiresAt,
          employmentType, salaryRange, responsibilities, requirements } = req.body;
  if (!title) return res.status(400).json({ error: 'Title is required' });
  const result = await db.query(
    `INSERT INTO jobs (employer_id, title, description, location, work_requirement, is_public, expires_at,
                       employment_type, salary_range, responsibilities, requirements)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
    [req.user.id, title, description || null, location || null, workRequirement || null, !!isPublic, expiresAt || null,
     employmentType || null, salaryRange || null, responsibilities || null, requirements || null]
  );
  const job = result.rows[0];

  log.info('job.created', { jobId: job.id, employerId: req.user.id, title: job.title, isPublic: job.is_public });

  // Alert approved vendors when a vendor-only job is posted
  if (!job.is_public) {
    db.query(
      `SELECT u.id, u.name, u.email, u.company
       FROM employer_vendor_links l
       JOIN users u ON u.id = l.vendor_employer_id
       WHERE l.buyer_employer_id = $1 AND l.status = 'approved' AND u.vendor_job_alerts = true`,
      [req.user.id]
    ).then(({ rows }) => {
      const buyer = { name: req.user.name, company: req.user.company };
      rows.forEach(vendor =>
        sendVendorJobAlert(vendor, buyer, job).catch(err => log.error('job.vendor_alert_failed', { jobId: job.id, vendorId: vendor.id, error: err.message }))
      );
    }).catch(err => log.error('job.vendor_alert_query_failed', { jobId: job.id, error: err.message }));
  }

  res.json(job);
});

// POST /api/employer/jobs/import-from-careers — scrape employer's careers page and return extracted jobs for preview
router.post('/jobs/import-from-careers', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const { careersUrl } = req.body;
  if (!careersUrl) return res.status(400).json({ error: 'careersUrl is required' });
  try {
    const { scrapeCareersSite } = require('../services/careersScraper');
    const jobs = await scrapeCareersSite(careersUrl);
    log.info('careers.scraped', { employerId: req.user.id, url: careersUrl, found: jobs.length });
    res.json({ jobs });
  } catch (err) {
    if (err.message === 'URL not allowed') return res.status(400).json({ error: 'That URL is not allowed.' });
    if (err.message?.includes('HTTP 4') || err.name === 'AbortError') {
      return res.status(400).json({ error: 'Could not fetch that URL — the page may require JavaScript or block server requests.' });
    }
    log.error('careers.scrape_failed', { url: careersUrl, error: err.message });
    res.status(500).json({ error: 'Failed to read careers page. The site may require JavaScript to render.' });
  }
});

// POST /api/employer/jobs/bulk-import — create multiple jobs from careers page import
router.post('/jobs/bulk-import', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const { jobs } = req.body;
  if (!Array.isArray(jobs) || !jobs.length) return res.status(400).json({ error: 'jobs array required' });

  const created = [];
  for (const job of jobs.slice(0, 20)) {
    if (!job.title) continue;
    const r = await db.query(
      `INSERT INTO jobs (employer_id, title, description, location, employment_type, salary_range, responsibilities, requirements, is_public, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,'active') RETURNING *`,
      [req.user.id, job.title, job.description || null, job.location || null,
       job.employment_type || null, job.salary_range || null, job.responsibilities || null, job.requirements || null]
    );
    created.push(r.rows[0]);
  }
  log.info('jobs.bulk_imported', { employerId: req.user.id, count: created.length });
  res.json({ imported: created.length, jobs: created });
});

// PATCH /api/employer/jobs/:id
router.patch('/jobs/:id', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const { title, description, location, workRequirement, isPublic, status, expiresAt, note,
          employmentType, salaryRange, responsibilities, requirements } = req.body;
  const memberIds = await getCompanyMemberIds(req.user.id);
  const existing = await db.query('SELECT employer_id, title FROM jobs WHERE id = $1 AND employer_id = ANY($2::uuid[])', [req.params.id, memberIds]);
  if (!existing.rows.length) return res.status(404).json({ error: 'Not found' });
  const job = existing.rows[0];

  const result = await db.query(
    `UPDATE jobs
     SET title = COALESCE($1, title),
         description = COALESCE($2, description),
         location = COALESCE($3, location),
         work_requirement = COALESCE($4, work_requirement),
         is_public = COALESCE($5, is_public),
         status = COALESCE($6, status),
         expires_at = COALESCE($7, expires_at),
         employment_type = COALESCE($8, employment_type),
         salary_range = COALESCE($9, salary_range),
         responsibilities = COALESCE($10, responsibilities),
         requirements = COALESCE($11, requirements),
         last_modified_by = $12
     WHERE id = $13
     RETURNING *`,
    [title, description, location, workRequirement, isPublic, status, expiresAt,
     employmentType, salaryRange, responsibilities, requirements,
     req.user.id, req.params.id]
  );

  const companyId = await getUserCompanyId(req.user.id);
  await logActivity(db, {
    companyId, actorId: req.user.id,
    targetUserId: job.employer_id !== req.user.id ? job.employer_id : null,
    action: 'updated_job', entityType: 'job',
    entityId: req.params.id, entityName: result.rows[0].title, note,
  });

  res.json(result.rows[0]);
});

// DELETE /api/employer/jobs/:id
router.delete('/jobs/:id', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const { note } = req.body || {};
  const memberIds = await getCompanyMemberIds(req.user.id);
  const existing = await db.query('SELECT employer_id, title FROM jobs WHERE id = $1 AND employer_id = ANY($2::uuid[])', [req.params.id, memberIds]);
  if (!existing.rows.length) return res.status(404).json({ error: 'Not found' });
  const job = existing.rows[0];

  await db.query('DELETE FROM jobs WHERE id = $1', [req.params.id]);

  const companyId = await getUserCompanyId(req.user.id);
  await logActivity(db, {
    companyId, actorId: req.user.id,
    targetUserId: job.employer_id !== req.user.id ? job.employer_id : null,
    action: 'deleted_job', entityType: 'job',
    entityId: req.params.id, entityName: job.title, note,
  });

  res.json({ success: true });
});

// POST /api/employer/jobs/:id/flash — request paid featured home-page placement.
// Payment is manual for now: this just flags the request; an admin confirms payment
// externally and activates it from the admin queue. Flash implies public — a
// Vendor Only posting going Flash is switched back to Open to Public.
router.post('/jobs/:id/flash', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const result = await db.query(
    `UPDATE jobs SET flash_status = 'pending_payment', flash_requested_at = NOW(), is_public = true
     WHERE id = $1 AND employer_id = $2 AND (flash_status IS NULL OR flash_status != 'active')
     RETURNING *`,
    [req.params.id, req.user.id]
  );
  if (!result.rows.length) return res.status(400).json({ error: 'Not found, or already an active Flash Job' });
  log.info('job.flash_requested', { jobId: req.params.id, employerId: req.user.id });
  res.json(result.rows[0]);
});

// GET /api/employer/activity — company activity feed + per-member summary
router.get('/activity', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const companyId = await getUserCompanyId(req.user.id);
  if (!companyId) return res.json({ feed: [], summary: [] });

  const days = Math.min(90, parseInt(req.query.days) || 30);
  const actorFilter = req.query.actor || null;

  const [feedRes, summaryRes] = await Promise.all([
    db.query(`
      SELECT al.*,
        a.name AS actor_name,
        t.name AS target_user_name
      FROM activity_log al
      JOIN users a ON a.id = al.actor_id
      LEFT JOIN users t ON t.id = al.target_user_id
      WHERE al.company_id = $1
        AND al.created_at >= NOW() - ($2::int * INTERVAL '1 day')
        ${actorFilter ? 'AND al.actor_id = $3' : ''}
      ORDER BY al.created_at DESC LIMIT 100
    `, actorFilter ? [companyId, days, actorFilter] : [companyId, days]),

    db.query(`
      SELECT u.id, u.name,
        COUNT(*) FILTER (WHERE al.entity_type = 'bg_check')         AS bg_checks,
        COUNT(*) FILTER (WHERE al.entity_type = 'job')              AS jobs,
        COUNT(*) FILTER (WHERE al.entity_type = 'workforce_resource') AS resources,
        COUNT(*) AS total_actions
      FROM users u
      LEFT JOIN activity_log al ON al.actor_id = u.id AND al.company_id = $1
        AND al.created_at >= NOW() - ($2::int * INTERVAL '1 day')
      WHERE u.company_id = $1
      GROUP BY u.id, u.name
      ORDER BY total_actions DESC
    `, [companyId, days]),
  ]);

  res.json({ feed: feedRes.rows, summary: summaryRes.rows });
});

// GET /api/employer/jobs/:id/applicants
router.get('/jobs/:id/applicants', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const memberIds = await getCompanyMemberIds(req.user.id);
  const jobCheck = await db.query(
    `SELECT j.id, j.title, co.logo_url
     FROM jobs j
     JOIN users u ON u.id = j.employer_id
     LEFT JOIN companies co ON co.id = u.company_id
     WHERE j.id = $1 AND j.employer_id = ANY($2::uuid[])`,
    [req.params.id, memberIds]
  );
  if (!jobCheck.rows.length) return res.status(404).json({ error: 'Not found' });

  const result = await db.query(
    `SELECT id, applicant_name, applicant_email, resume_url, resume_text, message, created_at,
            fit_score, fit_rationale, fit_evaluated_at
     FROM job_applications WHERE job_id = $1 ORDER BY created_at DESC`,
    [req.params.id]
  );

  const vendorResult = await db.query(
    `SELECT vs.id, vs.candidate_name, vs.candidate_email, vs.candidate_phone, vs.resume_text,
            vs.cover_note, vs.status, vs.created_at, vs.fit_score, vs.fit_rationale, vs.fit_evaluated_at,
            u.company AS vendor_company, u.name AS vendor_name
     FROM vendor_submissions vs JOIN users u ON u.id = vs.vendor_employer_id
     WHERE vs.job_id = $1 ORDER BY vs.fit_score DESC NULLS LAST, vs.created_at DESC`,
    [req.params.id]
  );

  res.json({ job: jobCheck.rows[0], applicants: result.rows, vendorSubmissions: vendorResult.rows });
});

// PATCH /api/employer/jobs/:id/vendor-submissions/:submissionId — review status
router.patch('/jobs/:id/vendor-submissions/:submissionId', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const { status } = req.body;
  const VALID_STATUSES = ['submitted', 'reviewed', 'shortlisted', 'rejected', 'hired'];
  if (!VALID_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });

  const result = await db.query(
    `UPDATE vendor_submissions vs SET status = $1, reviewed_at = NOW()
     FROM jobs j
     WHERE vs.id = $2 AND vs.job_id = $3 AND vs.job_id = j.id AND j.employer_id = $4
     RETURNING vs.*`,
    [status, req.params.submissionId, req.params.id, req.user.id]
  );
  if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
  res.json(result.rows[0]);
});

// POST /api/employer/jobs/:id/match-candidates — on-demand only, never automatic.
// Scores both direct applicants (job_applications) and vendor submissions against the job.
router.post('/jobs/:id/match-candidates', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const memberIds = await getCompanyMemberIds(req.user.id);
  const jobCheck = await db.query(`SELECT * FROM jobs WHERE id = $1 AND employer_id = ANY($2::uuid[])`, [req.params.id, memberIds]);
  if (!jobCheck.rows.length) return res.status(404).json({ error: 'Not found' });
  const job = jobCheck.rows[0];

  const [applicantsResult, vendorResult] = await Promise.all([
    db.query(`SELECT id, resume_text, message FROM job_applications WHERE job_id = $1`, [req.params.id]),
    db.query(`SELECT id, resume_text, cover_note AS message FROM vendor_submissions WHERE job_id = $1`, [req.params.id]),
  ]);

  const allCandidates = [...applicantsResult.rows, ...vendorResult.rows];
  if (!allCandidates.length) return res.status(400).json({ error: 'No candidates to match yet' });

  let matches;
  try {
    matches = await matchCandidatesToJob(job, allCandidates);
  } catch (err) {
    log.error('match_candidates.failed', { jobId: req.params.id, error: err.message });
    return res.status(502).json({ error: 'AI matching failed — please try again' });
  }

  const appIds = new Set(applicantsResult.rows.map(r => r.id));
  for (const m of matches) {
    const rationale = [m.rationale, ...(m.concerns?.length ? [`Concerns: ${m.concerns.join(', ')}`] : [])].join(' ');
    if (appIds.has(m.id)) {
      await db.query(
        `UPDATE job_applications SET fit_score = $1, fit_rationale = $2, fit_evaluated_at = NOW() WHERE id = $3 AND job_id = $4`,
        [m.fitScore, rationale, m.id, req.params.id]
      );
    } else {
      await db.query(
        `UPDATE vendor_submissions SET fit_score = $1, fit_rationale = $2, fit_evaluated_at = NOW() WHERE id = $3 AND job_id = $4`,
        [m.fitScore, rationale, m.id, req.params.id]
      );
    }
  }

  const [finalApplicants, finalVendorSubmissions] = await Promise.all([
    db.query(
      `SELECT id, applicant_name, applicant_email, resume_url, resume_text, message, created_at,
              fit_score, fit_rationale, fit_evaluated_at
       FROM job_applications WHERE job_id = $1 ORDER BY fit_score DESC NULLS LAST`,
      [req.params.id]
    ),
    db.query(
      `SELECT vs.id, vs.candidate_name, vs.candidate_email, vs.candidate_phone, vs.resume_text,
              vs.cover_note, vs.status, vs.created_at, vs.fit_score, vs.fit_rationale, vs.fit_evaluated_at,
              u.company AS vendor_company, u.name AS vendor_name
       FROM vendor_submissions vs JOIN users u ON u.id = vs.vendor_employer_id
       WHERE vs.job_id = $1 ORDER BY vs.fit_score DESC NULLS LAST`,
      [req.params.id]
    ),
  ]);
  res.json({ job, applicants: finalApplicants.rows, vendorSubmissions: finalVendorSubmissions.rows });
});

const TALENT_PAGE_SIZE = 20;

// GET /api/employer/talent?page=1 — anonymized, paginated directory of jobseekers open to employer contact
router.get('/talent', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const offset = (page - 1) * TALENT_PAGE_SIZE;

  const result = await db.query(
    `SELECT u.vm_id, u.headline, u.years_experience, u.location, u.availability,
       EXISTS (
         SELECT 1 FROM reports rep
         JOIN referrers rf ON rf.id = rep.referrer_id
         JOIN referral_requests rr ON rr.id = rf.referral_request_id
         WHERE rr.requester_id = u.id
       ) AS reference_complete,
       EXISTS (
         SELECT 1 FROM contact_requests cr WHERE cr.employer_id = $1 AND cr.jobseeker_id = u.id
       ) AS already_contacted,
       COUNT(*) OVER() AS total_count
     FROM users u
     WHERE u.role = 'jobseeker' AND u.publicly_discoverable = true AND u.allow_employer_contact = true
       AND u.headline IS NOT NULL AND u.headline != ''
     ORDER BY u.created_at DESC
     LIMIT $2 OFFSET $3`,
    [req.user.id, TALENT_PAGE_SIZE, offset]
  );

  const totalCount = result.rows[0]?.total_count ? parseInt(result.rows[0].total_count) : 0;
  const candidates = result.rows.map(({ total_count, ...rest }) => rest);

  res.json({
    candidates,
    page,
    totalPages: Math.max(1, Math.ceil(totalCount / TALENT_PAGE_SIZE)),
    totalCount,
  });
});

// POST /api/employer/talent/:vmId/contact — brokered outreach (employer's contact info emailed to jobseeker)
// Keyed by VM ID (the only identifier ever shown publicly), not the internal user id.
router.post('/talent/:vmId/contact', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const { phone, message } = req.body;
  if (!phone) return res.status(400).json({ error: 'Phone number is required' });

  const jobseekerResult = await db.query(
    `SELECT id, name, email FROM users WHERE vm_id = $1 AND role = 'jobseeker' AND allow_employer_contact = true`,
    [req.params.vmId]
  );
  if (!jobseekerResult.rows.length) return res.status(404).json({ error: 'Not found' });
  const jobseeker = jobseekerResult.rows[0];

  const employerResult = await db.query(`SELECT name, email, company FROM users WHERE id = $1`, [req.user.id]);
  const employer = employerResult.rows[0];

  try {
    await db.query(
      `INSERT INTO contact_requests (employer_id, jobseeker_id, employer_name, employer_email, employer_phone, message)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [req.user.id, jobseeker.id, employer.name, employer.email, phone, message || null]
    );
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'You have already reached out to this candidate' });
    throw err;
  }

  await sendEmployerContactRequest(jobseeker, employer, phone, message);
  res.json({ success: true });
});

// ── Vendor links — employer-to-employer, no separate vendor role ───────────
// "Vendor" is purely a relationship direction: any employer can request to
// become another employer's vendor. The buyer (job-posting company) approves
// or declines. Links are direct only — no transitive chaining.

// GET /api/employer/vendors/directory — other employer companies + my outgoing link status with each
// One row per company (deduped via DISTINCT ON company_id); company admin is the representative.
// Excludes the caller's own company members. Link status covers any member of the buyer company.
router.get('/vendors/directory', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const result = await db.query(
    `SELECT DISTINCT ON (COALESCE(u.company_id::text, u.id::text))
            u.id, u.name, u.company,
            u.vendor_specializations, u.vendor_states, u.vendor_bio, u.vendor_website, u.vendor_placement_volume,
            (
              SELECT l2.status
              FROM employer_vendor_links l2
              JOIN users m ON m.id = l2.buyer_employer_id
              WHERE l2.vendor_employer_id = $1
                AND (
                  m.id = u.id
                  OR (u.company_id IS NOT NULL AND m.company_id = u.company_id)
                )
              ORDER BY l2.requested_at DESC
              LIMIT 1
            ) AS link_status
     FROM users u
     WHERE u.role = 'employer'
       AND u.id != $1
       AND (
         u.company_id IS NULL
         OR u.company_id NOT IN (
           SELECT company_id FROM users WHERE id = $1 AND company_id IS NOT NULL
         )
       )
       AND (u.is_active IS NULL OR u.is_active = true)
     ORDER BY COALESCE(u.company_id::text, u.id::text),
              u.is_company_admin DESC NULLS LAST,
              u.name`,
    [req.user.id]
  );
  res.json(result.rows);
});

// POST /api/employer/vendors/request — I want to become buyerEmployerId's vendor
router.post('/vendors/request', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const { buyerEmployerId, specializations, states, bio, website, placementVolume } = req.body;
  if (!buyerEmployerId) return res.status(400).json({ error: 'buyerEmployerId is required' });
  if (buyerEmployerId === req.user.id) return res.status(400).json({ error: 'You cannot link to yourself' });

  const buyerCheck = await db.query(`SELECT id FROM users WHERE id = $1 AND role = 'employer'`, [buyerEmployerId]);
  if (!buyerCheck.rows.length) return res.status(404).json({ error: 'Employer not found' });

  // Block if any member of the vendor's company already has an active/pending link with this buyer company
  const memberIds = await getCompanyMemberIds(req.user.id);
  const buyerMemberIds = await getCompanyMemberIds(buyerEmployerId);
  const dupCheck = await db.query(
    `SELECT id, status FROM employer_vendor_links
     WHERE vendor_employer_id = ANY($1::uuid[])
       AND buyer_employer_id  = ANY($2::uuid[])
       AND status NOT IN ('declined', 'revoked')
     LIMIT 1`,
    [memberIds, buyerMemberIds]
  );
  if (dupCheck.rows.length) {
    const existing = dupCheck.rows[0];
    const msg = existing.status === 'approved'
      ? 'Your company is already an approved vendor for this employer.'
      : 'Your company already has a pending request with this employer.';
    return res.status(400).json({ error: msg });
  }

  // Save vendor profile fields alongside the request
  if (specializations || states || bio || website || placementVolume) {
    await db.query(
      `UPDATE users SET
        vendor_specializations = COALESCE($1, vendor_specializations),
        vendor_states          = COALESCE($2, vendor_states),
        vendor_bio             = COALESCE($3, vendor_bio),
        vendor_website         = COALESCE($4, vendor_website),
        vendor_placement_volume = COALESCE($5, vendor_placement_volume)
       WHERE id = $6`,
      [specializations || null, states || null, bio || null, website || null, placementVolume || null, req.user.id]
    );
  }

  const result = await db.query(
    `INSERT INTO employer_vendor_links (buyer_employer_id, vendor_employer_id, status, requested_at)
     VALUES ($1, $2, 'pending', NOW())
     ON CONFLICT (buyer_employer_id, vendor_employer_id) DO UPDATE
       SET status = 'pending', requested_at = NOW(), revoked_at = NULL
       WHERE employer_vendor_links.status IN ('declined', 'revoked')
     RETURNING *`,
    [buyerEmployerId, req.user.id]
  );
  if (!result.rows.length) return res.status(400).json({ error: 'A request already exists with this employer' });

  const buyer = await db.query(`SELECT name, email, company FROM users WHERE id = $1`, [buyerEmployerId]);
  const vendor = await db.query(
    `SELECT name, email, company, vendor_specializations, vendor_states, vendor_bio, vendor_website, vendor_placement_volume
     FROM users WHERE id = $1`, [req.user.id]
  );
  sendVendorLinkRequest(buyer.rows[0], vendor.rows[0]).catch(err => log.error('vendor.request_email_failed', { linkId: result.rows[0].id, error: err.message }));

  log.info('vendor.requested', { linkId: result.rows[0].id, vendorId: req.user.id, buyerId: buyerEmployerId });
  res.json(result.rows[0]);
});

// GET /api/employer/vendors/incoming — pending requests where I'm the buyer
router.get('/vendors/incoming', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const result = await db.query(
    `SELECT l.*, u.name AS vendor_name, u.company AS vendor_company, u.email AS vendor_email,
            u.vendor_specializations, u.vendor_states, u.vendor_bio, u.vendor_website, u.vendor_placement_volume
     FROM employer_vendor_links l JOIN users u ON u.id = l.vendor_employer_id
     WHERE l.buyer_employer_id = $1 AND l.status = 'pending'
     ORDER BY l.requested_at DESC`,
    [req.user.id]
  );
  res.json(result.rows);
});

// GET /api/employer/vendors/links — all my links, either side
router.get('/vendors/links', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const result = await db.query(
    `SELECT l.*,
            b.name AS buyer_name, b.company AS buyer_company,
            v.name AS vendor_name, v.company AS vendor_company
     FROM employer_vendor_links l
     JOIN users b ON b.id = l.buyer_employer_id
     JOIN users v ON v.id = l.vendor_employer_id
     WHERE l.buyer_employer_id = $1 OR l.vendor_employer_id = $1
     ORDER BY l.requested_at DESC`,
    [req.user.id]
  );
  res.json(result.rows);
});

// DELETE /api/employer/vendors/links/:id — revoke an approved link, either side
router.delete('/vendors/links/:id', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const result = await db.query(
    `UPDATE employer_vendor_links SET status = 'revoked', revoked_at = NOW()
     WHERE id = $1 AND (buyer_employer_id = $2 OR vendor_employer_id = $2) AND status = 'approved'
     RETURNING *`,
    [req.params.id, req.user.id]
  );
  if (!result.rows.length) return res.status(404).json({ error: 'Link not found or not active' });

  const link = result.rows[0];
  const otherId = link.buyer_employer_id === req.user.id ? link.vendor_employer_id : link.buyer_employer_id;
  const me = await db.query(`SELECT name, email FROM users WHERE id = $1`, [req.user.id]);
  const other = await db.query(`SELECT name, email, company FROM users WHERE id = $1`, [otherId]);
  sendVendorLinkRevoked(other.rows[0], me.rows[0]).catch(err => log.error('vendor.revoke_email_failed', { linkId: req.params.id, error: err.message }));

  log.info('vendor.revoked', { linkId: req.params.id, revokedBy: req.user.id });
  res.json({ success: true });
});

// POST /api/employer/vendors/:id/approve — buyer approves a pending request
router.post('/vendors/:id/approve', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const result = await db.query(
    `UPDATE employer_vendor_links SET status = 'approved', approved_at = NOW()
     WHERE id = $1 AND buyer_employer_id = $2 AND status = 'pending' RETURNING *`,
    [req.params.id, req.user.id]
  );
  if (!result.rows.length) return res.status(404).json({ error: 'Request not found or already actioned' });

  const buyer = await db.query(`SELECT name, email, company FROM users WHERE id = $1`, [req.user.id]);
  const vendor = await db.query(`SELECT name, email, company FROM users WHERE id = $1`, [result.rows[0].vendor_employer_id]);
  sendVendorLinkApproved(buyer.rows[0], vendor.rows[0]).catch(err => log.error('vendor.approve_email_failed', { linkId: req.params.id, error: err.message }));

  log.info('vendor.approved', { linkId: req.params.id, buyerId: req.user.id, vendorId: result.rows[0].vendor_employer_id });
  res.json(result.rows[0]);
});

// POST /api/employer/vendors/:id/decline — buyer declines a pending request
router.post('/vendors/:id/decline', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const result = await db.query(
    `UPDATE employer_vendor_links SET status = 'declined'
     WHERE id = $1 AND buyer_employer_id = $2 AND status = 'pending' RETURNING *`,
    [req.params.id, req.user.id]
  );
  if (!result.rows.length) return res.status(404).json({ error: 'Request not found or already actioned' });

  const buyer = await db.query(`SELECT name, email, company FROM users WHERE id = $1`, [req.user.id]);
  const vendor = await db.query(`SELECT name, email, company FROM users WHERE id = $1`, [result.rows[0].vendor_employer_id]);
  sendVendorLinkDeclined(buyer.rows[0], vendor.rows[0]).catch(err => log.error('vendor.decline_email_failed', { linkId: req.params.id, error: err.message }));

  log.info('vendor.declined', { linkId: req.params.id, buyerId: req.user.id, vendorId: result.rows[0].vendor_employer_id });
  res.json({ success: true });
});

// ── Vendor jobs — what an approved vendor can see and submit to ────────────

// GET /api/employer/vendors/jobs — active jobs from buyers where my company is an approved vendor
// Checks all company members so any colleague's approved link grants access to the whole team.
router.get('/vendors/jobs', auth, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const memberIds = await getCompanyMemberIds(req.user.id);
  const result = await db.query(
    `SELECT j.id, j.title, j.description, j.location, j.work_requirement, j.is_public, j.created_at,
            j.employment_type, j.salary_range, j.responsibilities, j.requirements,
            u.company, u.id AS buyer_employer_id,
            co.logo_url,
            EXISTS (
              SELECT 1 FROM vendor_submissions vs
              WHERE vs.job_id = j.id AND vs.vendor_employer_id = ANY($1::uuid[])
            ) AS already_submitted,
            (SELECT COUNT(*) FROM vendor_submissions vs2 WHERE vs2.job_id = j.id)::int AS submission_count
     FROM jobs j
     JOIN users u ON u.id = j.employer_id
     LEFT JOIN companies co ON co.id = u.company_id
     WHERE j.status = 'active'
       AND (j.expires_at IS NULL OR j.expires_at > NOW())
       AND EXISTS (
         SELECT 1 FROM employer_vendor_links l
         WHERE l.buyer_employer_id = j.employer_id
           AND l.vendor_employer_id = ANY($1::uuid[])
           AND l.status = 'approved'
       )
     ORDER BY j.created_at DESC`,
    [memberIds]
  );
  res.json(result.rows);
});

// POST /api/employer/vendors/jobs/:jobId/submissions — submit a candidate to a job I'm approved to supply
router.post('/vendors/jobs/:jobId/submissions', auth, (req, res, next) => {
  upload.single('resume')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message });
    next();
  });
}, async (req, res) => {
  if (req.user.role !== 'employer') return res.status(403).json({ error: 'Forbidden' });
  const { candidateName, candidateEmail, candidatePhone, coverNote, resumeText } = req.body;
  if (!candidateName || !candidateEmail) return res.status(400).json({ error: 'Candidate name and email are required' });

  const jobResult = await db.query(
    `SELECT j.id, j.title, j.employer_id, u.name AS buyer_name, u.email AS buyer_email, u.company
     FROM jobs j
     JOIN users u ON u.id = j.employer_id
     JOIN employer_vendor_links l ON l.buyer_employer_id = j.employer_id AND l.vendor_employer_id = $1 AND l.status = 'approved'
     WHERE j.id = $2 AND j.status = 'active'`,
    [req.user.id, req.params.jobId]
  );
  if (!jobResult.rows.length) return res.status(404).json({ error: 'Not found, or you are not an approved vendor for this job' });
  const job = jobResult.rows[0];

  let parsedResumeText = resumeText?.trim() || null;
  if (req.file) {
    try {
      parsedResumeText = await parseResumeFile(req.file.buffer, req.file.originalname);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  }

  try {
    const result = await db.query(
      `INSERT INTO vendor_submissions (job_id, vendor_employer_id, candidate_name, candidate_email, candidate_phone, resume_text, cover_note)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [job.id, req.user.id, candidateName, candidateEmail, candidatePhone || null, parsedResumeText, coverNote || null]
    );

    const vendor = await db.query(`SELECT name, email, company FROM users WHERE id = $1`, [req.user.id]);
    await sendVendorSubmissionNotification(
      { name: job.buyer_name, email: job.buyer_email },
      vendor.rows[0],
      job,
      candidateName
    );

    res.json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ error: 'You have already submitted this candidate for this job' });
    throw err;
  }
});

module.exports = router;
