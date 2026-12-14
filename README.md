# 文物修复现场记录

修复师用手机离线记录文物病害、工序与材料，联网后仍可核对本机留存的修复日志。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5293/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 文物档案 | `object` | 文物 | 文物编号、文物名称、年代 |
| 病害登记 | `damage` | 病害 | 病害编号、文物编号、病害类型 |
| 修复方案 | `scheme` | 修复方案 | 方案编号、文物编号、方案要点 |
| 工序记录 | `step` | 工序 | 工序编号、文物编号、工序名称 |
| 材料使用 | `material` | 材料使用 | 使用编号、工序编号、材料名称 |
| 影像采集 | `photo` | 影像 | 影像编号、文物编号、拍摄部位 |
| 环境记录 | `microenv` | 环境记录 | 记录编号、展厅名称、温度值 |
| 位置记录 | `position` | 位置 | 位置编号、文物编号、库房名称 |
| 借展登记 | `borrow` | 借展单 | 借展单号、文物编号、借展单位 |
| 专家复核 | `review` | 复核单 | 复核单号、文物编号、复核意见 |
| 离线草稿 | `draft` | 草稿 | 草稿编号、草稿类型、保存时间 |
| 交接班 | `shift` | 交接单 | 交接单号、班次名称、交班人 |
| 异常上报 | `incident` | 异常单 | 异常单号、文物编号、异常类型 |
| 工具清单 | `tool` | 工具 | 工具编号、工具名称、数量 |
| 导出记录 | `exportlog` | 导出记录 | 导出编号、导出范围、导出时间 |
| 修复小结 | `summary` | 小结 | 小结编号、文物编号、小结内容 |
| 现场笔记 | `note` | 笔记 | 笔记编号、文物编号、笔记内容 |
| 定位记录 | `tag` | 定位 | 定位编号、文物编号、经度 |
| 审计记录 | `audit` | 审计记录 | 审计编号、操作对象、操作类型 |
| 修复人员 | `member` | 人员 | 人员编号、姓名、专业方向 |

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `heritage-restore-note:entries` 这一项，或调用 `resetModule(模块)`。

## 工作台使用

移动入口 /desk/index.html。使用 HTTPS 或 localhost 首次在线打开。草稿存于 localStorage，确认的日志存于 IndexedDB。支持定位、离线重开及 JSON 导出，数据按设备及站点保留。
