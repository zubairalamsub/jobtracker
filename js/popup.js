// popup.js — Quick-add popup logic

document.addEventListener('DOMContentLoaded', async () => {
  // Auto-capture current tab URL
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.url && !tab.url.startsWith('chrome://')) {
      document.getElementById('jobUrl').value = tab.url;
      // Try to extract company name from URL
      try {
        const hostname = new URL(tab.url).hostname.replace('www.', '');
        // Don't auto-fill company for job boards
        const jobBoards = ['linkedin.com', 'indeed.com', 'glassdoor.com', 'monster.com', 'ziprecruiter.com', 'dice.com'];
        if (!jobBoards.some(jb => hostname.includes(jb))) {
          const companyGuess = hostname.split('.')[0];
          if (companyGuess.length > 2) {
            document.getElementById('company').placeholder = `Company * (e.g. ${companyGuess})`;
          }
        }
      } catch (e) { /* ignore URL parse errors */ }
    }
  } catch (e) { /* no tab access */ }

  // Set today's date as default for date applied
  document.getElementById('dateApplied').value = new Date().toISOString().split('T')[0];

  // Load quick stats
  await loadStats();

  // Load recent jobs
  await loadRecent();

  // Apply theme
  const settings = await Storage.getSettings();
  if (settings.darkMode) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
});

// Open Dashboard
document.getElementById('openDashboard').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
});

// Form submission
document.getElementById('quickAddForm').addEventListener('submit', async (e) => {
  e.preventDefault();

  const btn = document.getElementById('submitBtn');
  btn.disabled = true;
  btn.textContent = 'Adding...';

  const tagsRaw = document.getElementById('tags').value;
  const tags = tagsRaw ? tagsRaw.split(',').map(t => t.trim()).filter(Boolean) : [];

  const job = {
    company: document.getElementById('company').value.trim(),
    position: document.getElementById('position').value.trim(),
    location: document.getElementById('location').value.trim(),
    salaryRange: document.getElementById('salaryRange').value.trim(),
    url: document.getElementById('jobUrl').value.trim(),
    status: document.getElementById('status').value,
    dateApplied: document.getElementById('dateApplied').value,
    contact: document.getElementById('contact').value.trim(),
    followUpDate: document.getElementById('followUpDate').value,
    tags
  };

  const noteText = document.getElementById('noteText').value.trim();

  const saved = await Storage.addJob(job);

  if (noteText && saved) {
    await Storage.addNote(saved.id, noteText);
  }

  // Trigger follow-up check
  chrome.runtime.sendMessage({ type: 'checkFollowUps' });

  // Show success
  document.getElementById('quickAddForm').classList.add('hidden');
  document.getElementById('successMsg').classList.remove('hidden');

  setTimeout(async () => {
    document.getElementById('successMsg').classList.add('hidden');
    document.getElementById('quickAddForm').classList.remove('hidden');

    // Reset form
    e.target.reset();
    document.getElementById('dateApplied').value = new Date().toISOString().split('T')[0];
    btn.disabled = false;
    btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> Add Job`;

    await loadStats();
    await loadRecent();
  }, 1500);
});

async function loadStats() {
  const stats = await Storage.getStats();
  document.getElementById('statTotal').textContent = stats.total;
  document.getElementById('statActive').textContent =
    (stats.statusCounts.applied || 0) +
    (stats.statusCounts.screening || 0) +
    (stats.statusCounts.interviewing || 0);
  document.getElementById('statOffers').textContent = stats.statusCounts.offer || 0;
  document.getElementById('statRate').textContent = stats.responseRate + '%';
}

async function loadRecent() {
  const jobs = await Storage.getJobs();
  const recent = jobs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 5);
  const list = document.getElementById('recentList');

  if (recent.length === 0) {
    list.innerHTML = '<div style="text-align:center;color:var(--text-secondary);padding:12px;font-size:12px;">No jobs tracked yet. Add your first one above!</div>';
    return;
  }

  list.innerHTML = recent.map(j => `
    <div class="recent-item">
      <div class="recent-item-info">
        <span class="recent-company">${escapeHtml(j.company)}</span>
        <span class="recent-position">${escapeHtml(j.position)}</span>
      </div>
      <span class="status-badge status-${j.status}">${j.status}</span>
    </div>
  `).join('');
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
