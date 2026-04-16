// storage.js — Storage layer with PostgreSQL API backend + local cache fallback
// Tries API first, falls back to chrome.storage.local

// Default to Render deployed URL; falls back to localhost for dev
const API_BASE_URLS = [
  'https://jobtracker-63wt.onrender.com/api',
  'http://localhost:3456/api'
];

let _activeApiBase = null; // resolved on first call

async function resolveApiBase() {
  if (_activeApiBase) return _activeApiBase;
  // Check saved preference first
  const data = await chrome.storage.local.get('apiBase');
  if (data.apiBase) { _activeApiBase = data.apiBase; return _activeApiBase; }
  // Probe each URL
  for (const base of API_BASE_URLS) {
    try {
      const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(3000) });
      if (res.ok) {
        _activeApiBase = base;
        await chrome.storage.local.set({ apiBase: base });
        return base;
      }
    } catch (e) { /* try next */ }
  }
  return null; // all offline
}

async function apiFetch(path, options = {}) {
  const base = await resolveApiBase();
  if (!base) throw new Error('API unavailable');
  const res = await fetch(`${base}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  if (!res.ok) throw new Error(`API ${res.status}: ${res.statusText}`);
  return res.json();
}

const Storage = {
  // Get all jobs
  async getJobs() {
    try {
      const jobs = await apiFetch('/jobs');
      // Cache locally
      await chrome.storage.local.set({ jobs });
      return jobs;
    } catch (e) {
      console.warn('API unavailable, using local cache:', e.message);
      const data = await chrome.storage.local.get('jobs');
      return data.jobs || [];
    }
  },

  // Save all jobs (local only — bulk save)
  async saveJobs(jobs) {
    await chrome.storage.local.set({ jobs });
  },

  // Add a new job
  async addJob(job) {
    try {
      const saved = await apiFetch('/jobs', {
        method: 'POST',
        body: JSON.stringify(job)
      });
      return saved;
    } catch (e) {
      console.warn('API unavailable, saving locally:', e.message);
      const jobs = await this.getJobs();
      job.id = crypto.randomUUID();
      job.createdAt = new Date().toISOString();
      job.updatedAt = new Date().toISOString();
      job.notes = job.notes || [];
      job.status = job.status || 'wishlist';
      job.tags = job.tags || [];
      job.resumeVersion = job.resumeVersion || '';
      job.followUpDate = job.followUpDate || '';
      jobs.push(job);
      await this.saveJobs(jobs);
      return job;
    }
  },

  // Update an existing job
  async updateJob(id, updates) {
    try {
      return await apiFetch(`/jobs/${id}`, {
        method: 'PUT',
        body: JSON.stringify(updates)
      });
    } catch (e) {
      console.warn('API unavailable, updating locally:', e.message);
      const jobs = await this.getJobs();
      const index = jobs.findIndex(j => j.id === id);
      if (index === -1) return null;
      jobs[index] = { ...jobs[index], ...updates, updatedAt: new Date().toISOString() };
      await this.saveJobs(jobs);
      return jobs[index];
    }
  },

  // Delete a job
  async deleteJob(id) {
    try {
      await apiFetch(`/jobs/${id}`, { method: 'DELETE' });
    } catch (e) {
      console.warn('API unavailable, deleting locally:', e.message);
      let jobs = await this.getJobs();
      jobs = jobs.filter(j => j.id !== id);
      await this.saveJobs(jobs);
    }
  },

  // Bulk reorder — save sort positions for cards in a column after drag
  async reorderJobs(orders) {
    // orders = [{ id, status, sortOrder }]
    try {
      await apiFetch('/jobs/reorder', {
        method: 'PUT',
        body: JSON.stringify({ orders })
      });
    } catch (e) {
      console.warn('API unavailable, reordering locally:', e.message);
      const jobs = await this.getJobs();
      for (const o of orders) {
        const job = jobs.find(j => j.id === o.id);
        if (job) {
          job.status = o.status;
          job.sortOrder = o.sortOrder;
          job.updatedAt = new Date().toISOString();
        }
      }
      await this.saveJobs(jobs);
    }
  },

  // Get a single job by ID
  async getJob(id) {
    try {
      return await apiFetch(`/jobs/${id}`);
    } catch (e) {
      const jobs = await this.getJobs();
      return jobs.find(j => j.id === id) || null;
    }
  },

  // Add a note to a job
  async addNote(jobId, noteText) {
    try {
      return await apiFetch(`/jobs/${jobId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ text: noteText })
      });
    } catch (e) {
      console.warn('API unavailable, adding note locally:', e.message);
      const jobs = await this.getJobs();
      const job = jobs.find(j => j.id === jobId);
      if (!job) return null;
      const note = {
        id: crypto.randomUUID(),
        text: noteText,
        createdAt: new Date().toISOString()
      };
      if (!job.notes) job.notes = [];
      job.notes.push(note);
      job.updatedAt = new Date().toISOString();
      await this.saveJobs(jobs);
      return note;
    }
  },

  // Delete a note from a job
  async deleteNote(jobId, noteId) {
    try {
      await apiFetch(`/notes/${noteId}`, { method: 'DELETE' });
    } catch (e) {
      console.warn('API unavailable, deleting note locally:', e.message);
      const jobs = await this.getJobs();
      const job = jobs.find(j => j.id === jobId);
      if (!job) return;
      job.notes = (job.notes || []).filter(n => n.id !== noteId);
      job.updatedAt = new Date().toISOString();
      await this.saveJobs(jobs);
    }
  },

  // Get settings (always local)
  async getSettings() {
    const data = await chrome.storage.local.get('settings');
    return data.settings || { darkMode: false };
  },

  // Save settings (always local)
  async saveSettings(settings) {
    await chrome.storage.local.set({ settings });
  },

  // Export all data as JSON
  async exportJSON() {
    try {
      const data = await apiFetch('/export');
      return JSON.stringify(data, null, 2);
    } catch (e) {
      const jobs = await this.getJobs();
      const settings = await this.getSettings();
      return JSON.stringify({ jobs, settings, exportedAt: new Date().toISOString() }, null, 2);
    }
  },

  // Export jobs as CSV
  async exportCSV() {
    const jobs = await this.getJobs();
    if (jobs.length === 0) return '';
    const headers = ['Company', 'Position', 'Status', 'Location', 'Salary Range', 'Date Applied', 'Job URL', 'Contact', 'Resume Version', 'Follow-Up Date', 'Tags', 'Notes Count', 'Created', 'Updated'];
    const rows = jobs.map(j => [
      j.company,
      j.position,
      j.status,
      j.location || '',
      j.salaryRange || '',
      j.dateApplied || '',
      j.url || '',
      j.contact || '',
      j.resumeVersion || '',
      j.followUpDate || '',
      (j.tags || []).join('; '),
      (j.notes || []).length,
      j.createdAt,
      j.updatedAt
    ]);
    const escape = (val) => `"${String(val).replace(/"/g, '""')}"`;
    return [headers.map(escape).join(','), ...rows.map(r => r.map(escape).join(','))].join('\n');
  },

  // Import data from JSON
  async importJSON(jsonString) {
    const data = JSON.parse(jsonString);
    if (!data.jobs) return 0;
    try {
      const result = await apiFetch('/import', {
        method: 'POST',
        body: JSON.stringify({ jobs: data.jobs })
      });
      return result.imported;
    } catch (e) {
      console.warn('API unavailable, importing locally:', e.message);
      await this.saveJobs(data.jobs);
      if (data.settings) await this.saveSettings(data.settings);
      return data.jobs.length;
    }
  },

  // Get stats
  async getStats() {
    try {
      return await apiFetch('/stats');
    } catch (e) {
      // Fallback: compute from local data
      const jobs = await this.getJobs();
      const statusCounts = {};
      const statuses = ['wishlist', 'applied', 'screening', 'interviewing', 'offer', 'accepted', 'rejected'];
      statuses.forEach(s => statusCounts[s] = 0);
      jobs.forEach(j => {
        statusCounts[j.status] = (statusCounts[j.status] || 0) + 1;
      });

      const weeklyData = [];
      const now = new Date();
      for (let i = 7; i >= 0; i--) {
        const weekStart = new Date(now);
        weekStart.setDate(now.getDate() - (i * 7) - now.getDay());
        weekStart.setHours(0, 0, 0, 0);
        const weekEnd = new Date(weekStart);
        weekEnd.setDate(weekStart.getDate() + 7);
        const count = jobs.filter(j => {
          const d = new Date(j.createdAt);
          return d >= weekStart && d < weekEnd;
        }).length;
        weeklyData.push({
          label: `${weekStart.getMonth() + 1}/${weekStart.getDate()}`,
          count
        });
      }

      const responseRate = jobs.length > 0
        ? Math.round((jobs.filter(j => !['wishlist', 'applied', 'rejected'].includes(j.status)).length / jobs.length) * 100)
        : 0;

      return { total: jobs.length, statusCounts, weeklyData, responseRate };
    }
  }
};
