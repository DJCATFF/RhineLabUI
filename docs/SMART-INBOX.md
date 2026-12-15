# 智能收件箱 · 桌面工作台

先在根目录执行 npm --prefix apps/desktop ci 和 npm --prefix apps/workbench ci 安装锁定依赖，用 npm run desk 启动。打开「智能收件箱」，在「设置接口」中配置兼容 Chat Completions 的服务，详见 [FAE 助手](FAE-ASSISTANT.md)。

把文件拖入收件箱上方虚线区域，或点击「选择文件」。页面标明目标服务和模型。每批最多 30 份，单份上限 100 MiB。自动保存原件并按内容去重。重复文件不会自动重发。普通文件夹导入仍仅在本机提取，选中收件箱里的已有文件可点「分析选中资料」。

- 支持有文字的 PDF、TXT、Markdown、CSV、DOCX、XLSX、PPTX。扫描件与图片尚无 OCR，旧版二进制 Office 文件需先转为新版格式。Excel 保留单元格坐标和值，公式只读已缓存的结果，不执行计算、不套用日期和数字显示格式。Word 只读主文档，PPT 只读幻灯片正文。图表、嵌入图片和批注不保证提取。
- 桌面进程从本地正文取前 12,000 字符发送至当前服务，不附加原文件、路径、助手记忆或对话。正文自身可能包含客户或内部材料信息。若不希望发送，使用普通文件夹导入。服务未设置时不能自动分析。每份新文件单独请求，切换服务后队列不自动转发给新地址。
- 详情显示摘要、分类、客户、产品规格和试验信息。客户、规格和试验字段仅保留能在分析片段中连续匹配的原文，无法证明角色或工程结论正确。摘要及分类仍需人工核对。没有识别到的字段留空，不创建客户、试验或长期记忆。分类与 AI 标签可从左栏筛选，不覆盖已有人工标签。
- 原件与结果保存在桌面资料库。失败或退出时未完成的任务可选中后重试，重启不自动重发。网页端与桌面库分开。

构建后使用 node --test apps/desktop/scripts/office.test.cjs apps/desktop/scripts/assistant.test.cjs 验证。设置 PLAYWRIGHT_MODULE 指向本机 Playwright 后运行 node apps/desktop/scripts/inbox-smoke.cjs，使用临时目录、合成文件及本机模拟 API。
