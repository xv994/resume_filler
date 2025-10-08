import { STORAGE_KEYS, DEFAULTS } from './constants.js';
const HIDE_DELAY_KEY = STORAGE_KEYS.HIDE_DELAY;
const PANEL_LAYOUT_KEY = STORAGE_KEYS.PANEL_LAYOUT;

const hideDelayInput = document.getElementById('hideDelayInput');
const saveBtn = document.getElementById('saveBtn');
const saveStatus = document.getElementById('saveStatus');
const backBtn = document.getElementById('backBtn');
const resetSizeBtn = document.getElementById('resetSizeBtn');
const resetSizeStatus = document.getElementById('resetSizeStatus');
const layoutRadios = Array.from(document.querySelectorAll('input[name="layoutMode"]'));

function syncLayoutActive() {
  layoutRadios.forEach(radio => {
    const label = radio.closest('.radio-option');
    if (label) {
      label.classList.toggle('active', radio.checked);
    }
  });
}

layoutRadios.forEach(radio => {
  radio.addEventListener('change', syncLayoutActive);
});

function load() {
  chrome.storage.local.get([HIDE_DELAY_KEY, PANEL_LAYOUT_KEY], obj => {
    const v = typeof obj[HIDE_DELAY_KEY] === 'number' ? obj[HIDE_DELAY_KEY] : DEFAULTS.HIDE_DELAY;
    hideDelayInput.value = v;
    const layoutValue = (obj[PANEL_LAYOUT_KEY] === 'double' || obj[PANEL_LAYOUT_KEY] === 'single') ? obj[PANEL_LAYOUT_KEY] : DEFAULTS.PANEL_LAYOUT;
    const target = layoutRadios.find(r => r.value === layoutValue);
    if (target) {
      target.checked = true;
    }
    syncLayoutActive();
  });
}

function save() {
  let v = parseInt(hideDelayInput.value, 10);
  if (isNaN(v) || v < 0) v = 0;
  if (v > 5000) v = 5000;
  const layoutValue = (layoutRadios.find(r => r.checked)?.value === 'double') ? 'double' : 'single';
  chrome.storage.local.set({
    [HIDE_DELAY_KEY]: v,
    [PANEL_LAYOUT_KEY]: layoutValue
  }, () => {
    saveStatus.style.display = 'inline';
    setTimeout(() => { saveStatus.style.display = 'none'; }, 1500);
  });
}

saveBtn.addEventListener('click', save);
backBtn.addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('manage.html') });
});

resetSizeBtn?.addEventListener('click', () => {
  chrome.storage.local.remove(['__cv_resume_panel_size'], () => {
    resetSizeStatus.style.display = 'inline';
    setTimeout(() => { resetSizeStatus.style.display = 'none'; }, 1500);
  });
});

syncLayoutActive();
load();
