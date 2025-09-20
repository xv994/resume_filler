// background.js - service worker
// 职责：
// 1. 初始化存储默认值
// 2. 维护功能开关徽章显示
// 3. 处理 popup / settings / content script 消息
// 4. 转发填充请求到活动标签页内容脚本

import { STORAGE_KEYS, DEFAULTS, BADGE } from './constants.js';

chrome.runtime.onInstalled.addListener(() => {
  console.log('[CV Resume Filler] 扩展已安装');
  ensureFeatureFlagInitialized();
  updateBadge();
});

const FEATURE_FLAG_KEY = STORAGE_KEYS.FEATURE_ENABLED;
const HIDE_DELAY_KEY = STORAGE_KEYS.HIDE_DELAY;

async function ensureFeatureFlagInitialized() {
  const obj = await chrome.storage.local.get([FEATURE_FLAG_KEY, HIDE_DELAY_KEY]);
  const toSet = {};
  if (typeof obj[FEATURE_FLAG_KEY] === 'undefined') toSet[FEATURE_FLAG_KEY] = DEFAULTS.FEATURE_ENABLED;
  if (typeof obj[HIDE_DELAY_KEY] === 'undefined') toSet[HIDE_DELAY_KEY] = DEFAULTS.HIDE_DELAY;
  if (Object.keys(toSet).length) await chrome.storage.local.set(toSet);
}

async function updateBadge() {
  const obj = await chrome.storage.local.get([FEATURE_FLAG_KEY]);
  const enabled = !!obj[FEATURE_FLAG_KEY];
  chrome.action.setBadgeText({ text: enabled ? BADGE.TEXT_ON : BADGE.TEXT_OFF });
  chrome.action.setBadgeBackgroundColor({ color: enabled ? '#2563eb' : '#64748b' });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[FEATURE_FLAG_KEY]) {
    updateBadge();
  }
});

// 接收来自 popup 的开关切换
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'TOGGLE_FEATURE_FLAG') {
    chrome.storage.local.get([FEATURE_FLAG_KEY]).then(obj => {
      const next = !obj[FEATURE_FLAG_KEY];
      chrome.storage.local.set({ [FEATURE_FLAG_KEY]: next }).then(() => {
        sendResponse({ ok: true, enabled: next });
      });
    });
    return true; // async
  } else if (msg?.type === 'GET_FEATURE_FLAG') {
    chrome.storage.local.get([FEATURE_FLAG_KEY]).then(obj => {
      sendResponse({ ok: true, enabled: !!obj[FEATURE_FLAG_KEY] });
    });
    return true;
  } else if (msg?.type === 'GET_SETTINGS') {
    chrome.storage.local.get([HIDE_DELAY_KEY]).then(obj => {
      sendResponse({ ok: true, hideDelay: obj[HIDE_DELAY_KEY] });
    });
    return true;
  } else if (msg?.type === 'OPEN_SETTINGS') {
    chrome.tabs.create({ url: chrome.runtime.getURL('settings.html') });
    sendResponse({ ok: true });
    return true;
  }
});

// 图标点击：直接打开 popup（MV3 默认行为）；保持空监听以便未来扩展
chrome.action.onClicked.addListener(() => {
  // 保留占位：有需要可在此加入其它快捷交互
});

// 消息路由：panel -> contentScript
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'FILL_CONTENT_REQUEST') {
    // 转发给当前 tab 的 contentScript
    if (sender.tab) {
      chrome.tabs.sendMessage(sender.tab.id, msg, sendResponse);
      return true; // 异步响应
    } else {
      // 没有 sender.tab，发送到激活 tab
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) {
          chrome.tabs.sendMessage(tabs[0].id, msg, sendResponse);
        }
      });
      return true;
    }
  }
});
