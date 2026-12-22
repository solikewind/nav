# GoXny Nav 可视化管理 · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在本人登录后，用电脑和手机管理网站、分类和图片，逐批发布到 GitHub。

**Architecture:** 公开站仍直接读取原清单；浏览器和 Worker 共用无 DOM 的清单校验。独立 Worker 同源提供管理页和 API，所有发布都基于同一个仓库快照。

**Tech Stack:** 原生浏览器模块、Canvas、IndexedDB、Cloudflare Workers、jose、image-size、Node 测试与 Playwright。

**Spec:** [设计与验收](../specs/2026-12-22-goxny-nav-admin-design.md)

## Global Constraints

- 仅 `solikewind/nav` 的 `main`；只写 `data/navigation.json` 和新增 `icons/`、`covers/`。不改现有清单、DNS、扩展或博客。仅在正式授权及线上验收后启用管理链接。
- 仅站主；会话最长 2 小时，不保留刷新令牌。原图上限 12 MiB、2400 万像素，图标 128×128 / 64 KiB、封面 960×540 / 256 KiB，单次新增合计 1 MiB。
- 本地用测试替身隔离 GitHub，测试不读取凭据，不发布。命令在仓库根目录执行。

### 1. 兼容原清单、图片混排及编辑模型

- [x] 在 `tests/editor.test.mjs` 测试父级继承、单站覆盖、空分类、同名冲突和移动子树。`node --test tests/editor.test.mjs` 应先失败。
- [x] 修改 `js/catalog.mjs`、`js/view.mjs`、`css/nav.css`，解析完整层级再搜索，图片出错依次回退。新增 `js/editor.mjs` 保留可编辑原始字段，对不认识的字段直接报错。

```js
const {groups}=buildCatalog([{path:['工具'],layout:'cover',sites:[]},
  {path:['工具','文档'],sites:[{name:'Go',url:'https://go.dev',cover:'go.webp'}]}]);
assert.equal(searchGroups(groups,'Go')[0].sites[0].layout,'cover');
```

- [x] `node --test` 和 `node tests/browser.cjs` 保持原有六项及浏览器基线通过，提交 `feat: 支持分类与网站卡片样式和无损编辑`。

### 2. 登录和原子发布

- [x] 在 `tests/worker.test.mjs` 通过 Worker 的 `fetch(request, env)` 从授权重定向测到快照、发布与退出；替换 GitHub 网络，先运行 `node --test tests/worker.test.mjs`，验证新接口缺失。
- [x] 在 `admin/worker/{index,auth,github,media}.mjs` 分开路由、PKCE 和加密会话、仓库读写、图片检查。`GET /api/snapshot` 返回 `{oid,records,files,csrf}`。`POST /api/publish` 传 `{oid,records,images}`；成功返回 `{oid,url}`，冲突返回 409。锁定依赖在 `admin/package.json` 和锁文件，忽略本机配置和构建输出。

```js
const input={branch:{repositoryNameWithOwner:'solikewind/nav',branchName:'main'},
  expectedHeadOid:oid,message:{headline:'更新导航网址与图片'},fileChanges:{additions}};
assert.equal(input.fileChanges.additions[0].path,'data/navigation.json');
```

- [x] `node --test` 覆盖拒绝非站主、失效回调、错误 Origin、超限图片和错误基线，确认失败不创建提交。提交 `feat: 由 Worker 限权登录并校验 GitHub 发布`。

### 3. 可视化管理与本地草稿

- [x] 用 `tests/admin-browser.cjs` 启动仅回环的测试服务，验证登录和编辑界面缺失；之后桌面与手机共用实际界面，替换 API。测试用法：

```js
await page.getByRole('button',{name:'添加网站',exact:true}).click();
await page.getByLabel('网站地址').fill('https://example.org/');
await page.getByRole('button',{name:'保存到草稿'}).click();
await page.locator('#pending').waitFor();
await page.reload();
await page.getByText('example.org',{exact:true}).first().waitFor();
```

- [x] 在 `admin/site/` 增加 `index.html`、`ui.css`、`app.mjs`、`images.mjs`、`drafts.mjs`，表单编辑网站和三级分类，支持拖拽与按钮排序、筛选、裁剪与图片库。草稿保存原始快照及新图片；先看差异再发布；冲突保留两侧内容供人工合并。
- [x] `admin/build.mjs` 只复制前端和共享资源，`admin/wrangler.jsonc` 同源提供 API 与静态资源。`node admin/build.mjs && node tests/admin-browser.cjs` 验证两端编辑、恢复、冲突和提交结果。提交 `feat: 加入双端管理页和本地配图草稿`。

### 4. 交付与发布检查

- [ ] `index.html`、`js/app.mjs` 加入默认隐藏的管理入口；README 写明真实地址、权限、凭据放置、预览和回退顺序。
- [ ] `node --test && node tests/browser.cjs && node tests/admin-browser.cjs`、`npm --prefix admin run check`、`git diff --check`。检查两端截图、无模拟后门、无原清单变化，提交 `docs: 说明管理入口和部署步骤`。
- [ ] 真实部署是单独的用户操作：由站主在服务控制台完成授权，获准后再测试跨设备刷新和回退，不使用真实仓库做开发测试。
