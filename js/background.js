// background.js — Service worker for follow-up reminders

importScripts('storage.js');

// Check for follow-up reminders every hour
chrome.alarms.create('checkFollowUps', { periodInMinutes: 60 });

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'checkFollowUps') {
    await checkFollowUps();
  }
});

async function checkFollowUps() {
  const jobs = await Storage.getJobs();
  const today = new Date().toISOString().split('T')[0];

  const dueJobs = jobs.filter(j =>
    j.followUpDate &&
    j.followUpDate <= today &&
    !['accepted', 'rejected'].includes(j.status)
  );

  for (const job of dueJobs) {
    chrome.notifications.create(`followup-${job.id}`, {
      type: 'basic',
      iconUrl: '../icons/icon128.png',
      title: 'JobTracker: Follow-Up Reminder',
      message: `Time to follow up with ${job.company} for "${job.position}"`,
      priority: 2
    });
  }

  // Update badge with count of due follow-ups
  if (dueJobs.length > 0) {
    chrome.action.setBadgeText({ text: String(dueJobs.length) });
    chrome.action.setBadgeBackgroundColor({ color: '#e74c3c' });
  } else {
    chrome.action.setBadgeText({ text: '' });
  }
}

// Run check on startup
chrome.runtime.onStartup.addListener(checkFollowUps);
chrome.runtime.onInstalled.addListener(checkFollowUps);

// Listen for messages from popup/dashboard/content scripts
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'checkFollowUps') {
    checkFollowUps().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === 'saveJob') {
    const { job } = msg;
    const noteText = job.noteText;
    delete job.noteText;

    Storage.addJob(job).then(async (saved) => {
      if (noteText && saved) {
        await Storage.addNote(saved.id, noteText);
      }
      // Refresh follow-up check
      checkFollowUps();
      sendResponse({ ok: true, job: saved });
    }).catch(err => {
      console.error('saveJob error:', err);
      sendResponse({ ok: false, error: err.message });
    });
    return true; // keep channel open for async
  }
});
