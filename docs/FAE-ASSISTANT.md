# APEX 桌面工作台 · FAE 助手

在仓库根目录运行 `npm run desk`。首次检出请先分别运行 `npm --prefix apps/workbench ci` 和 `npm --prefix apps/desktop ci`。首次启动可能需要下载 Electron。桌面资料库直接读写本机 SQLite，无需 Docker 或本地模型。网页三维档案与桌面资料库目前独立。

1. 打开左侧「FAE 助手」→「接口设置」。填入服务商提供的 HTTPS 基础地址（例如 https://服务商域名/v1）、模型 ID 和 API Key。程序追加 /chat/completions。服务必须兼容非流式 Chat Completions。切换地址需重新填密钥。本机兼容接口支持 localhost、127.0.0.1 和 IPv6 回环地址，可留空密钥。
2. 打开「长期记忆」，输入工作偏好或已确认事实，点击确认保存。可编辑或删除。记忆保存在当前桌面资料库 library.db 的 assistant_memory 表，内容为明文。密钥单独由 Electron safeStorage 加密后存入 assistant_config 表。更换电脑后应重新配置密钥。
3. 在资料库选中文档，打开助手，点「附上所选正文」。无提取结果时按钮禁用。摘录包含标题和最多前 12000 个正文字符，可删改。点击「文档归类」「拜访纪要」「试验对比」或「技术宣导」插入提示词。归档建议仅作为回复，尚不改写原档案。
4. 展开「本次附带」勾选最多 10 条记忆。点击发送，当前服务会收到固定 FAE 提示词、当前问题、所选记忆、摘录、最近三轮问答（每条最多 12000 字符）。不会上传原文件。记忆和摘录在成功后取消选择，回复仍可能包含其内容。切换客户前点「新对话」。关闭助手窗口不清空对话，退出应用后会话消失。
5. 点击「编辑并记忆」可将对话中的一条内容转为草稿，审阅后保存。涉及试验时建议注明日期、来源、条件、规格和批次，区分实测与推断。

验证命令为 `npm --prefix apps/desktop run build`、`npm --prefix apps/workbench run build` 和 `node --test apps/desktop/scripts/assistant.test.cjs`。测试使用内存 SQLite 和模拟请求，不访问真实模型。
