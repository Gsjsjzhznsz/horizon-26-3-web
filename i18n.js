/* i18n.js — Quartz Sunrise 26.3 Web 多语言国际化、游戏语言同步、资源一键翻译与模组半包检测 */
(function () {
  'use strict';

  const LS_LANG = 'sr_ui_lang';
  const LS_SYNC_GAME = 'sr_sync_game_lang';
  const LS_TR_CACHE = 'sr_tr_cache_v1';
  const TR_CACHE_MAX = 400;

  const LOCALES = {
    zh_cn: { label: '简体中文', html: 'zh-CN', posix: 'zh_CN.UTF-8', tr: 'zh-CN' },
    zh_tw: { label: '繁體中文', html: 'zh-TW', posix: 'zh_TW.UTF-8', tr: 'zh-TW' },
    en_us: { label: 'English',  html: 'en-US', posix: 'en_US.UTF-8', tr: 'en' },
    ja_jp: { label: '日本語',   html: 'ja-JP', posix: 'ja_JP.UTF-8', tr: 'ja' },
    ko_kr: { label: '한국어',   html: 'ko-KR', posix: 'ko_KR.UTF-8', tr: 'ko' },
  };

  const DICT = {
    zh_cn: {
      // 通用
      'lang.auto': '自动（跟随浏览器）',
      'lang.label': '界面与游戏语言',
      'lang.desc': '实时切换启动器语言，并在启动时自动同步游戏内语言',
      'lang.sync_label': '自动同步游戏内语言',
      'lang.sync_desc': '开启后，切换网页语言将同步写入 options.txt 的 lang 配置',
      'lang.switched': '语言已切换为 {lang}',
      'lang.synced_hint': '语言已切换为 {lang}（已同步至游戏 options.txt，下次启动生效）',

      // HUD
      'hud.log': '日志',
      'hud.chat': '聊天',
      'hud.cam': '切换视角',
      'hud.menu': '返回主页 / 菜单',
      'hud.fs': '全屏',
      'hud.market': '下载中心',
      'hud.inv': '背包',

      // 侧边栏
      'nav.home': '主页',
      'nav.download': '下载中心',
      'nav.resources': '模组与资源',
      'nav.settings': '高级设置',
      'nav.logs': '运行日志',
      'nav.about': '关于',

      // 主页
      'home.sub': 'Rust 原生 Minecraft 客户端 WebAssembly 移植版 · 支持 WebGPU 硬件渲染、.smod / .hmod 双格式模组与 Quartz 风格高级引擎配置。',
      'home.preset_label': '一键性能预设',
      'preset.mobile_smooth': '移动端流畅',
      'preset.balanced': '均衡',
      'preset.quality': '高画质',
      'home.launch': '启动 Sunrise 26.3',
      'home.resume': '返回游戏画面',
      'home.booting': '正在启动引擎…',
      'home.launch_hint': '点击后加载 WASM 引擎并进入游戏',
      'home.stat_mods_title': '模组系统 (.smod + .hmod)',
      'home.stat_mods_desc': '支持 Sunrise .smod 与 Horizon / NCLR .hmod 同时加载与单独启停',
      'home.stat_dl_title': '下载中心',
      'home.stat_dl_desc': '聚合 Sunrise、Horizon、NCLR 模组源与 Modrinth 资源包 / 光影包',
      'home.stat_opt_title': '引擎高级配置',
      'home.stat_opt_desc': '直接读写 options.txt / sunrise-graphics.txt / sunrise-extras.txt',
      'home.drop_title': '本地快速导入',
      'home.drop_sub': '支持 .smod / .hmod / .zip / .tar.gz（自动识别并持久化）',
      'home.drop_cta': '拖入模组或资源包文件到此处，或点击',
      'home.drop_pick': '选择文件',
      'home.upload_none': '尚未导入本地文件',

      // 资源管理页
      'res.tab_mods': '模组 (.smod / .hmod)',
      'res.tab_packs': '资源包',
      'res.tab_shaders': '光影包',
      'res.import_btn': '导入本地文件',
      'res.go_dl_btn': '前往下载中心',
      'res.hint_mods': '已装模组持久化于 sunrise-mods/ 与 sunrise-mods.txt，支持 .smod 与 .hmod 同时加载与单独启停；修改后下次启动生效。',
      'res.hint_packs': '已装资源包持久化于 resourcepacks/，进入游戏后可在「选项 → 资源包」中调整加载顺序。',
      'res.hint_shaders': '已装光影包持久化于 shaderpacks/，点击「设为当前光影」将直接写入 sunrise-graphics.txt。',
      'res.loading': '正在读取本地文件…',
      'res.empty_mods': '尚未安装任何模组，可前往「下载中心」一键安装或点击右上角导入本地 .smod / .hmod 文件。',
      'res.empty_packs': '尚未安装任何资源包，可前往「下载中心」浏览 Modrinth 资源包，或点击右上角导入本地 .zip。',
      'res.empty_shaders': '尚未安装任何光影包，可前往「下载中心」浏览 Modrinth 光影包，或点击右上角导入本地 .zip。',
      'res.delete': '删除',
      'res.folder_pack': '文件夹包',
      'res.current_shader': '当前光影',
      'res.set_shader': '设为当前光影',
      'res.unset_shader': '取消光影',
      'res.wasm_isolated': 'WASM 已隔离',
      'res.wasm_linked': 'WASM 已链接 (ABI v{abi} · {hooks} 钩子)',
      'res.wasm_failed': 'WASM 链接失败',

      // 高级设置
      'opt.tab_video': '画面',
      'opt.tab_perf': '性能',
      'opt.tab_effects': '特效与光影',
      'opt.tab_extras': '增强功能',
      'opt.tab_shell': '外观与语言',
      'opt.reload': '重新读取',
      'opt.save': '保存配置',
      'opt.wipe_all': '重置所有数据',
      'opt.preset_strip': '快捷预设：',
      'opt.dirty': '未保存更改',
      'opt.theme_title': '界面主题',
      'opt.theme_desc': '即时切换，灵感源自 Quartz Launcher',
      'opt.sens_title': '触屏视角灵敏度',
      'opt.ctrl_title': '触屏虚拟控件',
      'opt.ctrl_desc': '摇杆与按键显示策略',
      'opt.ctrl_auto': '自动（触屏设备显示）',
      'opt.ctrl_on': '始终显示',
      'opt.ctrl_off': '隐藏',
      'opt.fs_title': '全屏显示',
      'opt.fs_desc': '浏览器全屏模式',
      'opt.reset_shell_title': '恢复壳层默认设置',
      'opt.reset_shell_desc': '重置灵敏度、触控、主题与语言',
      'opt.reset_shell_btn': '恢复默认',
      'opt.wipe_title': '重置所有本地数据',
      'opt.wipe_desc': '彻底清空存档、已装模组/资源包、设置、缓存与 Service Worker 并刷新',

      // 日志与关于
      'logs.title': '引擎与壳层实时日志',
      'logs.copy': '复制日志',
      'logs.clear': '清空',
      'about.sub': '基于 Sunrise 26.3 (Rust) 引擎深度移植的浏览器原生 WebAssembly 版本 · 非 Mojang / Microsoft 官方产品',
      'about.env_title': '当前运行环境实时体检',
      'about.copy_env': '复制环境信息',
      'about.copied': '已复制 ✓',
      'about.wipe_vfs': '重置所有数据（含 VFS）',
      'about.sources_title': '已聚合模组与资源源',
      'about.repo_title': '项目仓库与开源致谢',
      'about.modal_title': '关于 Quartz Sunrise 26.3 Web',
      'about.close': '关闭',

      // 引导与错误
      'boot.title': '正在启动 Sunrise 26.3',
      'boot.init': '正在初始化 WASM 引擎…',
      'boot.retry': '重试',
      'boot.view_log': '查看日志 ▾',
      'boot.back_home': '返回主页 →',
      'err.title': '错误',
      'err.retry': '刷新重试',
      'err.close': '关闭',

      // 下载中心
      'mk.tab_mods': 'Rust 模组 (.smod/.hmod)',
      'mk.tab_packs': '资源包',
      'mk.tab_shaders': '光影包',
      'mk.tab_favs': '收藏',
      'mk.refresh': '刷新源',
      'mk.close': '关闭',
      'mk.search_ph': '搜索模组 / 资源包 / 光影包…',
      'mk.plat_all': '全部聚合',
      'mk.plat_inst': '仅看可直装',
      'mk.plat_safe': '隐藏桌面半包',
      'mk.ver_all': '全部版本',
      'mk.sort_downloads': '按下载量',
      'mk.sort_relevance': '按相关度',
      'mk.sort_updated': '按最近更新',
      'mk.sort_newest': '按最新发布',
      'mk.sort_name': '按名称',
      'mk.ready': '准备就绪',
      'mk.empty_fav': '还没有收藏任何项目，点击卡片上的“收藏”即可加入。',
      'mk.empty': '暂无匹配项目，可尝试更换搜索词或点击“刷新源”。',
      'mk.no_desc': '暂无简介',
      'mk.installed': '已装',
      'mk.choose_ver': '选择版本',
      'mk.manage_reinstall': '管理/重装',
      'mk.view_install': '查看与安装',
      'mk.fav': '☆ 收藏',
      'mk.faved': '★ 已收藏',
      'mk.back': '← 返回列表',
      'mk.author': '作者：',
      'mk.avail_vers': '可用版本',
      'mk.install': '安装',
      'mk.dl_install': '下载并安装',
      'mk.enable_aot': '一键启用',
      'mk.aot_title': 'AOT 内置模组（已编入 WASM）',
      'mk.aot_desc': '点击启用后将在下次启动时加载',
      'mk.no_archive': '该模组暂无可直接下载的归档（可能为原生源码模组）。',
      'mk.loading_vers': '正在加载 Modrinth 版本列表…',
      'mk.no_vers': '未找到可用版本。',

      // 翻译按钮
      'tr.btn': '🌐 翻译',
      'tr.orig': '原文',
      'tr.loading': '翻译中…',
      'tr.page_btn': '🌐 翻译本页',
      'tr.page_orig': '还原原文',
      'tr.page_busy': '翻译中 ({done}/{total})…',
      'tr.failed': '翻译请求失败，请检查网络或稍后重试',

      // 半包防踩坑
      'hp.badge': '⚠ 需桌面原生核心',
      'hp.detail_title': 'Web 端兼容提醒：此包仅为资源半包（Assets / Content）',
      'hp.detail_body': '该模组需要搭配桌面端原生动态库（.dll / .so / .dylib）才能运行。浏览器 WASM 环境下单独安装会导致缺少前置依赖并触发启动报错或黑屏。',
      'hp.alt_hint': '推荐使用浏览器可直接运行的独立 WASM 单包替代品：{alt}',
      'hp.alt_jump': '查看推荐替代：{alt}',
      'hp.confirm': '⚠ 兼容警告：\n「{title}」仅包含资源/数据半包，需要桌面端原生模组核心才能运行。\n在浏览器 Web 版中单独安装会导致启动时缺少前置依赖并黑屏/报错。\n{altLine}\n确定仍要继续安装吗？',
      'hp.confirm_alt': '\n推荐改用 NCLR 独立 WASM 单包「{alt}」。',
      'hp.res_warn': '⚠ 缺少桌面原生核心（可能导致黑屏，建议停用或删除）',
    },

    zh_tw: {
      'lang.auto': '自動（跟隨瀏覽器）',
      'lang.label': '介面與遊戲語言',
      'lang.desc': '即時切換啟動器語言，並在啟動時自動同步遊戲內語言',
      'lang.sync_label': '自動同步遊戲內語言',
      'lang.sync_desc': '開啟後，切換網頁語言將同步寫入 options.txt 的 lang 設定',
      'lang.switched': '語言已切換為 {lang}',
      'lang.synced_hint': '語言已切換為 {lang}（已同步至遊戲 options.txt，下次啟動生效）',

      'hud.log': '日誌',
      'hud.chat': '聊天',
      'hud.cam': '切換視角',
      'hud.menu': '返回主頁 / 選單',
      'hud.fs': '全螢幕',
      'hud.market': '下載中心',
      'hud.inv': '背包',

      'nav.home': '主頁',
      'nav.download': '下載中心',
      'nav.resources': '模組與資源',
      'nav.settings': '進階設定',
      'nav.logs': '執行日誌',
      'nav.about': '關於',

      'home.sub': 'Rust 原生 Minecraft 用戶端 WebAssembly 移植版 · 支援 WebGPU 硬體渲染、.smod / .hmod 雙格式模組與 Quartz 風格進階引擎設定。',
      'home.preset_label': '一鍵效能預設',
      'preset.mobile_smooth': '行動端流暢',
      'preset.balanced': '均衡',
      'preset.quality': '高畫質',
      'home.launch': '啟動 Sunrise 26.3',
      'home.resume': '返回遊戲畫面',
      'home.booting': '正在啟動引擎…',
      'home.launch_hint': '點擊後載入 WASM 引擎並進入遊戲',
      'home.stat_mods_title': '模組系統 (.smod + .hmod)',
      'home.stat_mods_desc': '支援 Sunrise .smod 與 Horizon / NCLR .hmod 同時載入與單獨啟停',
      'home.stat_dl_title': '下載中心',
      'home.stat_dl_desc': '聚合 Sunrise、Horizon、NCLR 模組源與 Modrinth 資源包 / 光影包',
      'home.stat_opt_title': '引擎進階設定',
      'home.stat_opt_desc': '直接讀寫 options.txt / sunrise-graphics.txt / sunrise-extras.txt',
      'home.drop_title': '本地快速匯入',
      'home.drop_sub': '支援 .smod / .hmod / .zip / .tar.gz（自動識別並持久化）',
      'home.drop_cta': '拖入模組或資源包檔案到此處，或點擊',
      'home.drop_pick': '選擇檔案',
      'home.upload_none': '尚未匯入本地檔案',

      'res.tab_mods': '模組 (.smod / .hmod)',
      'res.tab_packs': '資源包',
      'res.tab_shaders': '光影包',
      'res.import_btn': '匯入本地檔案',
      'res.go_dl_btn': '前往下載中心',
      'res.hint_mods': '已裝模組持久化於 sunrise-mods/ 與 sunrise-mods.txt，支援 .smod 與 .hmod 同時載入與單獨啟停；修改後下次啟動生效。',
      'res.hint_packs': '已裝資源包持久化於 resourcepacks/，進入遊戲後可在「選項 → 資源包」中調整載入順序。',
      'res.hint_shaders': '已裝光影包持久化於 shaderpacks/，點擊「設為目前光影」將直接寫入 sunrise-graphics.txt。',
      'res.loading': '正在讀取本地檔案…',
      'res.empty_mods': '尚未安裝任何模組，可前往「下載中心」一鍵安裝或點擊右上角匯入本地 .smod / .hmod 檔案。',
      'res.empty_packs': '尚未安裝任何資源包，可前往「下載中心」瀏覽 Modrinth 資源包，或點擊右上角匯入本地 .zip。',
      'res.empty_shaders': '尚未安裝任何光影包，可前往「下載中心」瀏覽 Modrinth 光影包，或點擊右上角匯入本地 .zip。',
      'res.delete': '刪除',
      'res.folder_pack': '資料夾包',
      'res.current_shader': '目前光影',
      'res.set_shader': '設為目前光影',
      'res.unset_shader': '取消光影',
      'res.wasm_isolated': 'WASM 已隔離',
      'res.wasm_linked': 'WASM 已連結 (ABI v{abi} · {hooks} 掛鉤)',
      'res.wasm_failed': 'WASM 連結失敗',

      'opt.tab_video': '畫面',
      'opt.tab_perf': '效能',
      'opt.tab_effects': '特效與光影',
      'opt.tab_extras': '增強功能',
      'opt.tab_shell': '外觀與語言',
      'opt.reload': '重新讀取',
      'opt.save': '儲存設定',
      'opt.wipe_all': '重設所有資料',
      'opt.preset_strip': '快捷預設：',
      'opt.dirty': '未儲存變更',
      'opt.theme_title': '介面主題',
      'opt.theme_desc': '即時切換，靈感源自 Quartz Launcher',
      'opt.sens_title': '觸控視角靈敏度',
      'opt.ctrl_title': '觸控虛擬控制項',
      'opt.ctrl_desc': '搖桿與按鍵顯示策略',
      'opt.ctrl_auto': '自動（觸控裝置顯示）',
      'opt.ctrl_on': '始終顯示',
      'opt.ctrl_off': '隱藏',
      'opt.fs_title': '全螢幕顯示',
      'opt.fs_desc': '瀏覽器全螢幕模式',
      'opt.reset_shell_title': '恢復殼層預設設定',
      'opt.reset_shell_desc': '重設靈敏度、觸控、主題與語言',
      'opt.reset_shell_btn': '恢復預設',
      'opt.wipe_title': '重設所有本地資料',
      'opt.wipe_desc': '徹底清空存檔、已裝模組/資源包、設定、快取與 Service Worker 並重新整理',

      'logs.title': '引擎與殼層即時日誌',
      'logs.copy': '複製日誌',
      'logs.clear': '清空',
      'about.sub': '基於 Sunrise 26.3 (Rust) 引擎深度移植的瀏覽器原生 WebAssembly 版本 · 非 Mojang / Microsoft 官方產品',
      'about.env_title': '目前執行環境即時檢測',
      'about.copy_env': '複製環境資訊',
      'about.copied': '已複製 ✓',
      'about.wipe_vfs': '重設所有資料（含 VFS）',
      'about.sources_title': '已聚合模組與資源源',
      'about.repo_title': '專案儲存庫與開源致謝',
      'about.modal_title': '關於 Quartz Sunrise 26.3 Web',
      'about.close': '關閉',

      'boot.title': '正在啟動 Sunrise 26.3',
      'boot.init': '正在初始化 WASM 引擎…',
      'boot.retry': '重試',
      'boot.view_log': '檢視日誌 ▾',
      'boot.back_home': '返回主頁 →',
      'err.title': '錯誤',
      'err.retry': '重新整理重試',
      'err.close': '關閉',

      'mk.tab_mods': 'Rust 模組 (.smod/.hmod)',
      'mk.tab_packs': '資源包',
      'mk.tab_shaders': '光影包',
      'mk.tab_favs': '收藏',
      'mk.refresh': '重新整理源',
      'mk.close': '關閉',
      'mk.search_ph': '搜尋模組 / 資源包 / 光影包…',
      'mk.plat_all': '全部聚合',
      'mk.plat_inst': '僅看可直裝',
      'mk.plat_safe': '隱藏桌面半包',
      'mk.ver_all': '全部版本',
      'mk.sort_downloads': '按下載量',
      'mk.sort_relevance': '按相關度',
      'mk.sort_updated': '按最近更新',
      'mk.sort_newest': '按最新發布',
      'mk.sort_name': '按名稱',
      'mk.ready': '準備就緒',
      'mk.empty_fav': '還沒有收藏任何項目，點擊卡片上的「收藏」即可加入。',
      'mk.empty': '暫無符合項目，可嘗試更換搜尋詞或點擊「重新整理源」。',
      'mk.no_desc': '暫無簡介',
      'mk.installed': '已裝',
      'mk.choose_ver': '選擇版本',
      'mk.manage_reinstall': '管理/重裝',
      'mk.view_install': '檢視與安裝',
      'mk.fav': '☆ 收藏',
      'mk.faved': '★ 已收藏',
      'mk.back': '← 返回列表',
      'mk.author': '作者：',
      'mk.avail_vers': '可用版本',
      'mk.install': '安裝',
      'mk.dl_install': '下載並安裝',
      'mk.enable_aot': '一鍵啟用',
      'mk.aot_title': 'AOT 內建模組（已編入 WASM）',
      'mk.aot_desc': '點擊啟用後將在下次啟動時載入',
      'mk.no_archive': '該模組暫無可直接下載的壓縮檔（可能為原生原始碼模組）。',
      'mk.loading_vers': '正在載入 Modrinth 版本列表…',
      'mk.no_vers': '找不到可用版本。',

      'tr.btn': '🌐 翻譯',
      'tr.orig': '原文',
      'tr.loading': '翻譯中…',
      'tr.page_btn': '🌐 翻譯本頁',
      'tr.page_orig': '還原原文',
      'tr.page_busy': '翻譯中 ({done}/{total})…',
      'tr.failed': '翻譯請求失敗，請檢查網路或稍後重試',

      'hp.badge': '⚠ 需桌面原生核心',
      'hp.detail_title': 'Web 端相容提醒：此包僅為資源半包（Assets / Content）',
      'hp.detail_body': '該模組需要搭配桌面端原生動態函式庫（.dll / .so / .dylib）才能執行。瀏覽器 WASM 環境下單獨安裝會導致缺少前置依賴並觸發啟動報錯或黑屏。',
      'hp.alt_hint': '推薦使用瀏覽器可直接執行的獨立 WASM 單包替代品：{alt}',
      'hp.alt_jump': '檢視推薦替代：{alt}',
      'hp.confirm': '⚠ 相容警告：\n「{title}」僅包含資源/資料半包，需要桌面端原生模組核心才能執行。\n在瀏覽器 Web 版中單獨安裝會導致啟動時缺少前置依賴並黑屏/報錯。\n{altLine}\n確定仍要繼續安裝嗎？',
      'hp.confirm_alt': '\n推薦改用 NCLR 獨立 WASM 單包「{alt}」。',
      'hp.res_warn': '⚠ 缺少桌面原生核心（可能導致黑屏，建議停用或刪除）',
    },

    en_us: {
      'lang.auto': 'Auto (Follow Browser)',
      'lang.label': 'UI & In-Game Language',
      'lang.desc': 'Switch launcher language instantly and auto-sync in-game language on launch',
      'lang.sync_label': 'Auto-sync In-Game Language',
      'lang.sync_desc': 'Automatically updates lang:<code> in options.txt when switching web language',
      'lang.switched': 'Language switched to {lang}',
      'lang.synced_hint': 'Language switched to {lang} (synced to options.txt for next launch)',

      'hud.log': 'Logs',
      'hud.chat': 'Chat',
      'hud.cam': 'Switch Camera',
      'hud.menu': 'Home / Menu',
      'hud.fs': 'Fullscreen',
      'hud.market': 'Downloads',
      'hud.inv': 'Inventory',

      'nav.home': 'Home',
      'nav.download': 'Downloads',
      'nav.resources': 'Mods & Packs',
      'nav.settings': 'Settings',
      'nav.logs': 'Logs',
      'nav.about': 'About',

      'home.sub': 'Rust-native Minecraft client ported to WebAssembly · WebGPU/WebGL2 rendering, dual .smod / .hmod mods, and Quartz-style engine settings.',
      'home.preset_label': 'Performance Preset',
      'preset.mobile_smooth': 'Mobile Smooth',
      'preset.balanced': 'Balanced',
      'preset.quality': 'High Quality',
      'home.launch': 'Launch Sunrise 26.3',
      'home.resume': 'Resume Game',
      'home.booting': 'Starting Engine…',
      'home.launch_hint': 'Click to load the WASM engine and enter the game',
      'home.stat_mods_title': 'Mod System (.smod + .hmod)',
      'home.stat_mods_desc': 'Load and toggle Sunrise .smod and Horizon / NCLR .hmod mods side by side',
      'home.stat_dl_title': 'Download Center',
      'home.stat_dl_desc': 'Aggregates Sunrise, Horizon, NCLR mods & Modrinth resource / shader packs',
      'home.stat_opt_title': 'Engine Configuration',
      'home.stat_opt_desc': 'Directly edits options.txt / sunrise-graphics.txt / sunrise-extras.txt',
      'home.drop_title': 'Quick Local Import',
      'home.drop_sub': 'Supports .smod / .hmod / .zip / .tar.gz (auto-detected & persisted)',
      'home.drop_cta': 'Drop mod or pack files here, or click',
      'home.drop_pick': 'Choose Files',
      'home.upload_none': 'No local files imported yet',

      'res.tab_mods': 'Mods (.smod / .hmod)',
      'res.tab_packs': 'Resource Packs',
      'res.tab_shaders': 'Shader Packs',
      'res.import_btn': 'Import Local Files',
      'res.go_dl_btn': 'Open Downloads',
      'res.hint_mods': 'Installed mods are saved in sunrise-mods/ & sunrise-mods.txt. Changes take effect on next launch.',
      'res.hint_packs': 'Installed resource packs are stored in resourcepacks/. Adjust load order in Options → Resource Packs.',
      'res.hint_shaders': 'Installed shader packs are stored in shaderpacks/. Selecting one writes directly to sunrise-graphics.txt.',
      'res.loading': 'Reading local files…',
      'res.empty_mods': 'No mods installed yet. Visit Downloads or import local .smod / .hmod files.',
      'res.empty_packs': 'No resource packs installed yet. Browse Modrinth in Downloads or import a local .zip.',
      'res.empty_shaders': 'No shader packs installed yet. Browse Modrinth in Downloads or import a local .zip.',
      'res.delete': 'Delete',
      'res.folder_pack': 'Folder Pack',
      'res.current_shader': 'Active Shader',
      'res.set_shader': 'Use Shader',
      'res.unset_shader': 'Disable Shader',
      'res.wasm_isolated': 'WASM Isolated',
      'res.wasm_linked': 'WASM Linked (ABI v{abi} · {hooks} hooks)',
      'res.wasm_failed': 'WASM Link Failed',

      'opt.tab_video': 'Video',
      'opt.tab_perf': 'Performance',
      'opt.tab_effects': 'Effects & Shaders',
      'opt.tab_extras': 'Extras',
      'opt.tab_shell': 'Appearance & Language',
      'opt.reload': 'Reload',
      'opt.save': 'Save Config',
      'opt.wipe_all': 'Reset All Data',
      'opt.preset_strip': 'Quick Presets:',
      'opt.dirty': 'Unsaved Changes',
      'opt.theme_title': 'UI Theme',
      'opt.theme_desc': 'Instant switch, inspired by Quartz Launcher',
      'opt.sens_title': 'Touch Look Sensitivity',
      'opt.ctrl_title': 'Touch Virtual Controls',
      'opt.ctrl_desc': 'Joystick and action buttons visibility',
      'opt.ctrl_auto': 'Auto (Touch devices)',
      'opt.ctrl_on': 'Always Show',
      'opt.ctrl_off': 'Hidden',
      'opt.fs_title': 'Fullscreen',
      'opt.fs_desc': 'Browser fullscreen mode',
      'opt.reset_shell_title': 'Reset Shell Defaults',
      'opt.reset_shell_desc': 'Reset sensitivity, touch controls, theme, and language',
      'opt.reset_shell_btn': 'Reset Defaults',
      'opt.wipe_title': 'Reset All Local Data',
      'opt.wipe_desc': 'Clears worlds, mods/packs, settings, cache & Service Worker, then reloads',

      'logs.title': 'Engine & Shell Live Logs',
      'logs.copy': 'Copy Logs',
      'logs.clear': 'Clear',
      'about.sub': 'Browser-native WebAssembly port of Sunrise 26.3 (Rust) · Not an official Mojang / Microsoft product',
      'about.env_title': 'Runtime Environment Diagnostics',
      'about.copy_env': 'Copy Env Info',
      'about.copied': 'Copied ✓',
      'about.wipe_vfs': 'Reset All Data (incl. VFS)',
      'about.sources_title': 'Aggregated Mod & Pack Sources',
      'about.repo_title': 'Repositories & Open-Source Credits',
      'about.modal_title': 'About Quartz Sunrise 26.3 Web',
      'about.close': 'Close',

      'boot.title': 'Launching Sunrise 26.3',
      'boot.init': 'Initializing WASM engine…',
      'boot.retry': 'Retry',
      'boot.view_log': 'View Logs ▾',
      'boot.back_home': 'Back to Home →',
      'err.title': 'Error',
      'err.retry': 'Reload & Retry',
      'err.close': 'Close',

      'mk.tab_mods': 'Rust Mods (.smod/.hmod)',
      'mk.tab_packs': 'Resource Packs',
      'mk.tab_shaders': 'Shader Packs',
      'mk.tab_favs': 'Favorites',
      'mk.refresh': 'Refresh',
      'mk.close': 'Close',
      'mk.search_ph': 'Search mods / resource packs / shaders…',
      'mk.plat_all': 'All Sources',
      'mk.plat_inst': 'Installable Only',
      'mk.plat_safe': 'Hide Desktop Half-Packs',
      'mk.ver_all': 'All Versions',
      'mk.sort_downloads': 'Downloads',
      'mk.sort_relevance': 'Relevance',
      'mk.sort_updated': 'Recently Updated',
      'mk.sort_newest': 'Newest',
      'mk.sort_name': 'Name',
      'mk.ready': 'Ready',
      'mk.empty_fav': 'No favorites yet. Click "Favorite" on any card to save it here.',
      'mk.empty': 'No matching items. Try another query or click "Refresh".',
      'mk.no_desc': 'No description',
      'mk.installed': 'Installed',
      'mk.choose_ver': 'Versions',
      'mk.manage_reinstall': 'Manage / Reinstall',
      'mk.view_install': 'View & Install',
      'mk.fav': '☆ Favorite',
      'mk.faved': '★ Favorited',
      'mk.back': '← Back to List',
      'mk.author': 'Author: ',
      'mk.avail_vers': 'Available Versions',
      'mk.install': 'Install',
      'mk.dl_install': 'Download & Install',
      'mk.enable_aot': 'Enable Built-in',
      'mk.aot_title': 'AOT Built-in Mod (compiled into WASM)',
      'mk.aot_desc': 'Takes effect on next launch after enabling',
      'mk.no_archive': 'No downloadable archive available (likely a native source mod).',
      'mk.loading_vers': 'Loading Modrinth versions…',
      'mk.no_vers': 'No versions found.',

      'tr.btn': '🌐 Translate',
      'tr.orig': 'Original',
      'tr.loading': 'Translating…',
      'tr.page_btn': '🌐 Translate Page',
      'tr.page_orig': 'Show Original',
      'tr.page_busy': 'Translating ({done}/{total})…',
      'tr.failed': 'Translation failed. Check your network and try again.',

      'hp.badge': '⚠ Needs Desktop Core',
      'hp.detail_title': 'Web Compatibility Warning: Assets/Content Half-Pack',
      'hp.detail_body': 'This package only contains assets/content and requires a desktop native library (.dll/.so/.dylib). Installing it alone in WebAssembly causes a missing-dependency error or black screen on boot.',
      'hp.alt_hint': 'Recommended standalone browser-ready WASM alternative: {alt}',
      'hp.alt_jump': 'View Alternative: {alt}',
      'hp.confirm': '⚠ Compatibility Warning:\n"{title}" is an assets/content half-pack that requires a desktop native core.\nInstalling it alone in the Web build will cause a missing-dependency black screen or error.\n{altLine}\nInstall anyway?',
      'hp.confirm_alt': '\nRecommended standalone NCLR WASM alternative: "{alt}".',
      'hp.res_warn': '⚠ Missing desktop native core (may cause black screen; disable or delete recommended)',
    },

    ja_jp: {
      'lang.auto': '自動（ブラウザに合わせる）',
      'lang.label': 'UI・ゲーム言語',
      'lang.desc': 'ランチャー言語を即時切替し、起動時にゲーム内言語を自動同期',
      'lang.sync_label': 'ゲーム内言語を自動同期',
      'lang.sync_desc': '有効時、Web言語を変更すると options.txt の lang 設定を自動更新します',
      'lang.switched': '言語を {lang} に切り替えました',
      'lang.synced_hint': '言語を {lang} に切り替えました（options.txt に同期済み・次回起動時に反映）',

      'hud.log': 'ログ',
      'hud.chat': 'チャット',
      'hud.cam': '視点切替',
      'hud.menu': 'ホーム / メニュー',
      'hud.fs': '全画面',
      'hud.market': 'ダウンロード',
      'hud.inv': 'インベントリ',

      'nav.home': 'ホーム',
      'nav.download': 'ダウンロード',
      'nav.resources': 'MOD・リソース',
      'nav.settings': '詳細設定',
      'nav.logs': '実行ログ',
      'nav.about': '情報',

      'home.sub': 'Rust製 Minecraft クライアントの WebAssembly 移植版 · WebGPU/WebGL2 描画、.smod / .hmod 両対応、Quartz 風エンジン設定。',
      'home.preset_label': 'パフォーマンスプリセット',
      'preset.mobile_smooth': 'モバイル軽量',
      'preset.balanced': 'バランス',
      'preset.quality': '高画質',
      'home.launch': 'Sunrise 26.3 を起動',
      'home.resume': 'ゲーム画面に戻る',
      'home.booting': 'エンジンを起動中…',
      'home.launch_hint': 'クリックして WASM エンジンを読み込みゲームを開始',
      'home.stat_mods_title': 'MOD システム (.smod + .hmod)',
      'home.stat_mods_desc': 'Sunrise .smod と Horizon / NCLR .hmod の同時読み込み・個別切替に対応',
      'home.stat_dl_title': 'ダウンロードセンター',
      'home.stat_dl_desc': 'Sunrise / Horizon / NCLR MOD および Modrinth リソース・シェーダーを統合',
      'home.stat_opt_title': 'エンジン詳細設定',
      'home.stat_opt_desc': 'options.txt / sunrise-graphics.txt / sunrise-extras.txt を直接編集',
      'home.drop_title': 'ローカルファイル取込',
      'home.drop_sub': '.smod / .hmod / .zip / .tar.gz 対応（自動判定・永続保存）',
      'home.drop_cta': 'MOD やパックをここにドロップ、または',
      'home.drop_pick': 'ファイルを選択',
      'home.upload_none': 'ローカルファイルは未取込です',

      'res.tab_mods': 'MOD (.smod / .hmod)',
      'res.tab_packs': 'リソースパック',
      'res.tab_shaders': 'シェーダーパック',
      'res.import_btn': 'ローカル取込',
      'res.go_dl_btn': 'ダウンロードへ',
      'res.hint_mods': 'インストール済み MOD は sunrise-mods/ に保存され、次回起動時に反映されます。',
      'res.hint_packs': 'リソースパックは resourcepacks/ に保存されます。ゲーム内の「設定 → リソースパック」で順序を変更できます。',
      'res.hint_shaders': 'シェーダーは shaderpacks/ に保存されます。選択すると sunrise-graphics.txt に直接書き込まれます。',
      'res.loading': 'ローカルファイルを読み込み中…',
      'res.empty_mods': 'MOD がまだありません。「ダウンロード」から追加するかローカルファイルを取り込んでください。',
      'res.empty_packs': 'リソースパックがありません。「ダウンロード」から追加するか .zip を取り込んでください。',
      'res.empty_shaders': 'シェーダーパックがありません。「ダウンロード」から追加するか .zip を取り込んでください。',
      'res.delete': '削除',
      'res.folder_pack': 'フォルダパック',
      'res.current_shader': '使用中シェーダー',
      'res.set_shader': 'シェーダー適用',
      'res.unset_shader': '解除',
      'res.wasm_isolated': 'WASM 隔離済み',
      'res.wasm_linked': 'WASM リンク済み (ABI v{abi} · {hooks} フック)',
      'res.wasm_failed': 'WASM リンク失敗',

      'opt.tab_video': 'グラフィック',
      'opt.tab_perf': 'パフォーマンス',
      'opt.tab_effects': 'エフェクト・影',
      'opt.tab_extras': '拡張機能',
      'opt.tab_shell': '外観と言語',
      'opt.reload': '再読込',
      'opt.save': '設定を保存',
      'opt.wipe_all': '全データ初期化',
      'opt.preset_strip': 'クイックプリセット：',
      'opt.dirty': '未保存の変更あり',
      'opt.theme_title': 'UI テーマ',
      'opt.theme_desc': 'Quartz Launcher 風の即時テーマ切替',
      'opt.sens_title': 'タッチ視点感度',
      'opt.ctrl_title': 'タッチ仮想コントローラー',
      'opt.ctrl_desc': 'ジョイスティックとボタンの表示設定',
      'opt.ctrl_auto': '自動（タッチ端末のみ）',
      'opt.ctrl_on': '常に表示',
      'opt.ctrl_off': '非表示',
      'opt.fs_title': '全画面表示',
      'opt.fs_desc': 'ブラウザのフルスクリーンモード',
      'opt.reset_shell_title': 'シェル設定を初期化',
      'opt.reset_shell_desc': '感度・タッチ・テーマ・言語をリセット',
      'opt.reset_shell_btn': '初期値に戻す',
      'opt.wipe_title': '全ローカルデータを初期化',
      'opt.wipe_desc': 'ワールド・MOD・設定・キャッシュ・SW を完全消去して再読込します',

      'logs.title': 'エンジン・シェル リアルタイムログ',
      'logs.copy': 'ログをコピー',
      'logs.clear': 'クリア',
      'about.sub': 'Sunrise 26.3 (Rust) エンジンのブラウザネイティブ WebAssembly 版 · Mojang / Microsoft 公式製品ではありません',
      'about.env_title': '実行環境リアルタイム診断',
      'about.copy_env': '環境情報をコピー',
      'about.copied': 'コピー済み ✓',
      'about.wipe_vfs': '全データ初期化（VFS 含む）',
      'about.sources_title': '統合済み MOD・リソース提供元',
      'about.repo_title': 'リポジトリとオープンソース謝辞',
      'about.modal_title': 'Quartz Sunrise 26.3 Web について',
      'about.close': '閉じる',

      'boot.title': 'Sunrise 26.3 を起動中',
      'boot.init': 'WASM エンジンを初期化中…',
      'boot.retry': '再試行',
      'boot.view_log': 'ログを表示 ▾',
      'boot.back_home': 'ホームへ戻る →',
      'err.title': 'エラー',
      'err.retry': '再読込して再試行',
      'err.close': '閉じる',

      'mk.tab_mods': 'Rust MOD (.smod/.hmod)',
      'mk.tab_packs': 'リソースパック',
      'mk.tab_shaders': 'シェーダー',
      'mk.tab_favs': 'お気に入り',
      'mk.refresh': '更新',
      'mk.close': '閉じる',
      'mk.search_ph': 'MOD・リソースパック・シェーダーを検索…',
      'mk.plat_all': 'すべて',
      'mk.plat_inst': '導入可能のみ',
      'mk.plat_safe': 'デスクトップ専用半パックを隠す',
      'mk.ver_all': '全バージョン',
      'mk.sort_downloads': 'ダウンロード数順',
      'mk.sort_relevance': '関連度順',
      'mk.sort_updated': '更新日順',
      'mk.sort_newest': '新着順',
      'mk.sort_name': '名前順',
      'mk.ready': '準備完了',
      'mk.empty_fav': 'お気に入りがまだありません。カードの「お気に入り」から追加できます。',
      'mk.empty': '一致する項目がありません。検索語を変えるか「更新」をお試しください。',
      'mk.no_desc': '説明なし',
      'mk.installed': '導入済',
      'mk.choose_ver': 'バージョン選択',
      'mk.manage_reinstall': '管理/再導入',
      'mk.view_install': '詳細・導入',
      'mk.fav': '☆ お気に入り',
      'mk.faved': '★ 登録済',
      'mk.back': '← 一覧に戻る',
      'mk.author': '作者：',
      'mk.avail_vers': '利用可能なバージョン',
      'mk.install': '導入',
      'mk.dl_install': 'ダウンロードして導入',
      'mk.enable_aot': '内蔵を有効化',
      'mk.aot_title': 'AOT 内蔵 MOD（WASM 組込済み）',
      'mk.aot_desc': '有効化後、次回起動時に読み込まれます',
      'mk.no_archive': '直接ダウンロード可能なアーカイブがありません。',
      'mk.loading_vers': 'Modrinth バージョン一覧を読み込み中…',
      'mk.no_vers': '利用可能なバージョンが見つかりません。',

      'tr.btn': '🌐 翻訳',
      'tr.orig': '原文',
      'tr.loading': '翻訳中…',
      'tr.page_btn': '🌐 このページを翻訳',
      'tr.page_orig': '原文に戻す',
      'tr.page_busy': '翻訳中 ({done}/{total})…',
      'tr.failed': '翻訳に失敗しました。ネットワークをご確認ください。',

      'hp.badge': '⚠ デスクトップコア必須',
      'hp.detail_title': 'Web 互換性警告：アセット専用パック（Assets / Content）',
      'hp.detail_body': 'この MOD はデスクトップ版ネイティブコア（.dll/.so/.dylib）が必要です。WebAssembly 環境で単体導入すると依存不足により起動エラーや黒画面が発生します。',
      'hp.alt_hint': 'ブラウザでそのまま動く WASM 単体版のおすすめ代替：{alt}',
      'hp.alt_jump': '代替 MOD を見る：{alt}',
      'hp.confirm': '⚠ 互換性警告：\n「{title}」はデスクトップネイティブコア必須のアセット半パックです。\nWeb 版に単体で導入すると起動時に黒画面・エラーになります。\n{altLine}\nそれでも導入しますか？',
      'hp.confirm_alt': '\nおすすめ NCLR WASM 単体代替：「{alt}」',
      'hp.res_warn': '⚠ デスクトップネイティブコア不足（黒画面の原因になるため無効化または削除推奨）',
    },

    ko_kr: {
      'lang.auto': '자동 (브라우저 언어)',
      'lang.label': 'UI 및 게임 언어',
      'lang.desc': '런처 언어를 즉시 변경하고 실행 시 게임 내 언어를 자동 동기화합니다',
      'lang.sync_label': '게임 내 언어 자동 동기화',
      'lang.sync_desc': '켜두면 웹 언어를 바꿀 때 options.txt의 lang 설정이 자동 반영됩니다',
      'lang.switched': '언어가 {lang}(으)로 변경되었습니다',
      'lang.synced_hint': '언어가 {lang}(으)로 변경되었습니다 (options.txt 동기화 완료, 다음 실행 시 적용)',

      'hud.log': '로그',
      'hud.chat': '채팅',
      'hud.cam': '시점 전환',
      'hud.menu': '홈 / 메뉴',
      'hud.fs': '전체 화면',
      'hud.market': '다운로드',
      'hud.inv': '인벤토리',

      'nav.home': '홈',
      'nav.download': '다운로드',
      'nav.resources': '모드 및 리소스',
      'nav.settings': '고급 설정',
      'nav.logs': '실행 로그',
      'nav.about': '정보',

      'home.sub': 'Rust 네이티브 Minecraft 클라이언트 WebAssembly 이식판 · WebGPU/WebGL2 렌더링, .smod/.hmod 듀얼 모드 및 Quartz 스타일 설정 지원.',
      'home.preset_label': '성능 프리셋',
      'preset.mobile_smooth': '모바일 부드러움',
      'preset.balanced': '균형',
      'preset.quality': '고화질',
      'home.launch': 'Sunrise 26.3 실행',
      'home.resume': '게임으로 돌아가기',
      'home.booting': '엔진 시작 중…',
      'home.launch_hint': '클릭하여 WASM 엔진을 불러오고 게임에 진입합니다',
      'home.stat_mods_title': '모드 시스템 (.smod + .hmod)',
      'home.stat_mods_desc': 'Sunrise .smod와 Horizon / NCLR .hmod 동시 로드 및 개별 전환 지원',
      'home.stat_dl_title': '다운로드 센터',
      'home.stat_dl_desc': 'Sunrise, Horizon, NCLR 모드 및 Modrinth 리소스팩 / 셰이더 통합',
      'home.stat_opt_title': '엔진 고급 설정',
      'home.stat_opt_desc': 'options.txt / sunrise-graphics.txt / sunrise-extras.txt 직접 편집',
      'home.drop_title': '로컬 빠른 가져오기',
      'home.drop_sub': '.smod / .hmod / .zip / .tar.gz 지원 (자동 인식 및 영구 저장)',
      'home.drop_cta': '모드나 팩 파일을 여기에 끌어다 놓거나 클릭하여',
      'home.drop_pick': '파일 선택',
      'home.upload_none': '가져온 로컬 파일 없음',

      'res.tab_mods': '모드 (.smod / .hmod)',
      'res.tab_packs': '리소스팩',
      'res.tab_shaders': '셰이더팩',
      'res.import_btn': '로컬 파일 가져오기',
      'res.go_dl_btn': '다운로드 센터로',
      'res.hint_mods': '설치된 모드는 sunrise-mods/에 저장되며 다음 실행 시 적용됩니다.',
      'res.hint_packs': '리소스팩은 resourcepacks/에 저장되며 게임 내 설정 → 리소스팩에서 순서를 조정할 수 있습니다.',
      'res.hint_shaders': '셰이더팩은 shaderpacks/에 저장되며 선택 시 sunrise-graphics.txt에 바로 기록됩니다.',
      'res.loading': '로컬 파일 읽는 중…',
      'res.empty_mods': '설치된 모드가 없습니다. 다운로드 센터에서 설치하거나 로컬 파일을 가져오세요.',
      'res.empty_packs': '설치된 리소스팩이 없습니다. 다운로드 센터나 로컬 .zip에서 추가하세요.',
      'res.empty_shaders': '설치된 셰이더팩이 없습니다. 다운로드 센터나 로컬 .zip에서 추가하세요.',
      'res.delete': '삭제',
      'res.folder_pack': '폴더 팩',
      'res.current_shader': '현재 셰이더',
      'res.set_shader': '셰이더 적용',
      'res.unset_shader': '해제',
      'res.wasm_isolated': 'WASM 격리됨',
      'res.wasm_linked': 'WASM 링크됨 (ABI v{abi} · {hooks} 훅)',
      'res.wasm_failed': 'WASM 링크 실패',

      'opt.tab_video': '화면',
      'opt.tab_perf': '성능',
      'opt.tab_effects': '효과 및 셰이더',
      'opt.tab_extras': '확장 기능',
      'opt.tab_shell': '외관 및 언어',
      'opt.reload': '다시 읽기',
      'opt.save': '설정 저장',
      'opt.wipe_all': '모든 데이터 초기화',
      'opt.preset_strip': '빠른 프리셋:',
      'opt.dirty': '저장되지 않은 변경 사항',
      'opt.theme_title': 'UI 테마',
      'opt.theme_desc': 'Quartz Launcher 스타일의 즉시 전환 테마',
      'opt.sens_title': '터치 시점 감도',
      'opt.ctrl_title': '터치 가상 컨트롤',
      'opt.ctrl_desc': '조이스틱 및 버튼 표시 정책',
      'opt.ctrl_auto': '자동 (터치 기기)',
      'opt.ctrl_on': '항상 표시',
      'opt.ctrl_off': '숨김',
      'opt.fs_title': '전체 화면',
      'opt.fs_desc': '브라우저 전체 화면 모드',
      'opt.reset_shell_title': '쉘 기본 설정 복원',
      'opt.reset_shell_desc': '감도, 터치, 테마 및 언어 초기화',
      'opt.reset_shell_btn': '기본값 복원',
      'opt.wipe_title': '모든 로컬 데이터 초기화',
      'opt.wipe_desc': '월드, 모드/팩, 설정, 캐시 및 Service Worker를 완전히 삭제하고 새로고침합니다',

      'logs.title': '엔진 및 쉘 실시간 로그',
      'logs.copy': '로그 복사',
      'logs.clear': '지우기',
      'about.sub': 'Sunrise 26.3 (Rust) 엔진의 브라우저 네이티브 WebAssembly 버전 · Mojang / Microsoft 공식 제품 아님',
      'about.env_title': '실행 환경 실시간 진단',
      'about.copy_env': '환경 정보 복사',
      'about.copied': '복사됨 ✓',
      'about.wipe_vfs': '모든 데이터 초기화 (VFS 포함)',
      'about.sources_title': '통합 모드 및 리소스 소스',
      'about.repo_title': '저장소 및 오픈소스 크레딧',
      'about.modal_title': 'Quartz Sunrise 26.3 Web 정보',
      'about.close': '닫기',

      'boot.title': 'Sunrise 26.3 시작 중',
      'boot.init': 'WASM 엔진 초기화 중…',
      'boot.retry': '다시 시도',
      'boot.view_log': '로그 보기 ▾',
      'boot.back_home': '홈으로 돌아가기 →',
      'err.title': '오류',
      'err.retry': '새로고침 후 재시도',
      'err.close': '닫기',

      'mk.tab_mods': 'Rust 모드 (.smod/.hmod)',
      'mk.tab_packs': '리소스팩',
      'mk.tab_shaders': '셰이더팩',
      'mk.tab_favs': '즐겨찾기',
      'mk.refresh': '새로고침',
      'mk.close': '닫기',
      'mk.search_ph': '모드 / 리소스팩 / 셰이더 검색…',
      'mk.plat_all': '전체 통합',
      'mk.plat_inst': '직접 설치 가능만',
      'mk.plat_safe': '데스크톱 반쪽 팩 숨기기',
      'mk.ver_all': '전체 버전',
      'mk.sort_downloads': '다운로드순',
      'mk.sort_relevance': '관련도순',
      'mk.sort_updated': '최근 업데이트순',
      'mk.sort_newest': '최신순',
      'mk.sort_name': '이름순',
      'mk.ready': '준비 완료',
      'mk.empty_fav': '즐겨찾기한 항목이 없습니다. 카드의 "즐겨찾기"를 눌러 추가하세요.',
      'mk.empty': '일치하는 항목이 없습니다. 검색어를 바꾸거나 "새로고침"을 눌러보세요.',
      'mk.no_desc': '설명 없음',
      'mk.installed': '설치됨',
      'mk.choose_ver': '버전 선택',
      'mk.manage_reinstall': '관리/재설치',
      'mk.view_install': '보기 및 설치',
      'mk.fav': '☆ 즐겨찾기',
      'mk.faved': '★ 즐겨찾기됨',
      'mk.back': '← 목록으로',
      'mk.author': '제작자: ',
      'mk.avail_vers': '사용 가능한 버전',
      'mk.install': '설치',
      'mk.dl_install': '다운로드 및 설치',
      'mk.enable_aot': '내장 활성화',
      'mk.aot_title': 'AOT 내장 모드 (WASM 포함)',
      'mk.aot_desc': '활성화 후 다음 실행 시 로드됩니다',
      'mk.no_archive': '직접 다운로드 가능한 파일이 없습니다.',
      'mk.loading_vers': 'Modrinth 버전 목록 불러오는 중…',
      'mk.no_vers': '사용 가능한 버전을 찾을 수 없습니다.',

      'tr.btn': '🌐 번역',
      'tr.orig': '원문',
      'tr.loading': '번역 중…',
      'tr.page_btn': '🌐 페이지 번역',
      'tr.page_orig': '원문 보기',
      'tr.page_busy': '번역 중 ({done}/{total})…',
      'tr.failed': '번역 요청에 실패했습니다. 네트워크를 확인하세요.',

      'hp.badge': '⚠ 데스크톱 코어 필요',
      'hp.detail_title': '웹 호환성 경고: 에셋/콘텐츠 반쪽 팩',
      'hp.detail_body': '이 모드는 데스크톱 네이티브 코어(.dll/.so/.dylib)가 필요합니다. 브라우저 WASM 환경에서 단독 설치하면 의존성 누락으로 검은 화면이나 오류가 발생합니다.',
      'hp.alt_hint': '브라우저에서 바로 실행되는 독립 WASM 대안 추천: {alt}',
      'hp.alt_jump': '추천 대안 보기: {alt}',
      'hp.confirm': '⚠ 호환성 경고:\n"{title}"은(는) 데스크톱 네이티브 코어가 필요한 반쪽 팩입니다.\n웹 버전에서 단독 설치 시 실행 중 검은 화면이나 오류가 발생합니다.\n{altLine}\n그래도 설치하시겠습니까?',
      'hp.confirm_alt': '\n추천 NCLR 독립 WASM 대안: "{alt}".',
      'hp.res_warn': '⚠ 데스크톱 네이티브 코어 누락 (검은 화면 원인 가능, 비활성화 또는 삭제 권장)',
    },
  };

  function detectBrowserLang() {
    const list = (navigator.languages && navigator.languages.length)
      ? navigator.languages
      : [navigator.language || 'zh-CN'];
    for (const raw of list) {
      const s = String(raw || '').toLowerCase();
      if (!s) continue;
      if (s.startsWith('zh')) {
        if (s.includes('tw') || s.includes('hk') || s.includes('mo') || s.includes('hant')) return 'zh_tw';
        return 'zh_cn';
      }
      if (s.startsWith('ja')) return 'ja_jp';
      if (s.startsWith('ko')) return 'ko_kr';
      if (s.startsWith('en')) return 'en_us';
    }
    return 'zh_cn';
  }

  function getSetting() {
    try {
      const v = localStorage.getItem(LS_LANG);
      if (v === 'auto' || (v && LOCALES[v])) return v;
    } catch {}
    return 'auto';
  }

  function getLang() {
    const s = getSetting();
    return s === 'auto' ? detectBrowserLang() : s;
  }

  function getLocaleMeta(code) {
    return LOCALES[code || getLang()] || LOCALES.zh_cn;
  }

  function getSyncGameLang() {
    try { return localStorage.getItem(LS_SYNC_GAME) !== '0'; } catch { return true; }
  }

  function setSyncGameLang(enabled) {
    try { localStorage.setItem(LS_SYNC_GAME, enabled ? '1' : '0'); } catch {}
    if (enabled) syncGameLangToVfs().catch(() => {});
  }

  function t(key, vars) {
    const lang = getLang();
    const table = DICT[lang] || DICT.zh_cn;
    let str = table[key] ?? DICT.zh_cn[key] ?? key;
    if (vars && typeof vars === 'object') {
      str = str.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : ''));
    }
    return str;
  }

  function applyDom(root) {
    const scope = root || document;
    const meta = getLocaleMeta();
    if (scope === document && document.documentElement) {
      document.documentElement.lang = meta.html;
    }
    scope.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });
    scope.querySelectorAll('[data-i18n-ph]').forEach((el) => {
      const key = el.getAttribute('data-i18n-ph');
      if (key) el.setAttribute('placeholder', t(key));
    });
    scope.querySelectorAll('[data-i18n-title]').forEach((el) => {
      const key = el.getAttribute('data-i18n-title');
      if (key) {
        const val = t(key);
        el.setAttribute('title', val);
        if (el.hasAttribute('aria-label')) el.setAttribute('aria-label', val);
      }
    });
  }

  async function syncGameLangToVfs() {
    const F = globalThis.SRFiles;
    if (!F || typeof F.read !== 'function' || typeof F.install !== 'function') return false;
    const mcLang = getLang();
    const optPath = (F.dirs && F.dirs.options) || '/tmp/sunrise/options.txt';
    try {
      const existing = await F.read(optPath);
      const dec = new TextDecoder();
      const enc = new TextEncoder();
      let text = existing ? dec.decode(existing) : '';
      if (/^lang:/m.test(text)) {
        text = text.replace(/^lang:.*$/m, `lang:${mcLang}`);
      } else {
        text = text ? `${text.replace(/\s*$/, '')}\nlang:${mcLang}\n` : `lang:${mcLang}\n`;
      }
      await F.install(optPath, enc.encode(text));
      return true;
    } catch {
      return false;
    }
  }

  function setLang(code) {
    const next = (code === 'auto' || LOCALES[code]) ? code : 'auto';
    try { localStorage.setItem(LS_LANG, next); } catch {}
    const resolved = getLang();
    applyDom(document);
    if (getSyncGameLang()) {
      syncGameLangToVfs().catch(() => {});
    }
    window.dispatchEvent(new CustomEvent('sr-lang-change', {
      detail: { setting: next, lang: resolved, label: getLocaleMeta(resolved).label },
    }));
    return resolved;
  }

  // ── 模组半包（Assets/Content Half-Pack）统一检测 ──
  const HALF_PACK_ALTERNATIVES = {
    projecte: { id: 'equivalent', label: 'Equivalent Exchange (equivalent.hmod · NCLR WASM)', source: 'nclr' },
  };
  const KNOWN_HALF_PACK_IDS = new Set([
    'projecte', 'wayfarer', 'wayfarer_stones', 'wayfarer-stones',
    'deepbore', 'deepbore_quarry', 'deepbore-quarry',
    'voltz', 'voltz_core', 'vast_packs', 'vast-packs', 'gravestone',
  ]);

  function detectHalfPack(info) {
    if (!info) return null;
    const id = String(info.id || '').toLowerCase().trim();
    const title = String(info.title || info.name || '').trim();
    const desc = String(info.description || info.summary || '').trim();
    const hasWasm = Boolean(info.hasWasm || info.isAot);
    if (hasWasm) return null;

    const byTitle = /\((assets|content)\)/i.test(title);
    const byDesc = /\b(pair with|needs|requires|for the)\b[^.\n]{0,70}\bnative mod\b|content half|companion native/i.test(desc);
    const byId = KNOWN_HALF_PACK_IDS.has(id);

    if (!byTitle && !byDesc && !byId) return null;
    return {
      isHalfPack: true,
      alternative: HALF_PACK_ALTERNATIVES[id] || null,
    };
  }

  // ── 资源一键翻译引擎（带 localStorage 缓存与免 Key 双接口回退） ──
  let trCache = null;
  const trInFlight = new Map();

  function loadTrCache() {
    if (trCache) return trCache;
    try {
      const raw = JSON.parse(localStorage.getItem(LS_TR_CACHE) || '{}');
      trCache = (raw && typeof raw === 'object') ? raw : {};
    } catch {
      trCache = {};
    }
    return trCache;
  }

  function saveTrCache() {
    if (!trCache) return;
    try {
      const keys = Object.keys(trCache);
      if (keys.length > TR_CACHE_MAX) {
        for (const k of keys.slice(0, keys.length - TR_CACHE_MAX)) delete trCache[k];
      }
      localStorage.setItem(LS_TR_CACHE, JSON.stringify(trCache));
    } catch {}
  }

  function trKey(tl, text) {
    return `${tl}::${text}`;
  }

  function getCachedTranslation(text, targetLang) {
    const clean = String(text || '').trim();
    if (!clean) return null;
    const tl = getLocaleMeta(targetLang).tr;
    const cache = loadTrCache();
    return cache[trKey(tl, clean)] || null;
  }

  async function fetchGoogleTranslate(text, tl) {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) return null;
      const data = await r.json();
      if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
      const out = data[0].map((seg) => (Array.isArray(seg) ? seg[0] : '')).join('').trim();
      return out || null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchMyMemory(text, tl) {
    const snippet = text.slice(0, 480);
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(snippet)}&langpair=en|${encodeURIComponent(tl)}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) return null;
      const data = await r.json();
      const out = data?.responseData?.translatedText;
      if (!out || /MYMEMORY WARNING/i.test(out)) return null;
      return String(out).trim();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function translateText(text, targetLang) {
    const clean = String(text || '').trim();
    if (!clean) return '';
    const tl = getLocaleMeta(targetLang).tr;
    const key = trKey(tl, clean);
    const cache = loadTrCache();
    if (cache[key]) return cache[key];
    if (trInFlight.has(key)) return trInFlight.get(key);

    const p = (async () => {
      let result = await fetchGoogleTranslate(clean, tl);
      if (!result) result = await fetchMyMemory(clean, tl);
      if (result) {
        cache[key] = result;
        saveTrCache();
      }
      trInFlight.delete(key);
      return result;
    })();
    trInFlight.set(key, p);
    return p;
  }

  // 页面加载即刻设置 html[lang]
  if (document.documentElement) {
    document.documentElement.lang = getLocaleMeta().html;
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => applyDom(document), { once: true });
  } else {
    applyDom(document);
  }

  window.SRI18n = {
    LOCALES,
    detectBrowserLang,
    getSetting,
    getLang,
    getMcLang: getLang,
    getPosixLang: () => getLocaleMeta().posix,
    getTranslateTarget: () => getLocaleMeta().tr,
    getLocaleMeta,
    getSyncGameLang,
    setSyncGameLang,
    setLang,
    syncGameLangToVfs,
    t,
    applyDom,
    detectHalfPack,
    getCachedTranslation,
    translateText,
  };
})();
