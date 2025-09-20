# CV Resume Filler 浏览器扩展

一个用于在招聘/简历网站快速填充个人简历信息的 Chrome / Edge 扩展。支持在管理页维护“信息块”，开启功能后点击页面输入框会出现浮动选择面板，选择信息块即可自动填充到当前页面用户选中的输入框或可编辑区域。

## 功能
- Popup 中开启/关闭 功能开关
- 管理页新增 / 编辑 / 删除 / 搜索 信息块
- 浮动面板（点击页面输入框后鼠标旁出现）快速选择并填充
- 信息本地存储 (chrome.storage.local)
- 支持 input / textarea / contenteditable 元素
- 高亮当前目标输入区域
- 自定义浮动面板鼠标移出自动关闭延迟（设置页）
- 导入 / 导出 信息块（JSON）进行备份 / 迁移

## 安装调试
1. 克隆本仓库或下载源码
2. Chrome / Edge 打开：`chrome://extensions/` 或 `edge://extensions/`
3. 开启“开发者模式”
4. 选择“加载已解压的扩展程序”并指向 `extension` 目录
5. 点击扩展图标打开 Popup，开启功能

## 使用步骤
1. 点击扩展图标 -> 开启功能
2. 点击“管理信息块”进入管理页，新增若干信息块（如“自我介绍”“项目经历-项目A”等）
3. 返回任意填写页面，点击一个输入框（或可编辑区域）
4. 出现浮动面板后点击信息块，即可填充
5. 在“设置”页面可调整浮动面板自动关闭延迟
6. 如需备份：管理页点击“导出”；迁移到另一台机器：在目标浏览器安装后打开管理页点击“导入”选择此前导出的 JSON

## 项目结构（简化后）
```
extension/
  manifest.json
  background.js
  contentScript.js
  storage.js
  constants.js
  popup.html / popup.css / popup.js
  manage.html / manage.js / panel.css (复用样式)
  settings.html / settings.js
  assets/ 图标
```

## 未来改进（TODO）
- 分类、标签与搜索
- 支持多语言模板
- 支持富文本 (Markdown) + 复制 / 一键插入多段
- 可选云同步（Chrome 同步存储 / 自建后端）
- （已完成）导入 / 导出 JSON 备份
- 填充策略（追加、覆盖、光标位置插入）可配置
- 表单自动识别批量匹配字段
- 暗色模式

## 许可
MIT
