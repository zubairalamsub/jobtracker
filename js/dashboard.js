// dashboard.js — Full Kanban dashboard logic

const STATUSES = [
  { key: 'wishlist', label: 'Wishlist', color: '#b2bec3' },
  { key: 'applied', label: 'Applied', color: '#74b9ff' },
  { key: 'screening', label: 'Screening', color: '#fdcb6e' },
  { key: 'interviewing', label: 'Interviewing', color: '#a29bfe' },
  { key: 'offer', label: 'Offer', color: '#55efc4' },
  { key: 'accepted', label: 'Accepted', color: '#00b894' },
  { key: 'rejected', label: 'Rejected', color: '#fab1a0' }
];

let allJobs = [];
let editingJobId = null;

// Drag state
let dragState = null; // { jobId, ghost, startX, startY, isDragging }

// ========== INIT ==========
document.addEventListener('DOMContentLoaded', async () => {
  await applyTheme();
  await loadJobs();
  renderBoard();
  setupEventListeners();
});

async function applyTheme() {
  const settings = await Storage.getSettings();
  if (settings.darkMode) {
    document.documentElement.setAttribute('data-theme', 'dark');
  }
}

async function loadJobs() {
  allJobs = await Storage.getJobs();
}

// ========== RENDER KANBAN BOARD ==========
function renderBoard() {
  const board = document.getElementById('kanbanBoard');
  const searchTerm = document.getElementById('searchInput').value.toLowerCase();
  const filterStatus = document.getElementById('filterStatus').value;

  let filtered = allJobs;

  if (searchTerm) {
    filtered = filtered.filter(j =>
      j.company.toLowerCase().includes(searchTerm) ||
      j.position.toLowerCase().includes(searchTerm) ||
      (j.location || '').toLowerCase().includes(searchTerm) ||
      (j.tags || []).some(t => t.toLowerCase().includes(searchTerm))
    );
  }

  if (filterStatus) {
    // Show only the filtered column
    const statusObj = STATUSES.find(s => s.key === filterStatus);
    const jobs = filtered.filter(j => j.status === filterStatus);
    board.innerHTML = renderColumn(statusObj, jobs);
  } else {
    board.innerHTML = STATUSES.map(s => {
      const jobs = filtered.filter(j => j.status === s.key);
      return renderColumn(s, jobs);
    }).join('');
  }

  // Set up drag and drop
  setupDragAndDrop();
}

function renderColumn(status, jobs) {
  const sortedJobs = jobs.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  return `
    <div class="kanban-column col-${status.key}" data-status="${status.key}">
      <div class="column-header" style="--col-color: ${status.color}">
        <div class="column-title">
          <span style="width:10px;height:10px;border-radius:50%;background:${status.color};display:inline-block;"></span>
          ${status.label}
        </div>
        <span class="column-count">${jobs.length}</span>
      </div>
      <div class="column-body" data-status="${status.key}">
        ${sortedJobs.map(j => renderCard(j)).join('')}
      </div>
    </div>
  `;
}

function renderCard(job) {
  const today = new Date().toISOString().split('T')[0];
  let followUpHtml = '';
  if (job.followUpDate) {
    const isOverdue = job.followUpDate <= today;
    followUpHtml = `<span class="followup-badge ${isOverdue ? 'overdue' : ''}">${isOverdue ? 'Overdue' : 'Follow-up'}: ${formatDate(job.followUpDate)}</span>`;
  }

  const tagsHtml = (job.tags || []).slice(0, 3).map(t =>
    `<span class="tag-pill">${escapeHtml(t)}</span>`
  ).join('');

  return `
    <div class="job-card" data-id="${job.id}">
      <div class="job-card-header">
        <span class="job-company">${escapeHtml(job.company)}</span>
      </div>
      <div class="job-position">${escapeHtml(job.position)}</div>
      <div class="job-meta">
        ${job.location ? `<span class="meta-tag"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg>${escapeHtml(job.location)}</span>` : ''}
        ${job.salaryRange ? `<span class="meta-tag"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>${escapeHtml(job.salaryRange)}</span>` : ''}
      </div>
      ${tagsHtml ? `<div class="job-tags">${tagsHtml}</div>` : ''}
      <div class="job-card-footer">
        <span class="job-date">${job.dateApplied ? formatDate(job.dateApplied) : formatDate(job.createdAt)}</span>
        ${followUpHtml}
        ${(job.notes || []).length > 0 ? `<span class="job-notes-count"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>${job.notes.length}</span>` : ''}
      </div>
    </div>
  `;
}

// ========== DRAG AND DROP (pointer-based, animated) ==========
const DRAG_THRESHOLD = 5;
let scrollRAF = null;      // auto-scroll animation frame
let lastMoveX = 0;         // for velocity / tilt
let lastMoveY = 0;
let velocityX = 0;
let velocityY = 0;

function setupDragAndDrop() {
  document.querySelectorAll('.job-card').forEach(card => {
    card.addEventListener('pointerdown', onPointerDown);
  });
}

function onPointerDown(e) {
  if (e.button !== 0) return;
  const card = e.currentTarget;
  const rect = card.getBoundingClientRect();

  dragState = {
    jobId: card.dataset.id,
    sourceCard: card,
    startX: e.clientX,
    startY: e.clientY,
    offsetX: e.clientX - rect.left,
    offsetY: e.clientY - rect.top,
    width: rect.width,
    height: rect.height,
    isDragging: false,
    ghost: null,
    placeholder: null,
    currentCol: null          // track active column for diffing
  };

  lastMoveX = e.clientX;
  lastMoveY = e.clientY;
  velocityX = 0;
  velocityY = 0;

  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', onPointerUp);
}

function onPointerMove(e) {
  if (!dragState) return;

  const dx = e.clientX - dragState.startX;
  const dy = e.clientY - dragState.startY;

  if (!dragState.isDragging) {
    if (Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
    startDrag(e);
  }

  // Compute velocity (smoothed) for tilt effect
  velocityX = 0.7 * velocityX + 0.3 * (e.clientX - lastMoveX);
  velocityY = 0.7 * velocityY + 0.3 * (e.clientY - lastMoveY);
  lastMoveX = e.clientX;
  lastMoveY = e.clientY;

  // Position ghost
  const gx = e.clientX - dragState.offsetX;
  const gy = e.clientY - dragState.offsetY;
  // Tilt: map velocity to rotation (clamped ±12deg) and slight scale
  const tiltX = clamp(velocityX * 0.6, -12, 12);
  const tiltY = clamp(velocityY * -0.15, -4, 4);
  const scale = 1.04 + Math.min(Math.abs(velocityX) + Math.abs(velocityY), 20) * 0.001;

  dragState.ghost.style.left = gx + 'px';
  dragState.ghost.style.top = gy + 'px';
  dragState.ghost.style.transform =
    `scale(${scale}) rotate(${tiltX}deg) perspective(600px) rotateX(${tiltY}deg)`;

  updateDropTarget(e.clientX, e.clientY);
  autoScroll(e.clientX, e.clientY);
}

function startDrag(e) {
  dragState.isDragging = true;
  document.body.classList.add('is-dragging');

  // Ghost — clone the card
  const ghost = dragState.sourceCard.cloneNode(true);
  ghost.classList.add('jt-drag-ghost');
  ghost.style.width = dragState.width + 'px';
  ghost.style.left = (e.clientX - dragState.offsetX) + 'px';
  ghost.style.top = (e.clientY - dragState.offsetY) + 'px';
  document.body.appendChild(ghost);
  dragState.ghost = ghost;

  // Placeholder
  const placeholder = document.createElement('div');
  placeholder.classList.add('jt-drop-placeholder');
  placeholder.style.height = dragState.height + 'px';
  dragState.placeholder = placeholder;

  // Dim source
  dragState.sourceCard.classList.add('jt-drag-source');

  document.body.style.userSelect = 'none';
}

function updateDropTarget(x, y) {
  const columns = document.querySelectorAll('.column-body');

  // Find column under cursor
  let targetCol = null;
  columns.forEach(col => {
    const rect = col.getBoundingClientRect();
    if (x >= rect.left && x <= rect.right && y >= rect.top - 50 && y <= rect.bottom + 50) {
      targetCol = col;
    }
  });

  // Highlight: only toggle when column changes (less flicker)
  if (targetCol !== dragState.currentCol) {
    columns.forEach(col => col.classList.remove('drag-over'));
    if (targetCol) targetCol.classList.add('drag-over');
    dragState.currentCol = targetCol;
  }

  if (!targetCol) {
    if (dragState.placeholder.parentNode) dragState.placeholder.remove();
    return;
  }

  // Find insertion point
  const cards = [...targetCol.querySelectorAll('.job-card:not(.jt-drag-source)')];
  let insertBefore = null;

  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    if (y < midY) {
      insertBefore = card;
      break;
    }
  }

  // Only re-insert placeholder if position changed (avoids re-triggering animation)
  const currentNext = dragState.placeholder.nextElementSibling;
  const currentParent = dragState.placeholder.parentNode;

  if (insertBefore) {
    if (currentParent !== targetCol || currentNext !== insertBefore) {
      targetCol.insertBefore(dragState.placeholder, insertBefore);
    }
  } else {
    // Append at end — only if not already at end of this column
    if (currentParent !== targetCol || currentNext !== null) {
      targetCol.appendChild(dragState.placeholder);
    }
  }
}

// Auto-scroll board horizontally and columns vertically when near edges
function autoScroll(x, y) {
  if (scrollRAF) cancelAnimationFrame(scrollRAF);

  const board = document.getElementById('kanbanBoard');
  if (!board) return;
  const boardRect = board.getBoundingClientRect();
  const EDGE = 60;
  const SPEED = 12;

  let scrollDx = 0;
  let scrollDy = 0;

  // Horizontal board scroll
  if (x < boardRect.left + EDGE) scrollDx = -SPEED;
  else if (x > boardRect.right - EDGE) scrollDx = SPEED;

  // Vertical column scroll
  if (dragState.currentCol) {
    const colRect = dragState.currentCol.getBoundingClientRect();
    if (y < colRect.top + EDGE && dragState.currentCol.scrollTop > 0) scrollDy = -SPEED;
    else if (y > colRect.bottom - EDGE) scrollDy = SPEED;
  }

  if (scrollDx || scrollDy) {
    scrollRAF = requestAnimationFrame(() => {
      if (scrollDx) board.scrollLeft += scrollDx;
      if (scrollDy && dragState.currentCol) dragState.currentCol.scrollTop += scrollDy;
    });
  }
}

async function onPointerUp(e) {
  document.removeEventListener('pointermove', onPointerMove);
  document.removeEventListener('pointerup', onPointerUp);
  if (scrollRAF) { cancelAnimationFrame(scrollRAF); scrollRAF = null; }

  if (!dragState) return;

  if (!dragState.isDragging) {
    openJobDetail(dragState.jobId);
    dragState = null;
    return;
  }

  document.body.classList.remove('is-dragging');
  document.body.style.userSelect = '';

  const placeholderParent = dragState.placeholder.parentNode;

  if (placeholderParent) {
    const newStatus = placeholderParent.dataset.status;
    const droppedJobId = dragState.jobId;
    const ghost = dragState.ghost;
    const phRect = dragState.placeholder.getBoundingClientRect();

    // Build order list immediately (before any async)
    const children = [...placeholderParent.children];
    const orderedIds = [];
    for (const child of children) {
      if (child.classList.contains('jt-drop-placeholder')) {
        orderedIds.push(droppedJobId);
      } else if (child.dataset.id && child.dataset.id !== droppedJobId) {
        orderedIds.push(child.dataset.id);
      }
    }

    const orders = orderedIds.map((id, index) => ({
      id, status: newStatus, sortOrder: index
    }));

    // ---- Optimistic update: patch allJobs in memory, re-render NOW ----
    for (const o of orders) {
      const job = allJobs.find(j => j.id === o.id);
      if (job) { job.status = o.status; job.sortOrder = o.sortOrder; }
    }

    // Clean up drag elements immediately
    dragState.placeholder.remove();
    dragState.sourceCard.classList.remove('jt-drag-source');

    // Re-render board instantly (no network wait)
    renderBoard();

    // Landing bounce on the dropped card
    requestAnimationFrame(() => {
      const landed = document.querySelector(`.job-card[data-id="${droppedJobId}"]`);
      if (landed) {
        landed.classList.add('jt-card-landed');
        landed.addEventListener('animationend', () => landed.classList.remove('jt-card-landed'), { once: true });
      }
    });

    // Fly ghost to final card position, then remove (purely cosmetic, non-blocking)
    const landedCard = document.querySelector(`.job-card[data-id="${droppedJobId}"]`);
    if (landedCard) {
      const landRect = landedCard.getBoundingClientRect();
      ghost.classList.add('dropping');
      ghost.style.left = landRect.left + 'px';
      ghost.style.top = landRect.top + 'px';
      ghost.style.width = landRect.width + 'px';
      ghost.style.transform = 'scale(1) rotate(0deg)';
      setTimeout(() => ghost.remove(), 300);
    } else {
      ghost.remove();
    }

    // Persist to DB in background (fire-and-forget)
    Storage.reorderJobs(orders).catch(err =>
      console.warn('Reorder save failed (will retry on next load):', err.message)
    );

  } else {
    // Dropped outside any column — snap back instantly
    const srcRect = dragState.sourceCard.getBoundingClientRect();
    const ghost = dragState.ghost;
    ghost.classList.add('dropping');
    ghost.style.left = srcRect.left + 'px';
    ghost.style.top = srcRect.top + 'px';
    ghost.style.transform = 'scale(1) rotate(0deg)';
    dragState.sourceCard.classList.remove('jt-drag-source');
    if (dragState.placeholder.parentNode) dragState.placeholder.remove();
    setTimeout(() => ghost.remove(), 300);
  }

  document.querySelectorAll('.column-body').forEach(col => col.classList.remove('drag-over'));
  dragState = null;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

// ========== JOB DETAIL MODAL ==========
window.openJobDetail = async function(jobId) {
  const job = await Storage.getJob(jobId);
  if (!job) return;

  editingJobId = jobId;
  document.getElementById('modalTitle').textContent = `${job.company} — ${job.position}`;

  const body = document.getElementById('modalBody');
  body.innerHTML = `
    <div class="detail-grid">
      <div class="detail-item">
        <span class="detail-label">Status</span>
        <select class="status-select" id="detailStatus" onchange="updateJobStatus('${job.id}', this.value)">
          ${STATUSES.map(s => `<option value="${s.key}" ${s.key === job.status ? 'selected' : ''}>${s.label}</option>`).join('')}
        </select>
      </div>
      <div class="detail-item">
        <span class="detail-label">Date Applied</span>
        <span class="detail-value">${job.dateApplied ? formatDate(job.dateApplied) : 'N/A'}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Location</span>
        <span class="detail-value">${escapeHtml(job.location || 'N/A')}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Salary Range</span>
        <span class="detail-value">${escapeHtml(job.salaryRange || 'N/A')}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Contact</span>
        <span class="detail-value">${escapeHtml(job.contact || 'N/A')}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Follow-Up Date</span>
        <span class="detail-value">${job.followUpDate ? formatDate(job.followUpDate) : 'Not set'}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Resume Version</span>
        <span class="detail-value">${escapeHtml(job.resumeVersion || 'N/A')}</span>
      </div>
      <div class="detail-item">
        <span class="detail-label">Added</span>
        <span class="detail-value">${formatDate(job.createdAt)}</span>
      </div>
      ${job.url ? `
      <div class="detail-item full-width">
        <span class="detail-label">Job URL</span>
        <span class="detail-value"><a href="${escapeHtml(job.url)}" target="_blank">${escapeHtml(job.url)}</a></span>
      </div>` : ''}
      ${(job.tags || []).length > 0 ? `
      <div class="detail-item full-width">
        <span class="detail-label">Tags</span>
        <div class="detail-tags">${job.tags.map(t => `<span class="tag-pill">${escapeHtml(t)}</span>`).join('')}</div>
      </div>` : ''}
    </div>

    <div class="notes-section">
      <h3>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/></svg>
        Notes (${(job.notes || []).length})
      </h3>
      <div class="notes-list" id="notesList">
        ${(job.notes || []).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).map(n => `
          <div class="note-item">
            <div class="note-text">${escapeHtml(n.text)}</div>
            <div class="note-date">${formatDateTime(n.createdAt)}</div>
            <button class="note-delete" onclick="event.stopPropagation();deleteNote('${job.id}','${n.id}')" title="Delete note">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        `).join('')}
        ${(job.notes || []).length === 0 ? '<div style="text-align:center;color:var(--text-secondary);padding:12px;font-size:13px;">No notes yet</div>' : ''}
      </div>
      <div class="add-note-form">
        <textarea id="newNoteText" placeholder="Add a note..." rows="2"></textarea>
        <button class="btn-primary" onclick="addNote('${job.id}')">Add</button>
      </div>
    </div>
  `;

  document.getElementById('jobModal').classList.remove('hidden');
};

window.updateJobStatus = async function(jobId, newStatus) {
  await Storage.updateJob(jobId, { status: newStatus });
  await loadJobs();
  renderBoard();
};

window.addNote = async function(jobId) {
  const textarea = document.getElementById('newNoteText');
  const text = textarea.value.trim();
  if (!text) return;

  await Storage.addNote(jobId, text);
  await loadJobs();
  openJobDetail(jobId);
};

window.deleteNote = async function(jobId, noteId) {
  await Storage.deleteNote(jobId, noteId);
  await loadJobs();
  openJobDetail(jobId);
};

// ========== EVENT LISTENERS ==========
function setupEventListeners() {
  // Search
  document.getElementById('searchInput').addEventListener('input', debounce(renderBoard, 250));

  // Filter
  document.getElementById('filterStatus').addEventListener('change', renderBoard);

  // View toggle
  document.querySelectorAll('.view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.view-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const view = btn.dataset.view;
      document.getElementById('boardView').classList.toggle('hidden', view !== 'board');
      document.getElementById('statsView').classList.toggle('hidden', view !== 'stats');
      if (view === 'stats') renderStats();
    });
  });

  // Add Job button
  document.getElementById('btnAddJob').addEventListener('click', () => {
    editingJobId = null;
    document.getElementById('addModalTitle').textContent = 'Add New Job';
    document.getElementById('addJobForm').reset();
    document.getElementById('addDate').value = new Date().toISOString().split('T')[0];
    document.getElementById('addModal').classList.remove('hidden');
  });

  // Add Job form submit
  document.getElementById('addJobForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const tagsRaw = document.getElementById('addTags').value;
    const tags = tagsRaw ? tagsRaw.split(',').map(t => t.trim()).filter(Boolean) : [];

    const jobData = {
      company: document.getElementById('addCompany').value.trim(),
      position: document.getElementById('addPosition').value.trim(),
      location: document.getElementById('addLocation').value.trim(),
      salaryRange: document.getElementById('addSalary').value.trim(),
      url: document.getElementById('addUrl').value.trim(),
      status: document.getElementById('addStatus').value,
      dateApplied: document.getElementById('addDate').value,
      contact: document.getElementById('addContact').value.trim(),
      followUpDate: document.getElementById('addFollowUp').value,
      resumeVersion: document.getElementById('addResume').value.trim(),
      tags
    };

    const noteText = document.getElementById('addNote').value.trim();

    const saved = await Storage.addJob(jobData);
    if (noteText && saved) {
      await Storage.addNote(saved.id, noteText);
    }

    document.getElementById('addModal').classList.add('hidden');
    await loadJobs();
    renderBoard();
  });

  // Close modals
  document.getElementById('modalClose').addEventListener('click', () => {
    document.getElementById('jobModal').classList.add('hidden');
  });

  document.getElementById('addModalClose').addEventListener('click', () => {
    document.getElementById('addModal').classList.add('hidden');
  });

  document.getElementById('addModalCancel').addEventListener('click', () => {
    document.getElementById('addModal').classList.add('hidden');
  });

  // Delete job
  document.getElementById('modalDelete').addEventListener('click', async () => {
    if (!editingJobId) return;
    if (confirm('Are you sure you want to delete this job application?')) {
      await Storage.deleteJob(editingJobId);
      document.getElementById('jobModal').classList.add('hidden');
      await loadJobs();
      renderBoard();
    }
  });

  // Close modals on overlay click
  document.querySelectorAll('.modal-overlay').forEach(overlay => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.add('hidden');
    });
  });

  // Theme toggle
  document.getElementById('btnTheme').addEventListener('click', async () => {
    const settings = await Storage.getSettings();
    settings.darkMode = !settings.darkMode;
    await Storage.saveSettings(settings);
    if (settings.darkMode) {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
  });

  // Export
  document.getElementById('btnExport').addEventListener('click', () => {
    document.getElementById('exportModal').classList.remove('hidden');
  });

  document.querySelector('.export-close').addEventListener('click', () => {
    document.getElementById('exportModal').classList.add('hidden');
  });

  document.getElementById('exportJSON').addEventListener('click', async () => {
    const data = await Storage.exportJSON();
    downloadFile(data, 'jobtracker-export.json', 'application/json');
    document.getElementById('exportModal').classList.add('hidden');
  });

  document.getElementById('exportCSV').addEventListener('click', async () => {
    const data = await Storage.exportCSV();
    downloadFile(data, 'jobtracker-export.csv', 'text/csv');
    document.getElementById('exportModal').classList.add('hidden');
  });

  // Import
  document.getElementById('btnImport').addEventListener('click', () => {
    document.getElementById('importFile').click();
  });

  document.getElementById('importFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      const count = await Storage.importJSON(text);
      alert(`Successfully imported ${count} jobs!`);
      await loadJobs();
      renderBoard();
    } catch (err) {
      alert('Failed to import: ' + err.message);
    }
    e.target.value = '';
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal-overlay').forEach(m => m.classList.add('hidden'));
    }
    if (e.key === 'n' && !e.ctrlKey && !isInputFocused()) {
      document.getElementById('btnAddJob').click();
    }
    if (e.key === '/' && !isInputFocused()) {
      e.preventDefault();
      document.getElementById('searchInput').focus();
    }
  });
}

// ========== STATS ==========
async function renderStats() {
  const stats = await Storage.getStats();

  document.getElementById('bigTotal').textContent = stats.total;
  document.getElementById('bigResponse').textContent = stats.responseRate + '%';
  document.getElementById('bigActive').textContent =
    (stats.statusCounts.screening || 0) + (stats.statusCounts.interviewing || 0);

  // Pipeline chart
  const maxCount = Math.max(...Object.values(stats.statusCounts), 1);
  const pipeline = document.getElementById('pipelineChart');
  pipeline.innerHTML = STATUSES.map(s => {
    const count = stats.statusCounts[s.key] || 0;
    const height = Math.max((count / maxCount) * 100, 4);
    return `
      <div class="pipeline-bar-wrapper">
        <span class="pipeline-bar-count">${count}</span>
        <div class="pipeline-bar" style="height:${height}%;background:${s.color}"></div>
        <span class="pipeline-bar-label">${s.label}</span>
      </div>
    `;
  }).join('');

  // Weekly chart
  const maxWeek = Math.max(...stats.weeklyData.map(w => w.count), 1);
  const weekly = document.getElementById('weeklyChart');
  weekly.innerHTML = stats.weeklyData.map(w => {
    const height = Math.max((w.count / maxWeek) * 80, 4);
    return `
      <div class="week-bar-wrapper">
        <span class="week-count">${w.count}</span>
        <div class="week-bar" style="height:${height}%"></div>
        <span class="week-label">${w.label}</span>
      </div>
    `;
  }).join('');
}

// ========== HELPERS ==========
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDateTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function debounce(fn, ms) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

function isInputFocused() {
  const el = document.activeElement;
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
}
