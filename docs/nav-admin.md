# 管理页：本机体验与上线

公开站是 https://nav.goxny.top/ 。管理站单独运行在 Cloudflare Worker，由同一域名提供页面、授权回调和 API。发布目标固定为 `solikewind/nav` 的 `main` 分支。下面的命令都从仓库根目录执行。

## 本机先试用

本项目在 Node.js 24 下验证。首次安装执行第一行，后续重建只需后两行。

```sh
npm --prefix admin ci
node admin/build.mjs
node tests/preview.cjs 4173
```

在这台电脑打开 http://127.0.0.1:4173/ ，看到「本地体验」提示即为模拟环境。可以试试「未配图」→ 点击卡片 → 选图或粘贴 → 裁剪 → 保存 → 刷新 → 确认发布。服务只监听本机，模拟登录，模拟发布仅改进程内的数据，不会提交到 GitHub；停止服务后模拟发布的内容消失。草稿存在当前浏览器的 IndexedDB，与正式管理站隔离。按 Ctrl+C 停止，端口占用可换另一个端口。

- 网站可跨组移动、置顶、取消置顶或删除。删除网站可在本次编辑中撤销；撤销栈不跨刷新。删除分类前必须先移走网站和子分类。
- 图标和封面分别保存，可复用。输入 PNG / JPEG / WebP，最大 12 MiB、2400 万像素。只上传浏览器裁剪压缩后的结果：图标 128×128、最多 64 KiB；封面 960×540、最多 256 KiB。每次新增图片总计最多 1 MiB，过大时减少本批配图。移除引用不删除已发布的文件。
- 草稿不会跨设备同步。退出时可以自行选择清除草稿；清除浏览器站点数据会丢失本机未发布内容。避免在同一浏览器同时编辑多个标签页。

## 首次正式配置（站主操作）

1. 公开站先发布兼容封面的代码，保留 `index.html` 中的 `data-admin-origin=""`。沿用现有 Pages 设置、CNAME 和 .nojekyll，博客和 DNS 无需修改。管理页面只部署到 Worker，不能直接用 Pages 上的源码目录登录。
2. 先运行 `npm --prefix admin run check` 做打包预检。正式部署需要授权：在目标 Cloudflare 账号确认有可用的 workers.dev 子域名、免费额度和 Worker 名称，确认不会覆盖其他服务，然后执行 `npm --prefix admin run deploy`。只上传打包后的 Worker 和 `admin/.dist/` 静态资源。记录实际输出的根地址，例如 `https://goxny-nav-admin.<账号子域名>.workers.dev`，后文记作 `<管理源>`。未配置授权参数时 API 提示需要配置属于预期。
3. 在站主 GitHub 的 Settings → Developer settings → GitHub Apps → New GitHub App 注册应用。Homepage URL 填管理站首页；Callback URL 精确填 `<管理源>/auth/callback`。启用会过期的用户令牌，不勾选安装时自动发起 OAuth，关闭 Webhook；从管理页按钮发起登录。安装范围选 Only on this account。仓库权限只开 Contents: Read and write 和默认的 Metadata: Read-only；无需工作流、组织或管理权限。创建后在 Install App 中只选择 `solikewind/nav`。使用 Client ID 和生成的 Client secret，无需 App 私钥或个人令牌。
4. Cloudflare → Workers & Pages → goxny-nav-admin → Settings → Variables and Secrets，将下列四项按 Secret 添加并部署。不要写入仓库、静态资源、日志或聊天。保持请求日志关闭。

| 名称 | 值 |
| --- | --- |
| ADMIN_ORIGIN | 实际管理源，带 https://，不含路径或尾斜线 |
| GITHUB_CLIENT_ID | GitHub App 的 Client ID，不是 App ID |
| GITHUB_CLIENT_SECRET | 上一步生成的 Client secret |
| SESSION_KEY | 本机独立生成的 32 字节随机值的标准 Base64 编码；例如在私人终端执行 `openssl rand -base64 32`，将结果直接填入控制台。更换会使已有会话失效 |

5. 先直接打开实际管理地址，电脑和手机分别登录，确认仅允许站主（GitHub 数字 ID `108873081`）。核对清单、GitHub 提交邮箱隐私设置和 main 分支写入规则。经站主同意后，仅用公开测试条目和小图片完成一次真实发布、跨设备刷新和还原，观察免费额度使用。超限时缩小批次，勿自动开通付费服务。
6. 验收通过后，才把公开站 `index.html` 内 `data-admin-origin=""` 填成实际管理源并提交。只接受 `https://goxny-nav-admin.<账号子域名>.workers.dev` 格式的根地址，不填示例、路径或凭据。空值时入口隐藏。以后修改后台代码需单独部署 Worker，日常增删网址无需重新部署后台。

## 发布、冲突和恢复

- 「确认发布」将清单和新图片写成一个带基线版本检查的提交。看到「已提交」后查看提交或 GitHub Actions 中 Pages 的部署状态。部署完成后刷新公开导航；如果延迟或失败，先看部署日志，不要反复提交。
- 另一台设备先发布后，在「有更新需要核对」中查看原版、本机和 GitHub。独立分组合并，同组冲突要手动选**整个分组**。如两边都要，先记下要补回的条目。核对顺序，合并到草稿，补齐后再次预览、发布。断网后先看「发布记录」和最新快照，未确认时保留草稿。
- 误改可在管理页改回来并发布，或从「发布记录」找正确版本，把需要的分组恢复到当前清单后做一次新提交。核对其他设备的后续改动，不回退整个分支，不删除共享图片。若要停用，先清空公开入口并等 Pages 更新，再停用 Worker 和移除 GitHub App 授权。隐藏入口本身不会撤销权限。

## 验证

```sh
node --test
npm --prefix admin run check
node tests/browser.cjs
node tests/admin-browser.cjs
git diff --check
```

浏览器测试需可加载 Playwright 和 Chromium，可用 CHROME_PATH 指定 Chrome。两个测试服务使用临时本机端口，手机为触屏模拟。打包预检和模拟测试都不能替代实际 Cloudflare 运行、GitHub 登录和 Pages 发布验收。

官方参考：[注册 GitHub App](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app) · [GitHub App 网页授权](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) · [Worker Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
