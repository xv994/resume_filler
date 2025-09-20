import { STORAGE_KEYS, DEFAULTS } from './constants.js';
const HIDE_DELAY_KEY = STORAGE_KEYS.HIDE_DELAY;

const hideDelayInput = document.getElementById('hideDelayInput');
const saveBtn = document.getElementById('saveBtn');
const saveStatus = document.getElementById('saveStatus');
const backBtn = document.getElementById('backBtn');

function load() {
  chrome.storage.local.get([HIDE_DELAY_KEY], obj => {
    const v = typeof obj[HIDE_DELAY_KEY] === 'number' ? obj[HIDE_DELAY_KEY] : DEFAULTS.HIDE_DELAY;
    hideDelayInput.value = v;
  });
}

function save() {
  let v = parseInt(hideDelayInput.value, 10);
  if (isNaN(v) || v < 0) v = 0;
  if (v > 5000) v = 5000;
  chrome.storage.local.set({ [HIDE_DELAY_KEY]: v }, () => {
    saveStatus.style.display = 'inline';
    setTimeout(() => { saveStatus.style.display = 'none'; }, 1500);
  });
}

saveBtn.addEventListener('click', save);
backBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('manage.html') });
});

load();
