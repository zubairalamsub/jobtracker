// content.js — Runs on known job sites (LinkedIn, Indeed, Glassdoor, etc.)
// Extracts job details and shows floating save widget

(function() {
  if (window.__jobtracker_loaded) return;
  window.__jobtracker_loaded = true;

  // Wait a moment for SPA pages to finish rendering
  setTimeout(init, 1500);

  // Re-run on URL changes (LinkedIn is SPA)
  let lastUrl = location.href;
  const observer = new MutationObserver(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      setTimeout(init, 2000);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  function init() {
    // Remove old widget if exists
    const old = document.getElementById('jt-fab');
    if (old) old.remove();

    const info = extractJobInfo();
    if (!info.position && !info.company) return; // Not a job detail page

    createWidget(info);
  }

  function extractJobInfo() {
    const hostname = window.location.hostname;
    let info = { company: '', position: '', location: '', salary: '', url: window.location.href, source: hostname };

    if (hostname.includes('linkedin.com')) {
      info = extractLinkedIn();
    } else if (hostname.includes('indeed.com')) {
      info = extractIndeed();
    } else if (hostname.includes('glassdoor.com')) {
      info = extractGlassdoor();
    } else if (hostname.includes('ziprecruiter.com')) {
      info = extractGenericSelectors();
    } else if (hostname.includes('lever.co') || hostname.includes('greenhouse.io') || hostname.includes('boards.greenhouse.io')) {
      info = extractATS();
    } else {
      info = extractGenericSelectors();
    }

    info.url = window.location.href;
    info.source = hostname;
    return info;
  }

  // ========== LINKEDIN ==========
  function extractLinkedIn() {
    const position = qs('.job-details-jobs-unified-top-card__job-title h1')?.textContent?.trim()
      || qs('.top-card-layout__title')?.textContent?.trim()
      || qs('h1.t-24')?.textContent?.trim()
      || qs('h1')?.textContent?.trim() || '';

    const company = qs('.job-details-jobs-unified-top-card__company-name a')?.textContent?.trim()
      || qs('.topcard__org-name-link')?.textContent?.trim()
      || qs('a.topcard__org-name-link')?.textContent?.trim()
      || qs('.job-details-jobs-unified-top-card__company-name')?.textContent?.trim() || '';

    const location = qs('.job-details-jobs-unified-top-card__bullet')?.textContent?.trim()
      || qs('.topcard__flavor--bullet')?.textContent?.trim() || '';

    const salary = qs('.salary-main-rail__data-body')?.textContent?.trim()
      || qs('.job-details-jobs-unified-top-card__job-insight--highlight span')?.textContent?.trim() || '';

    return { company, position, location, salary };
  }

  // ========== INDEED ==========
  function extractIndeed() {
    const position = qs('h1.jobsearch-JobInfoHeader-title')?.textContent?.trim()
      || qs('.jobsearch-JobInfoHeader-title')?.textContent?.trim()
      || qs('h1[data-testid="jobsearch-JobInfoHeader-title"]')?.textContent?.trim()
      || qs('h1')?.textContent?.trim() || '';

    const company = qs('[data-testid="inlineHeader-companyName"] a')?.textContent?.trim()
      || qs('.jobsearch-InlineCompanyRating a')?.textContent?.trim()
      || qs('.css-1saizt3 a')?.textContent?.trim()
      || qs('[data-company-name]')?.textContent?.trim() || '';

    const location = qs('[data-testid="inlineHeader-companyLocation"]')?.textContent?.trim()
      || qs('.jobsearch-JobInfoHeader-subtitle > div:last-child')?.textContent?.trim() || '';

    const salary = qs('#salaryInfoAndJobType span')?.textContent?.trim()
      || qs('[data-testid="attribute_snippet_testid"]')?.textContent?.trim() || '';

    return { company, position, location, salary };
  }

  // ========== GLASSDOOR ==========
  function extractGlassdoor() {
    const position = qs('[data-test="job-title"]')?.textContent?.trim()
      || qs('.css-17x2pwl')?.textContent?.trim()
      || qs('h1')?.textContent?.trim() || '';

    const company = qs('[data-test="employer-name"]')?.textContent?.trim()
      || qs('.css-87uc0g')?.textContent?.trim() || '';

    const location = qs('[data-test="location"]')?.textContent?.trim()
      || qs('.css-56kyx5')?.textContent?.trim() || '';

    const salary = qs('[data-test="salary-estimate"]')?.textContent?.trim() || '';

    return { company, position, location, salary };
  }

  // ========== ATS (Lever, Greenhouse) ==========
  function extractATS() {
    const position = qs('.posting-headline h2')?.textContent?.trim()
      || qs('#header .app-title')?.textContent?.trim()
      || qs('h1')?.textContent?.trim() || '';

    const company = qs('.posting-headline .sort-by-commit a')?.textContent?.trim()
      || qs('.company-name')?.textContent?.trim()
      || document.querySelector('meta[property="og:site_name"]')?.content || '';

    const location = qs('.posting-categories .sort-by-time')?.textContent?.trim()
      || qs('.location')?.textContent?.trim() || '';

    return { company, position, location, salary: '' };
  }

  // ========== GENERIC ==========
  function extractGenericSelectors() {
    const ogTitle = document.querySelector('meta[property="og:title"]')?.content || '';
    const ogSiteName = document.querySelector('meta[property="og:site-name"]')?.content || '';
    const h1 = qs('h1')?.textContent?.trim() || '';

    let position = h1 || ogTitle || document.title;
    let company = ogSiteName || '';

    // Try to split "Position - Company" or "Position | Company"
    const titleStr = ogTitle || document.title || '';
    for (const sep of [' - ', ' | ', ' — ', ' at ', ' @ ']) {
      if (titleStr.includes(sep)) {
        const parts = titleStr.split(sep);
        position = parts[0].trim();
        if (!company) company = parts[1]?.trim() || '';
        break;
      }
    }

    position = position.replace(/\s*[\-|]\s*(careers?|jobs?|hiring).*$/i, '').trim();
    company = company.replace(/\s*[\-|]\s*(careers?|jobs?|hiring).*$/i, '').trim();

    if (!company) {
      company = window.location.hostname.replace('www.', '').split('.')[0];
      company = company.charAt(0).toUpperCase() + company.slice(1);
    }

    const location = qs('[class*="location" i]')?.textContent?.trim()
      || qs('[data-test*="location" i]')?.textContent?.trim() || '';

    return { company, position: position.substring(0, 120), location: location.substring(0, 80), salary: '' };
  }

  // ========== WIDGET ==========
  function createWidget(info) {
    const fab = document.createElement('div');
    fab.id = 'jt-fab';
    fab.innerHTML = `
      <div id="jt-fab-btn" title="Save to JobTracker Pro">
        <svg width="22" height="22" viewBox="0 0 64 64" fill="none">
          <rect width="64" height="64" rx="14" fill="#6C5CE7"/>
          <path d="M26 28l4 4 8-8" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span>Save Job</span>
      </div>
      <div id="jt-panel" class="jt-hidden">
        <div class="jt-panel-header">
          <div class="jt-panel-title">
            <svg width="18" height="18" viewBox="0 0 64 64" fill="none">
              <rect width="64" height="64" rx="14" fill="#6C5CE7"/>
              <path d="M26 28l4 4 8-8" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            <strong>Save to JobTracker</strong>
          </div>
          <button id="jt-close">&times;</button>
        </div>
        <div class="jt-panel-body">
          <div class="jt-row">
            <div class="jt-field">
              <label>Company *</label>
              <input type="text" id="jt-company" value="${escAttr(info.company)}">
            </div>
            <div class="jt-field">
              <label>Position *</label>
              <input type="text" id="jt-position" value="${escAttr(info.position)}">
            </div>
          </div>
          <div class="jt-row">
            <div class="jt-field">
              <label>Location</label>
              <input type="text" id="jt-location" value="${escAttr(info.location)}" placeholder="City or Remote">
            </div>
            <div class="jt-field">
              <label>Salary</label>
              <input type="text" id="jt-salary" value="${escAttr(info.salary || '')}" placeholder="e.g. $80k-$120k">
            </div>
          </div>
          <div class="jt-row">
            <div class="jt-field">
              <label>Status</label>
              <select id="jt-status">
                <option value="wishlist">Wishlist</option>
                <option value="applied" selected>Applied</option>
                <option value="screening">Screening</option>
                <option value="interviewing">Interviewing</option>
              </select>
            </div>
            <div class="jt-field">
              <label>Follow-up Date</label>
              <input type="date" id="jt-followup">
            </div>
          </div>
          <div class="jt-field jt-full">
            <label>Notes</label>
            <textarea id="jt-notes" rows="2" placeholder="Interview prep, contact info, thoughts..."></textarea>
          </div>
          <div class="jt-field jt-full">
            <label>Tags</label>
            <input type="text" id="jt-tags" placeholder="remote, startup, urgent">
          </div>
          <button id="jt-save" class="jt-save-btn">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Save to Tracker
          </button>
          <div id="jt-success" class="jt-success jt-hidden">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M20 6L9 17l-5-5"/></svg>
            Job saved to tracker!
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(fab);

    // Toggle panel
    document.getElementById('jt-fab-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      const panel = document.getElementById('jt-panel');
      panel.classList.toggle('jt-hidden');
      if (!panel.classList.contains('jt-hidden')) {
        document.getElementById('jt-company').focus();
      }
    });

    document.getElementById('jt-close').addEventListener('click', (e) => {
      e.stopPropagation();
      document.getElementById('jt-panel').classList.add('jt-hidden');
    });

    // Close when clicking outside
    document.addEventListener('click', (e) => {
      const fab = document.getElementById('jt-fab');
      if (fab && !fab.contains(e.target)) {
        document.getElementById('jt-panel')?.classList.add('jt-hidden');
      }
    });

    // Save
    document.getElementById('jt-save').addEventListener('click', (e) => {
      e.stopPropagation();

      const job = {
        company: document.getElementById('jt-company').value.trim(),
        position: document.getElementById('jt-position').value.trim(),
        location: document.getElementById('jt-location').value.trim(),
        salaryRange: document.getElementById('jt-salary').value.trim(),
        url: window.location.href,
        status: document.getElementById('jt-status').value,
        dateApplied: new Date().toISOString().split('T')[0],
        followUpDate: document.getElementById('jt-followup').value || '',
        tags: document.getElementById('jt-tags').value.split(',').map(t => t.trim()).filter(Boolean),
        noteText: document.getElementById('jt-notes').value.trim()
      };

      if (!job.company || !job.position) {
        shakeField(!job.company ? 'jt-company' : 'jt-position');
        return;
      }

      const btn = document.getElementById('jt-save');
      btn.disabled = true;
      btn.textContent = 'Saving...';

      chrome.runtime.sendMessage({ type: 'saveJob', job }, (response) => {
        if (chrome.runtime.lastError) {
          btn.disabled = false;
          btn.textContent = 'Save to Tracker';
          console.error('JobTracker:', chrome.runtime.lastError.message);
          return;
        }
        if (response && response.ok) {
          document.getElementById('jt-success').classList.remove('jt-hidden');
          btn.classList.add('jt-hidden');

          // Pulse the FAB green
          document.getElementById('jt-fab-btn').classList.add('jt-saved');

          setTimeout(() => {
            document.getElementById('jt-panel').classList.add('jt-hidden');
            document.getElementById('jt-success').classList.add('jt-hidden');
            btn.classList.remove('jt-hidden');
            btn.disabled = false;
            btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> Save to Tracker`;
            document.getElementById('jt-fab-btn').classList.remove('jt-saved');
          }, 2500);
        }
      });
    });
  }

  function shakeField(id) {
    const el = document.getElementById(id);
    el.style.borderColor = '#e74c3c';
    el.classList.add('jt-shake');
    el.focus();
    setTimeout(() => {
      el.classList.remove('jt-shake');
      el.style.borderColor = '';
    }, 600);
  }

  function qs(selector) {
    try { return document.querySelector(selector); } catch (e) { return null; }
  }

  function escAttr(str) {
    return (str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
})();
