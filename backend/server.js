// server.js — JobTracker Pro API Server
const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

// Load .env manually (no dotenv dependency needed for simple case)
const fs = require('fs');
const path = require('path');
try {
  const envFile = fs.readFileSync(path.join(__dirname, '.env'), 'utf-8');
  envFile.split('\n').forEach(line => {
    const [key, ...vals] = line.split('=');
    if (key && vals.length) process.env[key.trim()] = vals.join('=').trim();
  });
} catch (e) { /* .env not found, use existing env vars */ }

const app = express();
const PORT = process.env.PORT || 3456;

app.use(cors());
app.use(express.json());

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// Root
app.get('/', (req, res) => {
  res.json({ name: 'JobTracker Pro API', status: 'running', docs: '/api/health' });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ========== JOBS ==========

// Get all jobs (with notes count)
app.get('/api/jobs', async (req, res) => {
  try {
    const { search, status } = req.query;
    let query = `
      SELECT j.*,
        COALESCE(json_agg(json_build_object('id', n.id, 'text', n.text, 'createdAt', n.created_at))
          FILTER (WHERE n.id IS NOT NULL), '[]') AS notes
      FROM jobs j
      LEFT JOIN notes n ON n.job_id = j.id
    `;
    const conditions = [];
    const params = [];

    if (status) {
      params.push(status);
      conditions.push(`j.status = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      const idx = params.length;
      conditions.push(`(j.company ILIKE $${idx} OR j.position ILIKE $${idx} OR j.location ILIKE $${idx})`);
    }

    if (conditions.length) {
      query += ' WHERE ' + conditions.join(' AND ');
    }

    query += ' GROUP BY j.id ORDER BY j.sort_order ASC, j.updated_at DESC';

    const result = await pool.query(query, params);

    const jobs = result.rows.map(rowToJob);
    res.json(jobs);
  } catch (err) {
    console.error('GET /api/jobs error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Bulk reorder — saves sort_order for a list of job IDs in one column
app.put('/api/jobs/reorder', async (req, res) => {
  const client = await pool.connect();
  try {
    const { orders } = req.body; // [{ id, status, sortOrder }]
    await client.query('BEGIN');
    for (const item of orders) {
      await client.query(
        'UPDATE jobs SET sort_order = $2, status = $3, updated_at = NOW() WHERE id = $1',
        [item.id, item.sortOrder, item.status]
      );
    }
    await client.query('COMMIT');
    res.json({ ok: true, updated: orders.length });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// Get single job
app.get('/api/jobs/:id', async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT j.*,
        COALESCE(json_agg(json_build_object('id', n.id, 'text', n.text, 'createdAt', n.created_at))
          FILTER (WHERE n.id IS NOT NULL), '[]') AS notes
      FROM jobs j
      LEFT JOIN notes n ON n.job_id = j.id
      WHERE j.id = $1
      GROUP BY j.id
    `, [req.params.id]);

    if (result.rows.length === 0) return res.status(404).json({ error: 'Job not found' });
    res.json(rowToJob(result.rows[0]));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Create job
app.post('/api/jobs', async (req, res) => {
  try {
    const { company, position, status, location, salaryRange, url, dateApplied, contact, followUpDate, resumeVersion, tags, sortOrder } = req.body;

    const result = await pool.query(`
      INSERT INTO jobs (company, position, status, location, salary_range, url, date_applied, contact, follow_up_date, resume_version, tags, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
      RETURNING *
    `, [
      company, position, status || 'wishlist', location || null, salaryRange || null,
      url || null, dateApplied || null, contact || null, followUpDate || null,
      resumeVersion || null, tags || [], sortOrder || 0
    ]);

    const job = rowToJob(result.rows[0]);
    job.notes = [];
    res.status(201).json(job);
  } catch (err) {
    console.error('POST /api/jobs error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Update job
app.put('/api/jobs/:id', async (req, res) => {
  try {
    const { company, position, status, location, salaryRange, url, dateApplied, contact, followUpDate, resumeVersion, tags, sortOrder } = req.body;

    const result = await pool.query(`
      UPDATE jobs SET
        company = COALESCE($2, company),
        position = COALESCE($3, position),
        status = COALESCE($4, status),
        location = COALESCE($5, location),
        salary_range = COALESCE($6, salary_range),
        url = COALESCE($7, url),
        date_applied = COALESCE($8, date_applied),
        contact = COALESCE($9, contact),
        follow_up_date = COALESCE($10, follow_up_date),
        resume_version = COALESCE($11, resume_version),
        tags = COALESCE($12, tags),
        sort_order = COALESCE($13, sort_order),
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `, [req.params.id, company, position, status, location, salaryRange, url, dateApplied, contact, followUpDate, resumeVersion, tags, sortOrder != null ? sortOrder : null]);

    if (result.rows.length === 0) return res.status(404).json({ error: 'Job not found' });
    res.json(rowToJob(result.rows[0]));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete job
app.delete('/api/jobs/:id', async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM jobs WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Job not found' });
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ========== NOTES ==========

// Add note to job
app.post('/api/jobs/:id/notes', async (req, res) => {
  try {
    const { text } = req.body;
    const result = await pool.query(
      'INSERT INTO notes (job_id, text) VALUES ($1, $2) RETURNING *',
      [req.params.id, text]
    );

    // Update job's updated_at
    await pool.query('UPDATE jobs SET updated_at = NOW() WHERE id = $1', [req.params.id]);

    const note = result.rows[0];
    res.status(201).json({
      id: note.id,
      text: note.text,
      createdAt: note.created_at
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Delete note
app.delete('/api/notes/:id', async (req, res) => {
  try {
    const result = await pool.query('DELETE FROM notes WHERE id = $1 RETURNING job_id', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Note not found' });

    // Update job's updated_at
    await pool.query('UPDATE jobs SET updated_at = NOW() WHERE id = $1', [result.rows[0].job_id]);

    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ========== STATS ==========
app.get('/api/stats', async (req, res) => {
  try {
    const statusResult = await pool.query(`
      SELECT status, COUNT(*)::int as count FROM jobs GROUP BY status
    `);

    const totalResult = await pool.query('SELECT COUNT(*)::int as total FROM jobs');

    const weeklyResult = await pool.query(`
      SELECT
        date_trunc('week', created_at)::date as week_start,
        COUNT(*)::int as count
      FROM jobs
      WHERE created_at >= NOW() - INTERVAL '8 weeks'
      GROUP BY week_start
      ORDER BY week_start
    `);

    const statusCounts = {};
    ['wishlist', 'applied', 'screening', 'interviewing', 'offer', 'accepted', 'rejected'].forEach(s => statusCounts[s] = 0);
    statusResult.rows.forEach(r => statusCounts[r.status] = r.count);

    const total = totalResult.rows[0].total;
    const active = ['screening', 'interviewing', 'offer'].reduce((sum, s) => sum + (statusCounts[s] || 0), 0);
    const responded = total - (statusCounts.wishlist || 0) - (statusCounts.applied || 0) - (statusCounts.rejected || 0);
    const responseRate = total > 0 ? Math.round((responded / total) * 100) : 0;

    const weeklyData = weeklyResult.rows.map(r => ({
      label: `${new Date(r.week_start).getMonth() + 1}/${new Date(r.week_start).getDate()}`,
      count: r.count
    }));

    res.json({ total, statusCounts, weeklyData, responseRate });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ========== EXPORT / IMPORT ==========
app.get('/api/export', async (req, res) => {
  try {
    const jobsResult = await pool.query(`
      SELECT j.*,
        COALESCE(json_agg(json_build_object('id', n.id, 'text', n.text, 'createdAt', n.created_at))
          FILTER (WHERE n.id IS NOT NULL), '[]') AS notes
      FROM jobs j
      LEFT JOIN notes n ON n.job_id = j.id
      GROUP BY j.id
      ORDER BY j.created_at DESC
    `);
    const jobs = jobsResult.rows.map(rowToJob);
    res.json({ jobs, exportedAt: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/import', async (req, res) => {
  const client = await pool.connect();
  try {
    const { jobs } = req.body;
    await client.query('BEGIN');

    let imported = 0;
    for (const job of jobs) {
      const result = await client.query(`
        INSERT INTO jobs (company, position, status, location, salary_range, url, date_applied, contact, follow_up_date, resume_version, tags, created_at, updated_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING id
      `, [
        job.company, job.position, job.status || 'wishlist', job.location || null,
        job.salaryRange || null, job.url || null, job.dateApplied || null,
        job.contact || null, job.followUpDate || null, job.resumeVersion || null,
        job.tags || [], job.createdAt || new Date().toISOString(), job.updatedAt || new Date().toISOString()
      ]);

      if (job.notes && job.notes.length > 0) {
        for (const note of job.notes) {
          await client.query(
            'INSERT INTO notes (job_id, text, created_at) VALUES ($1, $2, $3)',
            [result.rows[0].id, note.text, note.createdAt || new Date().toISOString()]
          );
        }
      }
      imported++;
    }

    await client.query('COMMIT');
    res.json({ imported });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ========== HELPERS ==========
function rowToJob(row) {
  return {
    id: row.id,
    company: row.company,
    position: row.position,
    status: row.status,
    location: row.location,
    salaryRange: row.salary_range,
    url: row.url,
    dateApplied: row.date_applied ? row.date_applied.toISOString().split('T')[0] : null,
    contact: row.contact,
    followUpDate: row.follow_up_date ? row.follow_up_date.toISOString().split('T')[0] : null,
    resumeVersion: row.resume_version,
    tags: row.tags || [],
    sortOrder: row.sort_order || 0,
    notes: row.notes || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

// ========== START ==========
app.listen(PORT, () => {
  console.log(`JobTracker API running on http://localhost:${PORT}`);
});
