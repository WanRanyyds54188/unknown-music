# 接入 GitHub 仓库：unknown 音乐搜索

这份是「把 `music-site` 推进 GitHub，再让 Netlify 自动跟着仓库部署」的完整教程，从零开始，每一步都带命令和报错对照。

整体路线：

```
装 Git  →  注册 GitHub 并建空仓库  →  配置身份与认证  →  本地 init/add/commit/push
       →  Netlify 授权连接仓库  →  以后每次 git push 自动重新部署
```

> 项目目录：`C:\Users\Administrator\Desktop\test\music-site`
> 下面所有命令都在 **PowerShell** 里执行（开始菜单搜 PowerShell，或按 `Win+R` 输入 `powershell` 回车）。

---

## 一、装 Git

### 方式 1：winget（Windows 10/11 自带，最省事）

```powershell
winget install --id Git.Git -e --source winget
```

装完**必须重开一个 PowerShell 窗口**（PATH 要重新加载），再验证：

```powershell
git --version        # 期望：git version 2.4x.x.windows.x
```

### 方式 2：官网安装包

1. 打开 https://git-scm.com/download/win ，会自动下 64 位安装包
2. 双击运行，除了下面三处，其余全部「Next」：

| 界面 | 怎么选 | 为什么 |
| --- | --- | --- |
| Choosing the default editor | 选 **Use Notepad Vim** 或你习惯的编辑器 | 只影响写 commit message 时弹出什么 |
| Adjusting the name of the initial branch | 选 **Override the default branch name for new repositories**，填 `main` | 和 GitHub / Netlify 默认分支一致，省掉后面改名 |
| Choosing the SSH executable | 选 **Use bundled OpenSSH** | 后面配 SSH key 用得上 |
| Configuring the line ending conversions | 保持默认 **Checkout Windows-style, commit Unix-style line endings** | 前端项目无所谓，提交时统一转 LF |
| Adjusting your PATH environment | 选 **Git from the PowerShell and also from the application** | 让 `git` 命令在 PowerShell 里直接能用 |

3. 装完同样重开终端，`git --version` 验证。

### 报错：`git : 无法将“git”项识别为 cmdlet、函数、脚本文件或可运行程序的名称`

原因：没装、或装完没重开终端、或安装时 PATH 选项选了「Don't adjust」。

处理：

```powershell
# 先看装到哪了
Test-Path 'C:\Program Files\Git\cmd\git.exe'
# 存在就手动加进当前会话的 PATH（永久生效要重开或注销）
$env:Path += ';C:\Program Files\Git\cmd'
git --version
```

---

## 二、注册 GitHub 并建一个空仓库

1. 打开 https://github.com/signup ，填邮箱 → 设密码 → 用户名（例：`yourname`）→ 过人机验证 → 去邮箱点验证链接
2. 登录后右上角 **`+` → New repository**
3. 填写：

| 字段 | 填什么 | 注意 |
| --- | --- | --- |
| Repository name | `unknown-music` | 小写+连字符，别带空格和中文 |
| Description | `unknown 音乐搜索 · 四音源聚合` | 随意 |
| Visibility | **Private** 或 Public 都行 | 免费 Netlify 个人号两种都支持；Private 只是仓库不公开，站点本身仍是公网可访问 |
| Add a README file | **不要勾** | 勾了远端就有提交，第一次 push 会冲突 |
| Add .gitignore | **不要勾**（选 None） | 项目里已经有 `.gitignore` 了 |
| Choose a license | **不要勾**（选 No license） | 同上，避免远端非空 |

4. 点 **Create repository**，会跳到一个「…or push an existing repository from the command line」的指导页，**这个页面留着别关**，里面就有你要用的 remote 地址。

你的仓库地址形如：

```
https://github.com/yourname/unknown-music.git          ← HTTPS（推荐新手）
git@github.com:yourname/unknown-music.git              ← SSH（第四节方式 3 用）
```

---

## 三、配置提交身份（必做一次）

不配会在 commit 时报 `Please tell me who you are`：

```powershell
git config --global user.name  "yourname"
git config --global user.email "you@example.com"
```

**关于邮箱**：GitHub 现在默认隐藏真实邮箱。去 https://github.com/settings/administrative （或 Settings → Emails）看你的转发邮箱，形如：

```
12345678+yourname@users.noreply.github.com
```

建议直接把它填进 `user.email`，这样 commit 会正确关联到你的头像，又不会暴露真实邮箱。

查看已生效的配置：

```powershell
git config --global --list
```

---

## 四、认证：让本机有权限推送到你的仓库

GitHub 从 2021 年 8 月起**已彻底禁用账号密码推送**，所以必须走下面三种之一。新手选**方式 1**。

### 方式 1：Git Credential Manager（装 Git 自带，会弹浏览器登录，最省事）

什么都不用配。第一次 `git push` 时会自动弹出浏览器：

```
Sign in with GitHub → 授权 → 回到终端继续
```

之后凭据存在 Windows 凭据管理器里，不用再登。

想提前登一次：

```powershell
git credential-manager github login
```

如果浏览器没弹出来（远程桌面、代理环境常见），改用方式 2 的 PAT。

### 方式 2：Personal Access Token（不弹浏览器，适合远程桌面/服务器）

1. 打开 https://github.com/settings/personal-access_tokens （Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token）
2. 设置：
   - **Token name**：`music-site`
   - **Expiration**：90 days 或自定义（别选 No expiration，泄露了风险大）
   - **Repository access**：选 **Only select repositories** → 选 `unknown-music`
   - **Contents** 权限：选 **Read and write**（这一项决定能不能 push）
3. 点 Generate token，**立刻复制**那串 `github_pat_...`（页面刷新后就再也看不到了）
4. push 时用户名填你的 GitHub 用户名，密码位置粘贴这串 token：

```powershell
git push -u origin main
# 提示 Username: yourname
# 提示 Password: <粘贴 github_pat_...，屏幕上不会显示字符，粘完直接回车>
```

想让它记住，不用每次粘：

```powershell
git config --global credential.helper manager
```

> Token **绝对不要**写进项目代码或提交到仓库。它只存在凭据管理器 / 你剪贴板里。

### 方式 3：SSH key（一次配好，长期最舒服）

```powershell
# 1) 生成密钥（一路回车，不要设密码短语最省事）
ssh-keygen -t ed25519 -C "you@example.com"
# 默认写到 C:\Users\Administrator\.ssh\id_ed25519

# 2) 把公钥内容复制到剪贴板
Get-Content "$HOME\.ssh\id_ed25519.pub" | Set-Clipboard

# 3) 打开 https://github.com/settings/keys → Add new SSH key
#    Key 框粘贴（Ctrl+V），Title 随便写，点 Add SSH key

# 4) 测试连通
ssh -T git@github.com
# 期望输出：Hi yourname! You've successfully authenticated...
```

然后把仓库的 remote 换成 SSH 地址：

```powershell
cd C:\Users\Administrator\Desktop\test\music-site
git remote set-url origin git@github.com:yourname/unknown-music.git
```

---

## 五、首次推送（核心步骤）

```powershell
cd C:\Users\Administrator\Desktop\test\music-site

# 1) 初始化本地仓库
git init

# 2) 先看看会提交哪些文件（重要！）
git status

# 3) 全部加入暂存区
git add .

# 4) 再确认一次
git status

# 5) 提交
git commit -m "unknown music search: 四音源 + Apple Music 风播放器 + UI Moments 动效"

# 6) 分支改名成 main（如果安装 Git 时没改默认分支）
git branch -M main

# 7) 关联远端仓库（换成你自己的用户名）
git remote add origin https://github.com/yourname/unknown-music.git

# 8) 推送并建立跟踪关系（-u 只需第一次带）
git push -u origin main
```

### 第 2/4 步 `git status` 该看到什么

**应该出现**（这些才是要上线的东西）：

```
public/            index.html、styles.css、apple-music.css、ui-moments.css、
                   ui-moments.js、app.js、motion.js、favicon.svg、fonts/unknown.ttf
lib/               upstream.mjs、visits.mjs
netlify/           functions/api.mjs
netlify.toml
package.json
server.js
README.md、DEPLOY-NETLIFY.md、DEPLOY-GITHUB.md
.gitignore
verify-*.mjs       （本地验收脚本，提交上去无害）
```

**绝对不能出现**（出现了说明 `.gitignore` 没起作用）：

```
node_modules/          几百 MB，会把仓库压垮
data/visits.json       本机访问计数
.ui-moments-ref/       动效原型参考文件
shot-*.png             验收截图
debug-*.mjs            临时调试脚本
```

`.gitignore` 里已经排掉了这些。如果 `git status` 里仍看到 `node_modules/`，多半是你在错误的目录里 `git init`（比如在 `test` 而不是 `test\music-site`）——先 `git status` 看顶部提示的路径。

### 字体文件会不会太大？

`public/fonts/unknown.ttf` 约 15MB。GitHub 的规则是：单文件 **>100MB 直接拒绝推送**，50~100MB 会警告。15MB 正常提交即可，不需要 Git LFS。

---

## 六、推送失败对照表

| 报错原文 | 原因 | 解法 |
| --- | --- | --- |
| `fatal: not a git repository (or any of the parent directories): .git` | 没在 `music-site` 里 `git init`，或 cd 错了目录 | `cd C:\Users\Administrator\Desktop\test\music-site` 后重新 `git init` |
| `Please tell me who you are` / `unable to auto-detect email address` | 没配 user.name / user.email | 见第三节 |
| `error: src refspec main does not match any` | 还没有任何提交（空仓库不存在 main 分支） | 先 `git add .` + `git commit`，再 `git branch -M main` + push |
| `remote: Support for password authentication was removed on August 13, 2021` | 密码框填了 GitHub 账号密码 | 改用第四节的 PAT 或 GCM 浏览器登录 |
| `fatal: Authentication failed for 'https://github.com/...'` | token 过期 / 权限没给 Contents:write / 用户名填错 | 重新生成 token 并勾 **Read and write**；或 `git credential-manager github logout` 后重登 |
| `git@github.com: Permission denied (publickey)` | 公钥没贴到 GitHub，或 ssh-agent 没加载密钥 | 见第四节方式 3 的第 3 步；`ssh -T git@github.com` 验证 |
| `! [rejected] main -> main (fetch first)` / `Updates were rejected because the remote contains work` | 建仓库时勾了 README/.gitignore/license，远端已有提交 | `git pull origin main --rebase` 然后 `git push -u origin main` |
| `error: RPC failed; curl 56 ...` 或 `The requested URL returned error: 413` | 单次推送体积过大（多半误提交了 node_modules） | 确认 `.gitignore` 生效；`git rm -r --cached node_modules` 后重新 commit |
| `warning: in the working copy of 'xxx' CRLF will be replaced by LF` | Windows 换行符转换提示 | 无害，忽略即可 |
| `The remote repository was not found` | remote 地址里的用户名/仓库名拼错 | `git remote -v` 检查，`git remote set-url origin <正确地址>` |

万能排查三板斧：

```powershell
git remote -v            # 远端地址对不对
git branch -a            # 当前分支叫什么、有没有 main
git log --oneline -5     # 本地有没有提交
```

---

## 七、在 Netlify 连接这个仓库

1. 打开 https://app.netlify.com/start （没账号就先用 GitHub 一键注册，最方便）
2. 点 **Import an existing project** 下的 **Deploy with GitHub**
3. 第一次会跳 **Authorize Netlify**：
   - **Only select repositories** → 勾选 `unknown-music`（比授权全部仓库安全）
   - 点 Install & Authorize
4. 回到 Netlify，构建设置会自动从 `netlify.toml` 读到，确认成下面这样：

| 字段 | 值 | 来源 |
| --- | --- | --- |
| Branch to deploy | `main` | 默认 |
| Build command | `echo "no build step: pure static + functions"` | netlify.toml |
| Publish directory | `public` | netlify.toml |
| Node version | 24 | netlify.toml `[build.environment]` |

5. 点 **Deploy site**，等 20~40 秒。日志里能看到 `@netlify/plugin...` / esbuild 打包 `api.mjs`、`npm install --omit=dev` 只装 `@netlify/blobs`。
6. 完成后顶部显示 `https://<随机名>.netlify.app`，打开应能看到 unknown 首页 + 30 首推荐。

验证接口（浏览器直接访问，返回 JSON 就通）：

```
https://<你的站>.netlify.app/api/health
https://<你的站>.netlify.app/api/visits   ← 这个用 POST，见下
```

```powershell
curl.exe -X POST https://<你的站>.netlify.app/api/visits
# 期望：{"ok":true,"total":N,"storage":"netlify-blobs"}
```

> 更多 Netlify 侧的细节（限制、绑域名、转码、FAQ）在 **[DEPLOY-NETLIFY.md](DEPLOY-NETLIFY.md)**。

### 打开 `/api/health` 显示 Netlify「Page not found / 未找到页面」

这不是 Git 或仓库的问题，是**路由**问题。Netlify 只会把函数的**名字本身**暴露成干净 URL（`/api`），`/api/health`、`/api/search` 这类**子路径不会自动进函数**，必须在 `netlify.toml` 里显式转发——仓库里已经带上了这段：

```toml
[[redirects]]
  from = "/api/*"
  to = "/.netlify/functions/api/:splat"
  status = 200
```

对号入座：

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 首页正常，只有 `/api/*` 404 | 站点是在补这条 redirect **之前**部署的 | `git push` 触发重新构建（或 CLI：`netlify deploy --build --prod`），redirect 只在重新部署后生效 |
| 首页正常，`/api/*` 404，且 `netlify.toml` 里确实有上面这段 | 当初用了**拖拽 `public/` 到 Netlify Drop**，那种方式不带函数 | 删掉那个站点，改走本教程的 Git 连接或 Netlify CLI |
| 连首页都 404 | Publish directory 填错（填成了仓库根，而 `index.html` 在 `public/` 里） | Site configuration → Build & deployment → Publish directory 改成 `public`，Trigger deploy |
| `/api` 有 JSON，`/api/health` 404 | redirect 规则被删了或写错 | 恢复上面那段，注意 `status = 200`（重写）而不是 `301/302` |

改完在浏览器验证这两条**都**返回 JSON：

```
https://<你的站>.netlify.app/api            ← 干净 URL 直接命中函数
https://<你的站>.netlify.app/api/health     ← 走 /api/* redirect
```

---

## 八、以后的日常更新（这才是 Git 路线的价值）

改完代码，三条命令，Netlify 自动重新部署：

```powershell
cd C:\Users\Administrator\Desktop\test\music-site
git add .
git commit -m "改了歌词辉光颜色"
git push
```

push 完打开 Netlify 的 **Deploys** 页，会看到一条新的 `Production deploy` 正在构建，约 30 秒后变绿。

其他常用操作：

```powershell
git status                       # 看改了什么
git diff                         # 看具体改了哪几行
git log --oneline                # 提交历史
git checkout -- public/app.js    # 放弃对某个文件的未提交修改
```

**回滚线上版本**：Netlify → Deploys → 找到历史那次部署 → **Publish deploy**，一秒切回去，不用动 Git。

**想让某次提交不触发构建**：Netlify 默认会跳过「没有文件变化」的推送；要彻底手动控制，可在 Site configuration → Build & deploy → Continuous deployment 里关掉自动构建，改成手动 **Trigger deploy**。

---

## 九、可选：用 GitHub Desktop（完全不想敲命令）

1. 下载 https://desktop.github.com/ ，用 GitHub 账号登录
2. **File → Add local repository** → 选 `C:\Users\Administrator\Desktop\test\music-site`
3. 左侧 **Publish repository** → 仓库名 `unknown-music` → 勾 Keep private（可选）→ Publish Repository
4. 以后每次改完：右上角 **Commit to main**（写句说明）→ **Push origin**
5. Netlify 那边和第八节完全一样连接仓库即可，push 后同样自动部署

GitHub Desktop 底层用的还是 Git，所以第三节的身份配置和第四节的认证仍然需要（Desktop 登录时会自动帮你配好凭据，通常不用手动弄）。

---

## 十、安全检查清单

- [ ] `git config --global user.email` 用的是 noreply 邮箱（不暴露真实邮箱）
- [ ] PAT 权限只给了 `unknown-music` 这一个仓库，且 Contents 只到 Read and write
- [ ] PAT 设了过期时间，且**没有**写进任何代码 / 配置文件 / commit 里
- [ ] `git status` 里没有 `node_modules/`、`data/visits.json`、`.env`
- [ ] 仓库里没有真实密钥：本项目本身不需要任何 secret，`/api/visits` 的 Netlify Blobs 由平台自动注入，不用配环境变量
- [ ] 万一 token 泄露：https://github.com/settings/tokens 立刻 Revoke，重新生成，再 `git credential-manager github logout`

---

## 十一、最短路径速查（都配好之后）

```powershell
cd C:\Users\Administrator\Desktop\test\music-site
git add . ; git commit -m "update" ; git push
```
