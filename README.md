# GoXny Nav

[公开导航](https://nav.goxny.top/) 免登录，使用原生 HTML、CSS、JavaScript 和一份 JSON，无需构建。支持三级分类、置顶、图标和封面混排、站内和 Bing 搜索、深浅色和手机目录。站主可以通过独立管理页维护内容，公开导航不依赖它运行。

## 搜索

- **站内**：每次打开页面默认使用此模式。输入后按站名、描述、域名和各级分类实时筛选，关键词不离开本页。
- **Bing**：点搜索框右侧的 `Bing`，保留已输入的内容并恢复完整网址清单。按回车或点放大镜才会把关键词交给 Bing，在新标签页打开结果。切回 `站内` 会用原词继续筛选。
- 按 `/` 聚焦搜索框，按 `Esc` 关闭目录或清空输入。导航页只在本地保存外观偏好，不记录搜索词。

## 可视化管理

正式管理站配置并验收后，电脑侧栏和手机目录底部会显示「管理」。目前入口默认隐藏。想先体验，请看[本机预览、上线与回退](docs/nav-admin.md)。

1. 用站主 GitHub 账号登录，点「添加网站」或点击现有卡片。粘贴地址、选择分类，留空名称时默认用域名。分类旁的「···」可移动、重命名、排序或删除空分类。
2. 选小图标或大图封面，拖入或选择图片，也可在图片区域粘贴截图。裁剪后点「使用图片」。已有素材可以从图片库复用。切换样式不会删除另一张图。
3. 「保存到草稿」只保存在这台设备的这个浏览器中。确认差异后点「发布更改」→「确认发布」。等 GitHub Pages 部署完成，其他设备刷新即可看到。图片和网址公开且保留在提交历史中。

## 手动维护（备用）

在 GitHub 上打开 [data/navigation.json](data/navigation.json)，点击铅笔编辑，修改后提交到用于发布的 `main`。等 Pages 发布完成，手机和电脑重新打开或刷新同一网址即可。**清单和图标会公开，不能写入内部地址、含访问令牌的链接或其他私密信息。**

例如，要在「编程开发 → Go 语言 → 官方文档」增加一个网站，就把下面这行加入该分组的 `sites` 数组，注意相邻条目之间用英文逗号分隔：

```json
{"name": "Go 语言之旅", "url": "https://go.dev/tour/", "icon": "go.svg", "desc": "通过在线练习学习 Go", "pin": 7}
```

要新建分类，就在最外层数组中再放一个分组。这个例子只有一级分类且是纯文字链接：

```json
{
  "path": ["个人博客"],
  "sites": [
    {"name": "GoXny", "url": "https://goxny.top/"}
  ]
}
```

- `path`：1–3 个非空分类名。相同前缀共用目录，完全相同的路径合并网址。分组按首次出现排列；调整数组顺序即可调整展示顺序。
- `name`、`url`：必填。网址需要 `https://` 或 `http://`，不要写账号密码。无效条目会跳过并提示数量。
- `desc`、`icon`：可选。图标放在 [icons](icons/) 下，只填写文件名，如 `go.svg`、`blog.png`，不是外部 URL。不写或加载失败时显示文字。
- `layout`：分组和网站都可选 `icon` / `cover`，网站优先，其次沿分类往上找，默认小图标。`cover` 是 `covers/` 下的封面文件名。封面加载失败会回退到图标、文字；置顶区始终紧凑。空分类用 `sites: []` 保留。
- `pin`：可选正整数，越小越靠前；相同数字按配置顺序排列。移除 `pin` 取消置顶，删除整条记录才会移除网站。清单不允许注释或末尾多余的逗号。

点击分类名跳到对应分组，箭头只展开或收起目录。右上角可切换外观。

## 发布与域名

- 导航入口：[https://nav.goxny.top/](https://nav.goxny.top/)。博客仍在 [https://goxny.top/](https://goxny.top/)，由另一个仓库发布。
- `solikewind/nav` 的 **Settings → Pages** 使用 **Deploy from a branch**，来源为 `main` 的 `/(root)`。更新站点时保留根目录的 [CNAME](CNAME) 文件，内容仅为 `nav.goxny.top`。
- DNS 中的 `nav` 记录为 `CNAME`，目标是 `solikewind.github.io`。Pages 的 **Custom domain** 为 `nav.goxny.top`，启用 **Enforce HTTPS**。日常增删网址无需修改这些设置。

运行需要 `index.html`、`assets/`、`css/`、`js/`、`data/`、`icons/` 和实际引用的 `covers/`；仓库根目录的 `.nojekyll` 用于直接发布静态文件。无需上传 `tests/` 和 `docs/` 才能运行。

## 本地预览与验证

在仓库根目录运行以下命令，打开 `http://127.0.0.1:8000/`。不要直接双击 HTML，页面通过 HTTP 读取 JSON 和模块。

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

- `node --test tests/catalog.test.mjs`：只测公开导航的清单和搜索，无需安装依赖。完整测试先执行 `npm --prefix admin ci`，再运行 `node --test`，包含编辑、登录与模拟 GitHub 发布。
- `node tests/browser.cjs`：可选浏览器回归，开发环境需能加载 `playwright` 和 Chromium，也可通过 `CHROME_PATH` 指定本机 Chrome。脚本用临时本地端口验证 `/nav/`、手机与电脑、主题切换、配置更新和错误恢复，不会写入真实清单。设置 `NAV_SHOTS` 可导出截图。
