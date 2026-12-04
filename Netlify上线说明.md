# 古人同题 Netlify 上线说明

## 选择入口

使用 Netlify 创建项目页的「导入 Git 存储库」→「GitHub」。将交付压缩包解开，把里面的文件上传到自己的 GitHub 仓库，确保仓库根目录能直接看到 `netlify.toml` 和 `package.json`。导入仓库的生产分支即可。项目已配置构建命令 `npm run build`、成品目录 `dist`、访问码 API 和 PostgreSQL 迁移。 [Netlify Functions 部署指南](https://docs.netlify.com/build/functions/get-started/)

Netlify Database 使用 Postgres，仅在 Credit-based 计划上提供。数据库使用计算和带宽额度。创建项目之前，请在自己的 Netlify 账号核对可用计划和额度。项目依赖 `@netlify/database`，Netlify 在部署时可自动配置数据库并应用迁移。 [Netlify Database](https://docs.netlify.com/build/data-and-storage/netlify-database/) · [数据库设置](https://docs.netlify.com/build/data-and-storage/netlify-database/getting-started/)

## 填写生产环境变量

在 Netlify 项目的 **Project configuration → Environment variables** 添加以下变量，在生产环境的 Functions 中可用。可先通过项目概览确定 Netlify 分配的正式域名，再填写 `GUREN_ORIGIN`。保存变量后重新部署。 [Netlify 环境变量](https://docs.netlify.com/build/environment-variables/overview/)

| 名称 | 值 |
| --- | --- |
| `GUREN_ORIGIN` | 正式站点的 HTTPS 地址，例如 `https://your-site.netlify.app`，填首页的协议和主机名 |
| `GUREN_ADMIN_PASSWORD` | 由你设置的后台密码，8–128 个字符 |
| `GUREN_STORE_SECRET` | 随机生成的 64 位十六进制字符串 |

在本机终端运行下面的命令生成 `GUREN_STORE_SECRET`。把输出保存在账号的秘密变量里。已发码后保留同一个密钥，已签发的码和会话使用它校验。后台密码也直接填入 Netlify 的秘密变量。

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

本地 SQLite 预览库、后台密码和访问码独立于 Netlify 生产数据库。线上首次部署后，从线上后台新发码。如果已经有顾客持有本地发出的码，先安排历史数据迁移。

进行验收时打开项目概览里的正式网址。访问码 API 校验 `GUREN_ORIGIN`，绑定自定义域名时把这个变量一起更新并重新部署。

## 发出第一个测试码

1. 打开正式域名下的 `/admin/`，使用你刚设置的后台密码登录。
2. 生成一个测试访问码，点「复制交付信息」。核对文案里的链接是正式站点首页。
3. 在手机用流量打开买家链接，输入测试码，走完作答、回看和 PNG 保存流程。
4. 确认小红书实际交付入口可以发送并打开这个 HTTPS 地址，再对客户交付。 [第三里程碑真机步骤](验收/第三里程碑.md)

本地已用独立 PostgreSQL 测试库验证数据库迁移、Netlify 函数入口、发码与会话撤销、24 题续答回看和两种 PNG 下载。生产站点仍需在 Netlify 账号内完成首次部署。
