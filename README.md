<p align="center"><img src="docs/logo.png" width="120" alt="logo" /></p>

# 开源小系统 01 · Aurora 壁纸

> 零成本搭一个自己的 4K 壁纸站：分类浏览、搜索、瀑布流、大图预览、原图下载、邮箱登录、收藏、投稿 + 管理员审核。
> 纯前端（无需构建）+ [Supabase](https://supabase.com)（数据库 / 登录 / 图片存储）+ GitHub Pages（免费托管）。

- 🔗 在线演示：https://xiaozhuangping-cpu.github.io/oss-01-wallpaper/
- 📺 视频教程：B 站 / 抖音搜索「开源小系统 01」
- 🤖 代码由 **Claude Opus 5.5**（Anthropic，模型 ID `claude-opus-5-5`）在 Claude Code 中生成，见 [关于代码](#-关于代码)
- 🧩 不想看文档？直接跳到 [一键 AI 部署提示词](#-一键-ai-部署提示词)

![screenshot](docs/screenshot.jpg)

## 功能

| 功能 | 说明 |
|---|---|
| 瀑布流 | 按图片真实宽高比排版，滚动无限加载，不会跳动 |
| 筛选 | 分类、横屏 / 竖屏 / 4K、最新 / 最多下载 / 最多收藏 |
| 搜索 | 标题模糊搜索 + 标签精确匹配 |
| 大图预览 | 先显示缩略图再加载原图，← → 切换，Esc 关闭 |
| 下载 | 一键下载原图，自动统计下载次数 |
| 登录 | 邮箱魔法链接，无需密码 |
| 收藏 | 登录后收藏，「我的收藏」单独查看 |
| 投稿 | 拖拽上传，前端自动生成缩略图，进入待审核 |
| 审核 | 管理员在网页里一键通过 / 拒绝 |
| 演示模式 | 不配置 Supabase 也能打开，用内置示例图片 |

## 目录结构

```
├── index.html                 页面
├── css/style.css              样式（PC 优先，窄屏兜底）
├── js/
│   ├── config.js              Supabase 配置（留空 = 演示模式）
│   ├── demo-data.js           演示模式示例数据
│   └── app.js                 全部逻辑
├── supabase/
│   ├── schema.sql             建表 + 权限（RLS）+ 存储桶，一次执行
│   └── seed.sql               可选：48 张示例壁纸
└── .github/workflows/deploy.yml   推送即自动部署到 GitHub Pages
```

## 手动部署（约 10 分钟）

### 1. Fork 并开启 GitHub Pages

1. 点右上角 **Fork**（仓库名保持 `oss-01-wallpaper` 或改成你喜欢的）。
2. 进入你 Fork 的仓库 → **Settings → Pages → Build and deployment → Source** 选 **GitHub Actions**。
3. **Actions** 标签页 → 选 `Deploy to GitHub Pages` → **Run workflow**。
4. 一两分钟后打开 `https://<你的用户名>.github.io/<仓库名>/`，此时是**演示模式**。

### 2. 创建 Supabase 项目

1. 打开 [supabase.com](https://supabase.com) 注册并 **New project**（地区选离用户近的，如 Singapore / Tokyo）。
2. 左侧 **SQL Editor → New query**，粘贴 [`supabase/schema.sql`](supabase/schema.sql) 全部内容 → **Run**。
3. （可选）再新建一个查询，粘贴 [`supabase/seed.sql`](supabase/seed.sql) → **Run**，导入 48 张示例图。
4. 左侧 **Authentication → URL Configuration**：
   - **Site URL** 填你的 Pages 地址，如 `https://<你的用户名>.github.io/oss-01-wallpaper/`
   - **Redirect URLs** 添加同样的地址，本地调试再加 `http://localhost:5173/`
5. 左侧 **Project Settings → API Keys**（旧版叫 API），复制：
   - **Project URL**（`https://xxxx.supabase.co`）
   - **anon public** key 或 **publishable** key（`sb_publishable_...`）

> ⚠️ 只能用 anon / publishable key。**service_role / secret key 绝对不能放到前端**，工作流检测到会直接终止部署。

### 3. 把配置填进 GitHub

仓库 → **Settings → Secrets and variables → Actions → Variables 标签 → New repository variable**：

| 名称 | 值 |
|---|---|
| `SUPABASE_URL` | Project URL |
| `SUPABASE_KEY` | anon / publishable key |
| `SITE_NAME`（可选） | 网站名，如「我的壁纸站」 |

然后 **Actions → Deploy to GitHub Pages → Run workflow** 重新部署。演示模式的紫色横幅消失就说明连上了。

### 4. 把自己设成管理员

1. 在网站上点 **登录**，用邮箱收到的链接登录一次。
2. 回到 Supabase **SQL Editor** 执行：

```sql
insert into public.admins (user_id)
select id from auth.users where email = '你的邮箱'
on conflict do nothing;
```

3. 刷新网站，顶栏会出现 **审核** 按钮；管理员自己投稿会直接上架。

## 本地运行

```bash
python3 -m http.server 5173
# 打开 http://localhost:5173
```

要连 Supabase，直接改 `js/config.js` 里的 `SUPABASE_URL` 和 `SUPABASE_KEY`（anon key 本来就是公开的，可以提交；但更推荐用仓库变量）。

## 常见问题

| 现象 | 原因 / 解决 |
|---|---|
| 一直是演示模式 | 仓库变量名必须是 `SUPABASE_URL` / `SUPABASE_KEY`，改完要重新跑一次工作流 |
| 登录邮件点了跳到 localhost | Supabase 的 Site URL / Redirect URLs 没改成 Pages 地址 |
| 收不到登录邮件 | Supabase 自带邮件服务只给**组织成员的邮箱**发信，且每小时只有几封；要让所有访客都能登录，请在 Authentication → Emails → SMTP Settings 配置自己的邮箱服务（如 Resend、阿里云邮件推送） |
| 投稿报 `row-level security` | 没执行 `schema.sql`，或执行时报错了，重新完整执行一次 |
| 投稿报 `Bucket not found` | 同上，`schema.sql` 最后一段会创建 `wallpapers` 存储桶 |
| 看不到审核按钮 | 第 4 步没做，或做完没刷新 |
| 免费额度 | Supabase 免费版：500MB 数据库、1GB 文件存储、每月 5GB 流量；项目 7 天无访问会暂停，打开控制台即可恢复 |

## 🤖 关于代码

Logo 由 Google Gemini 生成。

本项目的全部代码（前端、数据库、部署脚本、README）由 **Anthropic 的 Claude Opus 5.5**（模型 ID：`claude-opus-5-5`）在 [Claude Code](https://claude.com/claude-code) 中生成。作者负责提出需求、确定设计方向、审核和实测。

## 🧩 一键 AI 部署提示词

把下面整段复制给 Claude Code / Cursor / Codex / Trae 等**能执行命令**的 AI 编程工具，它会一步步带你完成部署。需要你在浏览器里点的步骤（注册、复制密钥），它会停下来告诉你怎么做。

````text
你是我的部署助手。请帮我把开源项目「Aurora 壁纸」(oss-01-wallpaper) 部署上线。
项目说明：纯静态前端（index.html + js/ + css/，无需构建）+ Supabase（数据库、邮箱登录、图片存储）+ GitHub Pages（通过 .github/workflows/deploy.yml 自动部署）。

请按顺序执行，每一步完成后告诉我结果再继续；需要我在网页上操作的步骤，请给出精确的点击路径并等我回复：

1. 检查环境：确认已安装 git 和 gh（GitHub CLI），并用 `gh auth status` 确认已登录；没登录就引导我执行 `gh auth login`。
2. Fork 仓库：`gh repo fork https://github.com/xiaozhuangping-cpu/oss-01-wallpaper --clone`，进入目录。
3. 开启 Pages：执行
   `gh api -X POST repos/{owner}/{repo}/pages -f build_type=workflow`
   （如果已开启会报 409，忽略即可），然后 `gh workflow run deploy.yml`，告诉我演示模式地址 https://<owner>.github.io/<repo>/。
4. Supabase：让我去 https://supabase.com 新建项目，然后：
   a. 把 supabase/schema.sql 的完整内容展示给我，让我粘贴到 SQL Editor 执行；问我是否要导入示例数据 supabase/seed.sql。
   b. 让我在 Authentication → URL Configuration 里把 Site URL 和 Redirect URLs 都设为上一步的 Pages 地址。
   c. 让我把 Project URL 和 anon（或 publishable）key 发给你。如果我发来的 key 是 service_role 或 sb_secret_ 开头，必须拒绝并提醒我换成 anon / publishable key。
5. 写入配置：
   `gh variable set SUPABASE_URL --body "<URL>"`
   `gh variable set SUPABASE_KEY --body "<KEY>"`
   问我网站名称，若有则 `gh variable set SITE_NAME --body "<名称>"`。
   然后 `gh workflow run deploy.yml`，用 `gh run watch` 等待完成。
6. 验证：用 curl 请求 Pages 地址下的 js/config.js，确认 SUPABASE_URL 已生效；提醒我打开网站，演示模式横幅应已消失。
7. 管理员：让我在网站上用邮箱登录一次，然后给我这条 SQL 去 SQL Editor 执行（把邮箱换成我的）：
   insert into public.admins (user_id) select id from auth.users where email = '<我的邮箱>' on conflict do nothing;
8. 最后输出一份清单：网站地址、Supabase 项目地址、如何投稿和审核、免费额度注意事项（Supabase 项目 7 天无访问会暂停）。

注意：不要修改业务代码；不要把任何 service_role / secret key 写入仓库或前端；遇到报错先读错误信息并给出原因，再提出修复方案。
````

## 许可证

[MIT](LICENSE)。示例图片来自 [Lorem Picsum](https://picsum.photos)（Unsplash 授权，可免费使用）。
