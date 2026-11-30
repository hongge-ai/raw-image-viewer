# 发布指南

发布只由**标签**触发：推一个 `v*` 标签，`.github/workflows/publish.yml` 会构建、打包、建 GitHub Release，再发到 VS Code Marketplace。

## 版本规则

版本号三段 `主.次.补`，每次发布只动补丁位，**满十不进位到两位数，而是进位到前一位**：

```
0.1.0 → 0.1.1 → 0.1.2 → … → 0.1.9 → 0.2.0 → … → 0.9.9 → 1.0.0
```

这样 `0.1.9` 后面是 `0.2.0` 而不是 `0.1.10`，任何一段都不会出现两位数字。
规则由 `tools/release.test.mjs` 保证，`npm test` 会跑。

## 发布一次

```bash
npm run release          # 计算下一个版本，改 package.json、提交、打标签
npm run release:push     # 同上，并推 main 与标签，触发流水线
```

脚本会：

1. 读取当前版本，按上面的规则算出下一个
2. 写入 `package.json`
3. 提交 `Bump version to <版本>`
4. 打标签 `v<版本>`
5. （`--push` 时）推送 `main` 与标签

推送后流水线约 30 秒完成，日志里出现 `Published YoungHong1992.raw-image-viewer vX.Y.Z.` 即为成功。

## 需要配置的凭据

仓库 Secrets 里的 `VSCE_PAT`：一个 Azure DevOps 的 Personal Access Token，scope 勾 **Marketplace → Manage**，Organization 选 **All accessible organizations**。

- 仓库级 Secret：`gh secret set VSCE_PAT`（推荐）
- 环境级 Secret 只在工作流声明了 `environment:` 时可见，本项目没有声明

## 注意

- **`publisher` 不能改**。`YoungHong1992` 是 Marketplace 上的身份，改了等于新开一个扩展，现有用户收不到更新。
- **`displayName` 全局唯一**。改名会报 `This extension display name is taken`；当前用 `RawImageViewer`。
- 版本一旦发布不能重发同一个版本号。需要重来时把标签移到新提交并重新推送（发布前用，发布后只能升版本）。
- 只推 `main` 不会发布，`ci.yml` 只跑测试。
