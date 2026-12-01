/* Tabs: Home / Settings / Reviews / Help — one screen at a time instead of everything stacked. */
document.querySelectorAll('.tab').forEach(t => t.onclick = () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === t));
  document.querySelectorAll('.pane').forEach(p => p.hidden = p.dataset.pane !== t.dataset.tab);
  const pt = document.getElementById('pageTitle');
  if (pt) pt.textContent = t.textContent;
});
const DEFAULTS = {
  enabled: true, channel: 'telegram', waNumber: '', apiKey: '',
  tgToken: '', tgChatId: '', webhookUrl: '',
  accountLabels: {}, maxNotifAgeMins: 60,
  watchdog: true, watchdogMins: 20, heartbeatHours: 8, shareInstall: true,
  privacyMode: false, debugMode: false, desktopNotif: true, quietUntil: 0, maxLen: 500
};

/* Fiverr-controlled text (buyer names, payload reasons) reaches a few innerHTML
   blocks below — escape it rather than trust it. */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Rows are rebuilt only when the set of known accounts actually changes —
   otherwise the 5s refresh would clear whatever you're mid-way through typing. */
let labelKeys = '';

function renderLabels(known, labels) {
  const keys = [...new Set([...known, ...Object.keys(labels)])].sort();
  const sig = keys.join('|');
  if (sig === labelKeys) return;
  if (document.activeElement && document.activeElement.closest('#labels')) return;
  labelKeys = sig;

  if (!keys.length) {
    document.getElementById('labels').innerHTML =
      '<div class="lbl-empty">No accounts seen yet — open a Fiverr tab.</div>';
    return;
  }
  document.getElementById('labels').innerHTML = keys.map(u => `
    <div class="lbl-row">
      <span class="u" title="${u}">${u}</span>
      <input type="text" data-user="${u}" maxlength="40"
             placeholder="e.g. Main account" value="${(labels[u] || '').replace(/"/g, '&quot;')}">
    </div>`).join('');
}

function collectLabels() {
  const out = {};
  document.querySelectorAll('#labels input[data-user]').forEach(i => {
    const v = i.value.trim();
    if (v) out[i.dataset.user] = v;
  });
  return out;
}

function showChannel() {
  const v = channel.value;
  document.getElementById('f-callmebot').style.display = v === 'callmebot' ? '' : 'none';
  document.getElementById('f-telegram').style.display  = v === 'telegram'  ? '' : 'none';
  document.getElementById('f-webhook').style.display   = v === 'webhook'   ? '' : 'none';
}
channel.onchange = showChannel;

/* Home hero: the big switch is the same "enabled" setting as everywhere else. */
const hero = document.getElementById('hero');
const heroTitle = document.getElementById('heroTitle');
const heroState = document.getElementById('heroState');
function paintHero() {
  const on = document.getElementById('enabled').checked;
  if (heroTitle) heroTitle.textContent = on ? 'Alerts are on' : 'Alerts are paused';
  if (heroState) heroState.textContent = on ? 'Live' : 'Paused';
  if (hero) hero.classList.toggle('off', !on);
}

/* Fields are populated once, on open. The 5s refresh below only updates the
   status + log — it must never rewrite inputs, or it wipes what you're typing. */
let fieldsLoaded = false;

async function load() {
  const c = { ...DEFAULTS, ...(await chrome.storage.local.get(DEFAULTS)) };
  if (!fieldsLoaded) {
    fieldsLoaded = true;
    enabled.checked = c.enabled;
    desktopNotif.checked = c.desktopNotif;
    privacyMode.checked = c.privacyMode;
    debugMode.checked = c.debugMode;
    maxNotifAgeMins.value = c.maxNotifAgeMins;
    channel.value = c.channel;
    waNumber.value = c.waNumber;
    apiKey.value = c.apiKey;
    tgToken.value = c.tgToken;
    tgChatId.value = c.tgChatId;
    webhookUrl.value = c.webhookUrl;
    maxLen.value = c.maxLen;
    watchdog.checked = c.watchdog;
    shareInstall.checked = c.shareInstall !== false;
    watchdogMins.value = c.watchdogMins;
    heartbeatHours.value = c.heartbeatHours;
    showChannel();
    paintHero();
  }

  const { fvnAccounts = {}, fvnLog = [], fvnDebug = [] } =
    await chrome.storage.local.get(['fvnAccounts', 'fvnLog', 'fvnDebug']);
  debugCount.textContent = fvnDebug.length ? `${fvnDebug.length} captured` : '';
  const live = Object.entries(fvnAccounts)
    .filter(([, t]) => Date.now() - t < 5 * 60 * 1000)
    .map(([a]) => a);
  accounts.textContent = live.length
    ? 'Watching ' + live.map(a => c.accountLabels[a] ? `${c.accountLabels[a]} (${a})` : a).join(', ')
    : 'No Fiverr tab open yet';

  renderLabels(Object.keys(fvnAccounts), c.accountLabels || {});

  log.innerHTML = fvnLog.slice(0, 25).map(e =>
    `<div><span class="${e.delivered ? 'ok' : 'bad'}">${e.delivered ? '✓' : '✗'}</span> ` +
    `${new Date(e.ts).toLocaleTimeString()} · ${esc(e.account)} · ${esc(e.from)}` +
    `${e.type === 'online' ? ' · came online' : ''}` +
    `${e.reason ? ' <i>(' + esc(e.reason) + ')</i>' : ''}</div>`
  ).join('') || '<i>Nothing yet — send a test alert.</i>';
}

/* Tokens get pasted with stray spaces, newlines, or the placeholder word
   "from" in front of them. Strip that before storing. */
const clean = v => v.replace(/\s+/g, ' ').replace(/^from\s+/i, '').trim();

/* ------------------------------------------------------------ auto-save
   There is no Save button: every change is stored the moment it is made. A
   signed-in user's change also goes up to their account, and the pill at the
   top right says "Synced and saved" only when that actually happened. */
const SYNC_KEYS = ['enabled', 'channel', 'waNumber', 'apiKey', 'tgToken', 'tgChatId', 'webhookUrl',
  'privacyMode', 'desktopNotif', 'maxLen', 'maxNotifAgeMins',
  'watchdog', 'watchdogMins', 'heartbeatHours'];
const toastEl = document.getElementById('saveToast');
let toastTimer = 0, saveTimer = 0;

function toast(text, synced) {
  if (!toastEl) return;
  toastEl.textContent = text;
  toastEl.classList.toggle('sync', !!synced);
  toastEl.hidden = false;
  requestAnimationFrame(() => toastEl.classList.add('on'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('on');
    setTimeout(() => { if (!toastEl.classList.contains('on')) toastEl.hidden = true; }, 220);
  }, synced ? 2400 : 1300);
}

const clampNum = (el, min, max, fallback) =>
  Math.max(min, Math.min(max, +el.value || fallback));

function settingsPayload() {
  return {
    channel: channel.value,
    waNumber: waNumber.value.replace(/[^0-9]/g, ''),
    apiKey: apiKey.value.trim(),
    tgToken: clean(tgToken.value),
    tgChatId: clean(tgChatId.value).replace(/[^0-9-]/g, ''),
    webhookUrl: webhookUrl.value.trim(),
    shareInstall: shareInstall.checked,
    maxLen: clampNum(maxLen, 100, 2000, 500),
    maxNotifAgeMins: clampNum(maxNotifAgeMins, 5, 1440, 60),
    enabled: enabled.checked,
    desktopNotif: desktopNotif.checked,
    privacyMode: privacyMode.checked,
    watchdog: watchdog.checked,
    watchdogMins: clampNum(watchdogMins, 5, 240, 20),
    heartbeatHours: clampNum(heartbeatHours, 0, 168, 8),
    replyEnabled: document.getElementById('replyEnabled').checked,
  };
}

async function persistAll(key) {
  await chrome.storage.local.set(settingsPayload());
  const { acctToken } = await chrome.storage.local.get('acctToken');
  if (acctToken && (!key || SYNC_KEYS.includes(key))) {
    toast('Syncing…', true);
    const r = await chrome.runtime.sendMessage({ kind: 'fvn-acct', op: 'sync' }).catch(() => null);
    if (!r?.ok) return toast('Saved · sync will retry', false);
    toast('Synced and saved', true);
    const busy = document.activeElement?.matches?.('input,textarea,select');
    if (r.changed && !busy) refreshFields();
    return;
  }
  toast('Saved');
}

/* Typing is saved 600 ms after the last keystroke; toggles and selects at once. */
const scheduleSave = key => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => persistAll(key), 600);
};
[channel, maxNotifAgeMins, watchdogMins, heartbeatHours].forEach(el =>
  el.addEventListener('change', () => persistAll(el.id)));
[waNumber, apiKey, tgToken, tgChatId, webhookUrl].forEach(el =>
  el.addEventListener('input', () => scheduleSave(el.id)));
[tgToken, tgChatId].forEach(el => el.addEventListener('change', () => persistAll(el.id)));
[enabled, desktopNotif, privacyMode, watchdog, shareInstall, debugMode].forEach(el =>
  el.addEventListener('change', () => persistAll(el.id)));
enabled.addEventListener('change', paintHero);


/* ------------------------------------------------------- unread since check
   Opening this popup is what marks alerts seen. We grab the snapshot first and
   keep it on screen for this popup session, so the numbers are actually
   readable rather than vanishing the instant you look at them. */
async function renderUnseen() {
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-mark-seen' });
  const snap = (r && r.snapshot) || {};
  const entries = Object.entries(snap).filter(([, n]) => n > 0);
  if (!entries.length) { unseen.style.display = 'none'; return; }

  const { accountLabels = {} } = await chrome.storage.local.get('accountLabels');
  const total = entries.reduce((a, [, n]) => a + n, 0);

  unseen.innerHTML =
    `<div class="h">${total} new since you last checked</div>` +
    entries.sort((a, b) => b[1] - a[1]).map(([u, n]) =>
      `<div class="r"><span>${esc(accountLabels[u] || u)}</span><b>${n}</b></div>`
    ).join('') +
    `<div class="f">Cleared — the toolbar badge is reset.</div>`;
  unseen.style.display = 'block';
}

/* ------------------------------------------------------------- diagnostics
   Each finding can carry a one-click fix, so the user isn't told what's wrong
   and then left to work out where the control is. */
const DX_ACTIONS = {
  enable:     { label: 'Turn alerts on',      run: async () => { enabled.checked = true; await persistAll('enabled'); } },
  unmute:     { label: 'Unmute now',          run: async () => { await chrome.storage.local.set({ quietUntil: 0 }); } },
  detect:     { label: 'Detect chat ID',      run: async () => detect.onclick() },
  test:       { label: 'Send test again',     run: async () => test.onclick() },
  purge:      { label: 'Clean it up',         run: async () => chrome.runtime.sendMessage({ kind: 'fvn-purge' }) },
  nodebug:    { label: 'Turn debug off',      run: async () => { debugMode.checked = false; debugMode.onchange(); } },
  openfiverr: { label: 'Open Fiverr inbox',   run: async () => chrome.tabs.create({ url: 'https://www.fiverr.com/inbox' }) }
};

async function runDiagnose() {
  dx.innerHTML = '<div class="dx-head">Checking…</div>';
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-diagnose' });
  if (!r || !r.ok) { dx.innerHTML = '<div class="dx-i fail"><div class="t">Check failed</div></div>'; return; }

  const order = { fail: 0, warn: 1, ok: 2 };
  const items = r.results.sort((a, b) => order[a.level] - order[b.level]);
  const bad = items.filter(i => i.level !== 'ok').length;

  dx.innerHTML =
    `<div class="dx-head">${bad ? bad + ' issue' + (bad > 1 ? 's' : '') + ' found' : 'No problems found'} · v${r.version}</div>` +
    items.map((i, n) => `
      <div class="dx-i ${i.level}">
        <div class="t">${esc(i.title)}</div>
        <div class="d">${esc(i.detail)}</div>
        ${i.action && DX_ACTIONS[i.action]
          ? `<button class="sec-btn" data-dx="${n}">${DX_ACTIONS[i.action].label}</button>` : ''}
      </div>`).join('');

  dx.querySelectorAll('button[data-dx]').forEach(btn => {
    btn.onclick = async () => {
      const item = items[+btn.dataset.dx];
      btn.textContent = 'Working…';
      try { await DX_ACTIONS[item.action].run(); } catch {}
      setTimeout(runDiagnose, 900);
    };
  });
}

diagnose.onclick = runDiagnose;

/* ---------------------------------------------------------------- account */
async function renderAcct() {
  const { acctToken, acctEmail: who } = await chrome.storage.local.get(['acctToken', 'acctEmail']);
  acctIn.style.display = acctToken ? 'block' : 'none';
  acctOut.style.display = acctToken ? 'none' : 'block';
  acctWho.textContent = who || '';
  if (acctToken && document.activeElement !== acctName) {
    const p = await chrome.runtime.sendMessage({ kind: 'fvn-profile' }).catch(() => null);
    if (p && p.ok) acctName.value = p.name || '';
  }
}
// Redraw the fields from storage IN PLACE. A page reload used to throw you back to the Home tab.
async function refreshFields() { fieldsLoaded = false; await load(); await renderAcct(); }

async function acctDo(op, extra) {
  acctMsg.textContent = 'Working…';
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-acct', op, ...extra });
  acctMsg.textContent = r?.ok ? '' : (r?.error || 'Something went wrong.');
  await renderAcct();
  if (r?.ok && op === 'login') await refreshFields();
  return r;
}
acctLogin.onclick = () => acctDo('login', { email: acctEmail.value, password: acctPass.value });
acctRegister.onclick = () => acctDo('register', { email: acctEmail.value, password: acctPass.value });
acctNameSave.onclick = async () => {
  acctMsg.textContent = 'Saving name…';
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-profile', name: acctName.value }).catch(() => null);
  acctMsg.textContent = r?.ok
    ? 'Name saved — it is used on your reviews, including ones already sent.'
    : (r?.error || 'Something went wrong.');
  if (r?.ok) acctName.value = r.name || acctName.value;
};
acctLogout.onclick = () => acctDo('logout');
acctSync.onclick = async () => {
  acctMsg.textContent = 'Syncing…';
  await persistAll();        // whatever is on screen goes up first
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-acct', op: 'sync' });
  if (r?.ok && r.changed) await refreshFields();
  acctMsg.textContent = !r?.ok ? (r?.error || 'Sync failed.')
    : r.pushed ? 'Synced — your changes are on your account.'
    : r.changed ? 'Synced — pulled the latest from your account.'
    : 'Already up to date.';
};
renderAcct();

/* Sign-up prompt: pops up when not signed in. "Maybe later" hides it for 3 days. */
(async () => {
  const { acctToken, acctPromptLater = 0 } = await chrome.storage.local.get(['acctToken', 'acctPromptLater']);
  if (acctToken || Date.now() < acctPromptLater) return;
  acctModal.hidden = false;
  const go = async op => {
    mMsg.textContent = 'Working…';
    const r = await chrome.runtime.sendMessage({ kind: 'fvn-acct', op, email: mEmail.value, password: mPass.value });
    if (r?.ok) { acctModal.hidden = true; await refreshFields(); }
    else mMsg.textContent = r?.error || 'Something went wrong.';
  };
  mRegister.onclick = () => go('register');
  mLogin.onclick = () => go('login');
  mLater.onclick = async () => {
    acctModal.hidden = true;
    await chrome.storage.local.set({ acctPromptLater: Date.now() + 3 * 86400e3 });
  };
})();

// Every change is already synced by persistAll(); opening the popup also syncs,
// so a change made elsewhere shows up straight away.
(async () => {
  const { acctToken } = await chrome.storage.local.get('acctToken');
  if (!acctToken) return;
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-acct', op: 'sync' });
  if (r?.ok && r.changed && !document.activeElement?.matches?.('input,textarea,select')) refreshFields();
})();


/* Reads whatever is in the notification panel right now, ignoring the age
   cutoff and sending nothing. The only way to verify detection when no new
   notification has arrived — old ones prove it just as well. */
scanTest.onclick = async () => {
  scanTest.textContent = 'Reading…';
  scanOut.innerHTML = '';
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-test-scan' });
  scanTest.textContent = '🔍 Test: read my notifications now';

  if (!r?.ok) {
    scanOut.innerHTML = '<div class="dx-i fail"><div class="t">No Fiverr tab open</div>' +
      '<div class="d">Open fiverr.com and try again.</div></div>';
    return;
  }

  const html = r.results.map(res => {
    if (res.error) {
      return `<div class="dx-i warn"><div class="t">Tab not responding</div>
              <div class="d">${esc(res.url)}<br>${esc(res.error)}</div></div>`;
    }
    /* The bell count is what actually triggers notification pings now, so it's
       the first thing to confirm. null means the badge couldn't be located. */
    const bell = res.bellCount === null || res.bellCount === undefined
      ? `<div class="dx-i fail"><div class="t">Bell counter NOT found — ${esc(res.account || 'account')}</div>
         <div class="d">Notification pings can't fire until the badge is located.
         Turn on Debug mode and send the dump.</div></div>`
      : `<div class="dx-i ok"><div class="t">Bell counter found — ${res.bellCount} unread</div>
         <div class="d">You'll be pinged whenever this number goes up.</div></div>`;
    if (!res.rows.length) {
      // No panel rows is normal when the panel is closed. It is NOT a failure —
      // pings come from the bell counter above, which works with it closed.
      return bell + `<div class="dx-i"><div class="t">Panel contents: not shown (optional)</div>
              <div class="d">You don't need the panel open for alerts — the bell counter above is
              what triggers them. Opening the bell only lets this test list what's inside it.</div></div>`;
    }
    const live = res.rows.filter(x => !x.old).length;
    return bell + `<div class="dx-i ok">
        <div class="t">${res.rows.length} found — ${esc(res.account || 'account')}</div>
        <div class="d">${live} would alert now · ${res.rows.length - live} too old
        (over ${res.cutoffMins} min)</div>
      </div>` +
      res.rows.map(x => `
        <div class="dx-i ${x.old ? 'warn' : 'ok'}">
          <div class="t">${esc(x.type.toUpperCase())} · from ${esc(x.from)}${x.old ? ' · too old' : ''}</div>
          <div class="d">${esc(x.text)}
          ${x.age === null ? '<br><i>no timestamp found</i>' : `<br><i>${x.age} min ago</i>`}</div>
        </div>`).join('');
  }).join('');

  scanOut.innerHTML = html;
};

/* --------------------------------------------------------- LYNCH AI ASSISTANT
   Questions are sent with a sanitised snapshot of the extension's state — never
   tokens or keys — so the assistant answers from what is actually wrong rather
   than from the user's description of it. */
(function () {
  const history = [];
  let busy = false, pendingImage = null, greeted = false;

  const bubble = (role, content) => {
    const el = document.createElement('div');
    el.className = 'ai-msg ' + role;
    el.textContent = content;
    aiLog.appendChild(el);
    aiLog.scrollTop = aiLog.scrollHeight;
    return el;
  };

  const typing = () => {
    const el = document.createElement('div');
    el.className = 'ai-typing';
    el.innerHTML = '<i></i><i></i><i></i>';
    aiLog.appendChild(el);
    aiLog.scrollTop = aiLog.scrollHeight;
    return el;
  };

  aiOpen.onclick = () => {
    const showing = aiBox.style.display === 'block';
    aiBox.style.display = showing ? 'none' : 'block';
    if (showing) return;
    if (!greeted) {
      greeted = true;
      bubble('bot', "I can see this extension's settings and its recent delivery log. " +
                    'Describe what went wrong, or attach a screenshot.');
    }
    setTimeout(() => aiText.focus(), 60);
  };
  aiClose.onclick = () => { aiBox.style.display = 'none'; };

  aiChips.addEventListener('click', e => {
    if (!e.target.classList.contains('ai-chip')) return;
    aiText.value = e.target.textContent;
    ask();
  });

  aiText.addEventListener('input', () => {
    aiText.style.height = 'auto';
    aiText.style.height = Math.min(aiText.scrollHeight, 80) + 'px';
  });
  aiText.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); }
  });
  aiSend.onclick = ask;

  aiShot.onclick = async () => {
    aiShot.textContent = 'Capturing…';
    const r = await chrome.runtime.sendMessage({ kind: 'fvn-screenshot' });
    if (r?.ok) {
      pendingImage = r.image;
      aiShot.textContent = '📷 Screenshot attached';
      aiShotNote.textContent = 'Sent with your next message.';
    } else {
      aiShot.textContent = '📷 Attach screenshot';
      aiShotNote.textContent = 'Could not capture this tab.';
    }
  };

  /* ---- applying what the assistant decided to change ----------------------
     Every field is validated here, and the confirmation text is OUR wording,
     never the model's, so nothing unchecked reaches the screen. A malformed
     action is skipped rather than thrown, so one bad entry doesn't block the
     rest. Tokens, chat IDs and keys can never be set this way. */
  const ACTION_FENCE = /```lynch-action\s*([\s\S]*?)```/i;
  const num = (v, lo, hi) => (Number.isFinite(+v) && +v >= lo && +v <= hi ? +v : null);

  // Hides everything from the first ``` onward, so raw JSON never shows.
  function stripFence(text) {
    const at = text.indexOf('```');
    return at === -1 ? text : text.slice(0, at).trimEnd();
  }

  function parseActions(text) {
    const m = text.match(ACTION_FENCE);
    if (!m) return [];
    try { const d = JSON.parse(m[1]); return Array.isArray(d) ? d : [d]; }
    catch { return []; }
  }

  async function applyOne(a) {
    if (!a || typeof a !== 'object' || typeof a.type !== 'string') return null;
    const bool = typeof a.value === 'boolean' ? a.value : null;

    switch (a.type) {
      case 'set_enabled':
        if (bool === null) return null;
        enabled.checked = bool;
        await chrome.storage.local.set({ enabled: bool });
        return bool ? 'Alerts turned on.' : 'Alerts turned off.';

      case 'set_privacy':
        if (bool === null) return null;
        privacyMode.checked = bool;
        await chrome.storage.local.set({ privacyMode: bool });
        return 'Privacy mode ' + (bool ? 'on' : 'off') + '.';

      case 'set_debug':
        if (bool === null) return null;
        debugMode.checked = bool;
        await chrome.storage.local.set({ debugMode: bool });
        return 'Debug mode ' + (bool ? 'on' : 'off') + '.';

      case 'set_desktop_notif':
        if (bool === null) return null;
        desktopNotif.checked = bool;
        await chrome.storage.local.set({ desktopNotif: bool });
        return 'Desktop notifications ' + (bool ? 'on' : 'off') + '.';

      case 'set_watchdog':
        if (bool === null) return null;
        await chrome.storage.local.set({ watchdog: bool });
        return 'Offline warnings ' + (bool ? 'on' : 'off') + '.';

      case 'mute': {
        const h = num(a.hours, 1, 24);
        if (h === null) return null;
        await chrome.storage.local.set({ quietUntil: Date.now() + h * 3600e3 });
        return 'Muted for ' + h + ' hour' + (h > 1 ? 's' : '') + '.';
      }

      case 'unmute':
        await chrome.storage.local.set({ quietUntil: 0 });
        return 'Unmuted.';

      case 'set_account_label': {
        const u = String(a.username || '').trim();
        const l = String(a.label || '').trim().slice(0, 40);
        if (!/^[A-Za-z0-9_.-]{3,40}$/.test(u) || !l) return null;
        const { accountLabels = {} } = await chrome.storage.local.get('accountLabels');
        accountLabels[u] = l;
        await chrome.storage.local.set({ accountLabels });
        labelKeys = '';                         // force the label rows to redraw
        return 'Named ' + u + ' "' + l + '".';
      }

      case 'set_max_len': {
        const n = num(a.chars, 100, 2000);
        if (n === null) return null;
        maxLen.value = n;
        await chrome.storage.local.set({ maxLen: n });
        return 'Alerts now show up to ' + n + ' characters.';
      }

      case 'set_notif_age': {
        const n = num(a.minutes, 5, 1440);
        if (n === null) return null;
        maxNotifAgeMins.value = n;
        await chrome.storage.local.set({ maxNotifAgeMins: n });
        return 'Ignoring notifications older than ' + n + ' minutes.';
      }

      case 'purge_phantoms': {
        const r = await chrome.runtime.sendMessage({ kind: 'fvn-purge' });
        return r?.removed
          ? 'Cleaned up ' + r.removed + ' leftover account entr' + (r.removed > 1 ? 'ies' : 'y') + '.'
          : 'Nothing left to clean up.';
      }

      case 'send_test': {
        const r = await chrome.runtime.sendMessage({ kind: 'fvn-test' });
        return r?.ok ? 'Sent a test alert.' : 'Test failed: ' + (r?.reason || 'unknown');
      }

      case 'check_update': {
        const r = await chrome.runtime.sendMessage({ kind: 'fvn-check-update' });
        await renderUpdate();
        return r?.available ? 'Update available: v' + r.version + '.' : "You're on the latest version.";
      }

      default:
        return null;
    }
  }

  async function applyActions(text) {
    const acts = parseActions(text).slice(0, 8);
    const done = [];
    for (const a of acts) {
      try { const s = await applyOne(a); if (s) done.push(s); } catch {}
    }
    if (done.length) { await refreshFields(); chrome.runtime.sendMessage({ kind: 'fvn-acct', op: 'sync' }); }
    return done;
  }

  async function ask() {
    const q = aiText.value.trim();
    if (!q || busy) return;

    busy = true;
    aiSend.disabled = true;
    aiText.value = '';
    aiText.style.height = 'auto';
    aiChips.style.display = 'none';

    bubble('me', pendingImage ? q + '  [screenshot attached]' : q);
    history.push({ role: 'user', content: q });
    const dots = typing();

    const image = pendingImage;
    pendingImage = null;
    aiShot.textContent = '📷 Attach screenshot';
    aiShotNote.textContent = '';

    const r = await chrome.runtime.sendMessage({ kind: 'fvn-ai', messages: history, image });
    dots.remove();

    const full = r?.reply || 'No response.';
    // The action block is hidden from the chat — the user sees the sentence,
    // not the JSON behind it.
    bubble(r?.ok ? 'bot' : 'err', (r?.ok ? stripFence(full) : full) || 'Done.');

    if (r?.ok) {
      history.push({ role: 'assistant', content: full });
      const done = await applyActions(full);
      if (done.length) {
        const el = bubble('bot', '✓ ' + done.join(' '));
        el.style.borderColor = 'var(--gold)';
        el.style.color = 'var(--gold)';
      }
    }

    busy = false;
    aiSend.disabled = false;
    aiText.focus();
  }
})();

/* ---------------------------------------------------------------- updates */
async function renderUpdate() {
  const local = chrome.runtime.getManifest().version;
  const { fvnUpdate = {} } = await chrome.storage.local.get('fvnUpdate');
  verLine.textContent = 'Installed version ' + local;

  if (fvnUpdate.available && fvnUpdate.version) {
    upVer.textContent = fvnUpdate.version;
    upVer2.textContent = fvnUpdate.version;
    upNotes.textContent = fvnUpdate.notes || '';
    upLink.href = fvnUpdate.url || '#';
    // "Full instructions" and the site link both derive from the URL the
    // release advertised, so they follow the site if it ever moves.
    try {
      const origin = new URL(fvnUpdate.url).origin;
      upHelp.href = origin + '/#updates';
      siteLink.href = origin;
      upHelp.hidden = false;
    } catch {
      upHelp.hidden = true;
    }
    updateBanner.style.display = 'block';
  } else {
    updateBanner.style.display = 'none';
  }
}

/* One click puts the zip in Downloads — no browser tab, no right-click-save.
   Chrome won't let an extension replace its own files, so step 2 stays manual,
   but the reload button removes the trip to chrome://extensions. */
upGet.onclick = async () => {
  upGet.textContent = 'Downloading…';
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-download-update' });
  upGet.textContent = r?.ok ? 'Saved to Downloads ✓' : 'Failed — use the link below';
  setTimeout(async () => {
    const { fvnUpdate = {} } = await chrome.storage.local.get('fvnUpdate');
    if (!fvnUpdate.available) return;
    upGet.innerHTML = '1 · Download v<span id="upVer2"></span>';
    const span = document.getElementById('upVer2');
    if (span) span.textContent = fvnUpdate.version || '';
  }, 5000);
};

upReload.onclick = async () => {
  upReload.textContent = 'Reloading…';
  await chrome.runtime.sendMessage({ kind: 'fvn-reload-extension' });
};

checkUp.onclick = async () => {
  checkUp.textContent = 'Checking…';
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-check-update' });
  await renderUpdate();
  checkUp.textContent = r?.ok
    ? (r.available ? 'Update found!' : "You're up to date")
    : 'Check failed';
  setTimeout(() => (checkUp.textContent = 'Check for update'), 3500);
};

copyDebug.onclick = async () => {
  const { fvnDebug = [] } = await chrome.storage.local.get('fvnDebug');
  await navigator.clipboard.writeText(JSON.stringify(fvnDebug, null, 2));
  copyDebug.textContent = `Copied ${fvnDebug.length}`;
  setTimeout(() => (copyDebug.textContent = 'Copy debug data'), 2500);
};

clearDebug.onclick = async () => {
  await chrome.storage.local.set({ fvnDebug: [] });
  clearDebug.textContent = 'Cleared';
  setTimeout(() => (clearDebug.textContent = 'Clear'), 1500);
};

detect.onclick = async () => {
  detect.textContent = 'Detecting…';
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-tg-detect' });
  if (r?.ok) {
    tgChatId.value = r.chatId;
    detect.textContent = `Found: ${r.name}`;
  } else {
    detect.textContent = 'Failed';
    log.innerHTML = `<div class="bad">${esc(r?.reason || 'unknown')}</div>` + log.innerHTML;
  }
  setTimeout(() => (detect.textContent = 'Detect chat ID'), 6000);
};

test.onclick = async () => {
  const lbl = document.getElementById('testLbl') || test;
  lbl.textContent = 'Sending…';
  const r = await chrome.runtime.sendMessage({ kind: 'fvn-test' });
  lbl.textContent = r?.ok ? 'Sent ✓' : 'Failed: ' + (r?.reason || '?');
  setTimeout(() => (lbl.textContent = 'Send a test'), 4000);
};

mute.onclick = async () => {
  await chrome.storage.local.set({ quietUntil: Date.now() + 3600e3 });
  (document.getElementById('muteLbl') || mute).textContent = 'Muted for 1 hour';
};

load();
renderUpdate();
renderUnseen();
setInterval(load, 5000);

/* ------------------------------------------------- studio banner (remote)
   The studio publishes a short notice from the admin page; background keeps
   the latest one in fvnBanner. "✕" remembers the notice id, so dismissing it
   keeps it gone for that notice only — the next notice shows again. */
async function renderStudioBanner() {
  const [s, seen] = await Promise.all([
    chrome.storage.local.get('fvnBanner'),
    chrome.storage.local.get('fvnBannerSeen')
  ]);
  const b = s.fvnBanner;
  const box = document.getElementById('studioBanner');
  if (!box) return;
  if (!b || !b.text || b.id === (seen.fvnBannerSeen || '')) { box.style.display = 'none'; return; }
  document.getElementById('sbTitle').textContent = b.title || 'From the studio';
  document.getElementById('sbText').textContent = b.text;
  const a = document.getElementById('sbLink');
  let href = '';
  try { const u = new URL(String(b.link || '')); if (u.protocol === 'https:') href = u.href; } catch {}
  if (href) { a.href = href; a.textContent = b.label || 'Learn more'; a.hidden = false; }
  else a.hidden = true;
  box.style.display = 'block';
}
document.getElementById('sbClose').onclick = async () => {
  const { fvnBanner } = await chrome.storage.local.get('fvnBanner');
  if (fvnBanner && fvnBanner.id) await chrome.storage.local.set({ fvnBannerSeen: fvnBanner.id });
  document.getElementById('studioBanner').style.display = 'none';
};
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === 'local' && (ch.fvnBanner || ch.fvnBannerSeen)) renderStudioBanner();
});
renderStudioBanner();
chrome.runtime.sendMessage({ kind: 'fvn-announce-check' }).catch(() => {});


/* ------------------------------------------------------- reply from Telegram */
(function () {
  const $ = id => document.getElementById(id);
  const USER_OK = u => /^[A-Za-z0-9_.-]{3,40}$/.test(u) && !['unknown', 'unidentified', 'system'].includes(u.toLowerCase());

  async function renderReply() {
    const s = await chrome.storage.local.get({ replyEnabled: true, replyAccounts: {}, replyMode: 'test',
      replyConfirm: true, fvnAccounts: {}, accountLabels: {} });
    $('replyEnabled').checked = s.replyEnabled;
    $('replyBody').style.display = 'none';                       // one switch only: no per-account ticks, modes or tests
    $('replyMode').value = s.replyMode;
    $('replyConfirm').checked = s.replyConfirm;

    const box = $('replyAccts');
    box.textContent = '';
    const users = Object.keys(s.fvnAccounts).filter(USER_OK);
    if (!users.length) {
      const d = document.createElement('div'); d.className = 'lbl-empty';
      d.textContent = 'No accounts seen yet. Open a Fiverr tab.'; box.appendChild(d); return;
    }
    users.forEach(u => {
      const row = document.createElement('div'); row.className = 'row';
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = 'ra_' + u; cb.checked = !!s.replyAccounts[u];
      cb.onchange = async () => {
        const cur = (await chrome.storage.local.get({ replyAccounts: {} })).replyAccounts;
        cur[u] = cb.checked;
        await chrome.storage.local.set({ replyAccounts: cur });
      };
      const lb = document.createElement('label'); lb.htmlFor = cb.id;
      lb.textContent = s.accountLabels[u] ? s.accountLabels[u] + ' (' + u + ')' : u;
      row.append(cb, lb); box.appendChild(row);
    });
  }

  $('replyEnabled').onchange = async () => {
    const on = $('replyEnabled').checked;
    if (on) {
      $('replyMsg').textContent = 'Setting up…';
      const r = await chrome.runtime.sendMessage({ kind: 'fvn-reply-setup' });
      if (!r?.ok) {
        $('replyEnabled').checked = false;
        $('replyMsg').textContent = r?.error || 'Could not turn it on.';
        return;
      }
      $('replyMsg').textContent = 'On. Under each buyer alert in Telegram you now get a ↩️ Reply button.';
    } else {
      $('replyMsg').textContent = '';
    }
    await persistAll('replyEnabled');
    renderReply();
    if (on) setTimeout(showReplyStatus, 1500);
  };

  /* What the extension can actually see right now, in plain words. */
  async function showReplyStatus() {
    const s = await chrome.runtime.sendMessage({ kind: 'fvn-reply-status' });
    if (!s || !s.enabled) return;
    const st = s.state || {};
    const ago = st.at ? Math.max(0, Math.round((Date.now() - st.at) / 1000)) + ' s ago' : 'not checked yet';
    const lines = {
      'signed-out': 'Replies are on, but you are not signed in to your extension account. Sign in above.',
      'no-telegram': 'Replies are on, but Telegram is not set up here (bot token and chat ID).',
      'no-fiverr-tab': 'Replies are on, but no Fiverr tab is open in this browser. Open your Fiverr inbox and keep the tab open.',
      'update-required': 'Replies are paused — this build has been retired. Update the extension from the site to use them again.',
      'error': 'Replies are on, but the relay answered with an error: ' + (st.error || 'unknown') + '.',
      'ok': 'Replies are ready. Listening for: ' + ((st.accounts || []).join(', ') || '—') + ' (checked ' + ago + ').'
    };
    $('replyMsg').textContent = lines[st.state] || 'Replies are on. Checking… reopen this page in a minute for the status.';
  }
  $('replyMode').onchange = () => chrome.storage.local.set({ replyMode: $('replyMode').value });
  $('replyConfirm').onchange = () => chrome.storage.local.set({ replyConfirm: $('replyConfirm').checked });

  $('replyCheck').onclick = async () => {
    $('replyMsg').textContent = 'Looking…';
    const r = await chrome.runtime.sendMessage({ kind: 'fvn-reply-composer-test' });
    $('replyMsg').textContent = !r?.ok ? (r?.error || 'No answer.')
      : 'Account: ' + r.account + '\nMessage box: ' + r.message_box + '\nSend button: ' + r.send_button +
        '\nBest matches: ' + (r.top_candidates.join('  |  ') || 'none');
  };

  renderReply();
  showReplyStatus();
})();


/* Studio maintenance: while ON the whole page is replaced by the maintenance screen (no home, no settings). */
(function () {
  const scr = document.getElementById('maintScreen');
  if (!scr) return;
  const show = m => {
    const on = !!(m && m.on);
    document.body.classList.toggle('maint', on);
    scr.hidden = !on;
    if (on && m.msg) document.getElementById('maintMsg').textContent = m.msg;
    const upd = on && m.kind === 'update';                         // "update required" instead of "maintenance"
    document.getElementById('maintTitle').textContent = upd ? '⬆️ UPDATE REQUIRED' : '🔧 UNDERGOING MAINTENANCE';
    document.getElementById('maintSteps').hidden = !upd;
    document.getElementById('maintDl').hidden = !upd;
    document.getElementById('maintSub').hidden = upd;
  };
  chrome.storage.local.get('fvnMaint', d => show(d.fvnMaint));
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.fvnMaint) show(ch.fvnMaint.newValue); });
})();


/* "Advanced settings" opens the full-page dashboard in a new tab. */
(function () {
  ['openAdv', 'openAdv2'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
  });
  const oi = document.getElementById('openInbox');
  if (oi) oi.onclick = () => chrome.tabs.create({ url: 'https://www.fiverr.com/inbox' });
})();

/* Eye icon on password fields: show / hide what you typed. */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-eye]');
  if (!b) return;
  const inp = b.parentElement.querySelector('input');
  if (!inp) return;
  const show = inp.type === 'password';
  inp.type = show ? 'text' : 'password';
  b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  b.title = show ? 'Hide password' : 'Show password';
  b.querySelector('.e-on').hidden = show;
  b.querySelector('.e-off').hidden = !show;
  inp.focus();
});
