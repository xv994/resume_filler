// constants.js
// 统一的存储 Key 与通用常量，避免散落字符串

export const STORAGE_KEYS = {
  BLOCKS: 'cv_resume_blocks',
  FEATURE_ENABLED: 'cv_resume_feature_enabled',
  HIDE_DELAY: 'cv_resume_panel_hide_delay',
  PIN_HIDE_MODE: 'cv_resume_pin_hide_mode',
  PANEL_LAYOUT: 'cv_resume_panel_layout'
};

export const DEFAULTS = {
  FEATURE_ENABLED: false,
  HIDE_DELAY: 800,
  PIN_HIDE_MODE: 'never', // 'close-only' | 'never'
  PANEL_LAYOUT: 'single' // 'single' | 'double'
};

export const BADGE = {
  TEXT_ON: 'ON',
  TEXT_OFF: 'OFF'
};
