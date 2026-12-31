const express = require('express');
const router = express.Router();
const db = require('../db');
const auth = require('../middleware/auth');

function adminOnly(req, res, next) {
  if (!req.user?.is_admin) return res.status(403).json({ error: 'Forbidden' });
  next();
}

// GET /api/ledger — list all entries, optional ?type=income|expense&year=2025&spent_by=name
router.get('/', auth, adminOnly, async (req, res) => {
  const { type, year } = req.query;
  const params = [];
  const conditions = [];

  const { type, year, spent_by } = req.query;

  if (type) {
    params.push(type);
    conditions.push(`type = $${params.length}`);
  }
  if (year) {
    params.push(year);
    conditions.push(`EXTRACT(YEAR FROM entry_date) = $${params.length}`);
  }
  if (spent_by) {
    params.push(spent_by);
    conditions.push(`spent_by = $${params.length}`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await db.query(
    `SELECT id, type, category, description, amount, entry_date, notes, spent_by, created_at
     FROM ledger_entries ${where}
     ORDER BY entry_date DESC, created_at DESC`,
    params
  );
  res.json(rows);
});

// GET /api/ledger/summary — totals by type
router.get('/summary', auth, adminOnly, async (req, res) => {
  const { year } = req.query;
  const params = [];
  const where = year ? `WHERE EXTRACT(YEAR FROM entry_date) = $1` : '';
  if (year) params.push(year);

  const { rows } = await db.query(
    `SELECT
       COALESCE(SUM(CASE WHEN type = 'income'  THEN amount ELSE 0 END), 0) AS total_income,
       COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS total_expenses
     FROM ledger_entries ${where}`,
    params
  );
  res.json(rows[0]);
});

// POST /api/ledger — create entry
router.post('/', auth, adminOnly, async (req, res) => {
  const { type, category, description, amount, entry_date, notes, spent_by } = req.body;
  if (!type || !category || !description || !amount || !entry_date) {
    return res.status(400).json({ error: 'type, category, description, amount, entry_date are required' });
  }
  const { rows } = await db.query(
    `INSERT INTO ledger_entries (type, category, description, amount, entry_date, notes, spent_by, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [type, category, description, amount, entry_date, notes || null, spent_by || null, req.user.id]
  );
  res.status(201).json(rows[0]);
});

// PATCH /api/ledger/:id — update entry
router.patch('/:id', auth, adminOnly, async (req, res) => {
  const { type, category, description, amount, entry_date, notes, spent_by } = req.body;
  const { rows } = await db.query(
    `UPDATE ledger_entries
     SET
       type        = COALESCE($1, type),
       category    = COALESCE($2, category),
       description = COALESCE($3, description),
       amount      = COALESCE($4, amount),
       entry_date  = COALESCE($5, entry_date),
       notes       = COALESCE($6, notes),
       spent_by    = COALESCE($7, spent_by)
     WHERE id = $8
     RETURNING *`,
    [type, category, description, amount, entry_date, notes, spent_by, req.params.id]
  );
  if (!rows.length) return res.status(404).json({ error: 'Not found' });
  res.json(rows[0]);
});

// DELETE /api/ledger/:id
router.delete('/:id', auth, adminOnly, async (req, res) => {
  const { rowCount } = await db.query('DELETE FROM ledger_entries WHERE id = $1', [req.params.id]);
  if (!rowCount) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

module.exports = router;
