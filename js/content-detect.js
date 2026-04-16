// content-detect.js — Lightweight detector that runs on ALL pages
// Only injects the full widget if the page looks like a job/career page

(function() {
  // Skip if the full content script already loaded (known job sites)
  if (window.__jobtracker_loaded) return;

  const url = window.location.href.toLowerCase();
  const hostname = window.location.hostname.toLowerCase();

  // Known job sites already handled by content.js
  const knownSites = ['linkedin.com', 'indeed.com', 'glassdoor.com', 'ziprecruiter.com',
    'monster.com', 'dice.com', 'naukri.com', 'lever.co', 'greenhouse.io',
    'workday.com', 'myworkdayjobs.com', 'smartrecruiters.com', 'boards.greenhouse.io'];
  if (knownSites.some(s => hostname.includes(s))) return;

  // Check URL patterns for career/job pages
  const urlPatterns = [
    /\/careers?\b/i, /\/jobs?\b/i, /\/openings?\b/i, /\/positions?\b/i,
    /\/vacancies/i, /\/hiring/i, /\/join-us/i, /\/work-with-us/i,
    /\/job-openings/i, /\/career-opportunities/i, /\/apply/i
  ];

  const urlMatch = urlPatterns.some(p => p.test(url));

  if (!urlMatch) {
    // Also check page title and meta tags
    const title = (document.title || '').toLowerCase();
    const metaDesc = (document.querySelector('meta[name="description"]')?.content || '').toLowerCase();
    const pageText = title + ' ' + metaDesc;
    const textPatterns = /\b(career|job opening|job posting|we.re hiring|join our team|apply now|open position)/i;
    if (!textPatterns.test(pageText)) return;
  }

  // This looks like a career/job page — inject the widget
  window.__jobtracker_detected = true;

  // Load the full content script and CSS dynamically
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = chrome.runtime.getURL('css/content.css');
  document.head.appendChild(link);

  const script = document.createElement('script');
  script.src = chrome.runtime.getURL('js/content.js');
  // content scripts loaded via DOM don't have chrome API access
  // so instead, we replicate the widget logic inline

  injectWidget();

  function injectWidget() {
    if (document.getElementById('jt-fab')) return;
    window.__jobtracker_loaded = true;

    // Extract what we can
    const info = extractJobInfo();

    createFAB(info);
  }

  function extractJobInfo() {
    const title = document.title || '';
    const ogTitle = document.querySelector('meta[property="og:title"]')?.content || '';
    const ogSiteName = document.querySelector('meta[property="og:site-name"]')?.content || '';
    const h1 = document.querySelector('h1')?.textContent?.trim() || '';

    // Try to guess position and company from title
    // Common formats: "Position - Company", "Position | Company", "Position at Company"
    let position = '';
    let company = ogSiteName || '';

    const titleStr = ogTitle || title;
    const separators = [' - ', ' | ', ' — ', ' at ', ' @ '];
    for (const sep of separators) {
      if (titleStr.includes(sep)) {
        const parts = titleStr.split(sep);
        position = parts[0].trim();
        if (!company) company = parts[1]?.trim().replace(/ careers?$/i, '').replace(/ jobs?$/i, '') || '';
        break;
      }
    }

    if (!position) position = h1 || titleStr;

    // Clean up
    position = position.replace(/\s*[\-|]\s*(careers?|jobs?|hiring|openings?).*$/i, '').trim();
    company = company.replace(/\s*[\-|]\s*(careers?|jobs?|hiring|openings?).*$/i, '').trim();

    if (!company) {
      company = window.location.hostname.replace('www.', '').split('.')[0];
      company = company.charAt(0).toUpperCase() + company.slice(1);
    }

    return {
      company,
      position: position.substring(0, 120),
      url: window.location.href,
      location: extractLocation(),
      source: 'career-page'
    };
  }

  function extractLocation() {
    const locationMeta = document.querySelector('meta[name="geo.placename"]')?.content
      || document.querySelector('meta[name="geo.region"]')?.content || '';
    if (locationMeta) return locationMeta;

    // Look for common location patterns in the page
    const locationEl = document.querySelector('[class*="location"], [data-test*="location"], [class*="Location"]');
    if (locationEl) return locationEl.textContent.trim().substring(0, 80);

    return '';
  }

  function createFAB(info) {
    // Create floating action button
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
          <strong>Save to JobTracker</strong>
          <button id="jt-close">&times;</button>
        </div>
        <div class="jt-panel-body">
          <div class="jt-field">
            <label>Company</label>
            <input type="text" id="jt-company" value="${escAttr(info.company)}">
          </div>
          <div class="jt-field">
            <label>Position</label>
            <input type="text" id="jt-position" value="${escAttr(info.position)}">
          </div>
          <div class="jt-field">
            <label>Location</label>
            <input type="text" id="jt-location" value="${escAttr(info.location)}" placeholder="City or Remote">
          </div>
          <div class="jt-field">
            <label>Salary Range</label>
            <input type="text" id="jt-salary" placeholder="e.g. $80k-$120k">
          </div>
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
            <label>Notes</label>
            <textarea id="jt-notes" rows="2" placeholder="Any notes..."></textarea>
          </div>
          <div class="jt-field">
            <label>Tags</label>
            <input type="text" id="jt-tags" placeholder="remote, startup, urgent">
          </div>
          <button id="jt-save" class="jt-save-btn">Save to Tracker</button>
          <div id="jt-success" class="jt-success jt-hidden">Saved!</div>
        </div>
      </div>
    `;
    document.body.appendChild(fab);

    // Events
    document.getElementById('jt-fab-btn').addEventListener('click', () => {
      document.getElementById('jt-panel').classList.toggle('jt-hidden');
    });

    document.getElementById('jt-close').addEventListener('click', () => {
      document.getElementById('jt-panel').classList.add('jt-hidden');
    });

    document.getElementById('jt-save').addEventListener('click', () => {
      const job = {
        company: document.getElementById('jt-company').value.trim(),
        position: document.getElementById('jt-position').value.trim(),
        location: document.getElementById('jt-location').value.trim(),
        salaryRange: document.getElementById('jt-salary').value.trim(),
        url: window.location.href,
        status: document.getElementById('jt-status').value,
        dateApplied: new Date().toISOString().split('T')[0],
        tags: document.getElementById('jt-tags').value.split(',').map(t => t.trim()).filter(Boolean),
        noteText: document.getElementById('jt-notes').value.trim()
      };

      if (!job.company || !job.position) {
        alert('Company and Position are required!');
        return;
      }

      chrome.runtime.sendMessage({ type: 'saveJob', job }, (response) => {
        if (response && response.ok) {
          document.getElementById('jt-success').classList.remove('jt-hidden');
          document.getElementById('jt-save').textContent = 'Saved!';
          document.getElementById('jt-save').disabled = true;
          setTimeout(() => {
            document.getElementById('jt-panel').classList.add('jt-hidden');
            document.getElementById('jt-success').classList.add('jt-hidden');
            document.getElementById('jt-save').textContent = 'Save to Tracker';
            document.getElementById('jt-save').disabled = false;
          }, 2000);
        }
      });
    });
  }

  function escAttr(str) {
    return (str || '').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
})();
