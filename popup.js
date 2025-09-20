import { STORAGE_KEYS } from './constants.js';

const toggleBtn = document.getElementById('toggleFeatureBtn');
const manageBtn = document.getElementById('openManageBtn');
const settingsBtn = document.getElementById('openSettingsBtn');

async function queryFlag() {
  const res = await chrome.runtime.sendMessage({ type: 'GET_FEATURE_FLAG' });
  return !!res.enabled;
}

function renderToggle(state) {
  toggleBtn.textContent = state ? '已开启：点击关闭' : '已关闭：点击开启';
  toggleBtn.classList.toggle('primary', state);
}

toggleBtn.addEventListener('click', async () => {
  toggleBtn.disabled = true;
  try {
    const res = await chrome.runtime.sendMessage({ type: 'TOGGLE_FEATURE_FLAG' });
    renderToggle(res.enabled);
  } finally {
    toggleBtn.disabled = false;
  }
});

manageBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('manage.html') });
});

settingsBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('settings.html') });
});

(async () => { renderToggle(await queryFlag()); })();

