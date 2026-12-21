# 验证

在 README 指定的宿主提交上构建，运行 npm run typecheck、npm test 和 npm pack。
真实联调按 README 在独立版本目录运行 scripts/smoke.mjs，分别记录 doctor、浏览器、
Adapter 及资源清理结果。不要将文件检查视为连接成功。
涉及交接时区分模拟测试与真实用户交还控制。不要在 CI 使用个人 Profile。
