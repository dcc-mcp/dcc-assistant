# DCC Buddy 宿主接入核对

2026-12-12 · 离线源代码、静态发布包、内存传输和 React 服务端渲染

## 两条实际调用路径

| 入口 | 当前能证实的行为 | 仍由接入方持有 |
| --- | --- | --- |
| Maya、Houdini、3ds Max、Blender、Unreal 5 | 本地 `dcc-assistant-host/src/dcc_assistant_host/web_bridge.py` 在已校验页面中加载 `host.js`，调用 `mountHostAssistant(root, instanceId, {read, dispatch}, {surface})`。这版网页提供同名导出，绑定到当前实例。 | SDK 的 `bundle.py` 和安装包仍需按审阅流程更新 ZIP 及解包文件摘要。宿主尚未通过该引导传入实时调色板、物理字号或回焦回调。 |
| Unreal 4.18 | `unreal-assistant/legacy/ue418/assistant-entry.js` 使用同名入口，明确指定 `unreal`。 | 独立原生插件和发行包仍由 Unreal 侧验证。 |
| Desktop 的 DCC 面板 | `resolveWorkbenchHost` 解析显式嵌入来源，`useDockTheme` 读取同 ID 的外观。主工作台和输入框使用本地同步的共享文件。 | 观察到外观接收器，未在所查引导中找到完整的原生发布链。当前 `submitAction` 不交还原生焦点。Desktop 需要同步共享代码并显式接入新策略。 |
| 静态入口与 Web 预览 | 无绑定时保持断开。只有显式客户端或通过已校验的原生引导才会建立会话。 | 解压 ZIP 或显示产品标识本身并不证明服务可用。 |
| Personal Workbench | 以 `currentSurface` 为入口，缺省时使用已绑定的 `host.id`。不匹配的外观覆盖、上下文值和按键偏好会被忽略。 | 输入框、原生遮挡和焦点由消费方负责。只需转录内容时传 `header={null}`。 |

## 能力边界

- 62 份档案覆盖设计目录与 Desktop 目录的并集。本地 Python SDK 的 `SUPPORTED_HOSTS` 仅列出前述五项。测试遍历 62 种模拟绑定，不能据此声称 62 个原生插件都已接通。
- 现有 Qt 适配器已按 `logicalDpiX` 处理窗口尺寸。网页始终使用逻辑像素。只有宿主明确传入物理字号和 DPI 才进行一次换算。原生尺寸和控件由宿主负责。
- `desktop.py` 的 `_pending_turn` 仅累积匹配运行的 `prompt.delta`。现有适配器可显示思考和回复，无法从缺失的事件判断工具正在执行。工具动作只读取当前运行的结构化 `pending.publicDetails`。取消、重试、授权和结束时由宿主及时更新或撤销这些记录。
- 头像按宿主授权的自定义头像、明确选择、精确身份和宿主默认形象依次确定。专业方向只作显示建议。向宿主发送的 ID 和角色不随头像变化。
- 内存测试覆盖双入口挂载、延迟响应、权限撤销、独立调用 ID、身份冲突、回焦能力、输入法和快捷键。未启动应用，未观测真实窗口，未验证系统剪贴板、手写笔、DPI 切屏和实际 DCC 工具执行。

## 交付复验

网页提供 [宿主接口](embedded-hosts.md) 和 [来源登记](host-sources.md)。Desktop 从审阅后的本地 Assistant 工作副本同步 `src/conversation`，随后执行自身的 `--check`。Desktop 的主题适配器还需使用 `hostSubmitMode(policy, requested)`，并在调用 `hostComposerKey` 时传入规范宿主 ID。仅同步源文件不会新增原生能力。

SDK 侧在审阅新发行物之前应继续拒绝不同摘要的包。保持原有校验与授权机制，禁止使用未审核的网页替换已固定资源。

## 原生 SDK 的 ZIP 固定位置

本地 SDK 当前固定 `dcc-assistant-web-0.1.0.zip`，SHA-256 为 `11b3018e1251218a355ab3ef6ded7e3ac9701762fc336c629fa2af58ee6892f2`。同名候选包需要独立复核，不能仅按版本号替换。

| 仓库 | 文件 | 接收新包时的变更 |
| --- | --- | --- |
| dcc-assistant-host | `src/dcc_assistant_host/bundle.py` | 一起更新 `PIN` 和 `_ASSETS` 全部文件名及摘要。校验器要求文件集合完全匹配。 |
| dcc-assistant-host | `integration-lock.json` | `web.revision` 当前为 `4ffb0219b993012e86cd180c9955167a1ae3ffde`。固定审阅后的源码提交和对应的 `web.sha256`。 |
| dcc-assistant-host | `README.md`、`docs/build.md` | 更新旧校验值。若更改版本，另核对 `docs/installer.md` 的文件名示例。 |
| unreal-assistant | `src/unreal_assistant/_assets.py`、`scripts/stage_ue418_assistant.py` | UE5 的 `_PACKAGE_LIMIT` 和 UE4.18 的 `MAX_ARCHIVE` 都只接受至多 8 MiB 的 ZIP，当前图集包超限。评审压缩包上限和内存预算，保留解压大小、文件数和 SHA 校验。同步核对 `tests/python/test_unreal_assistant.py`、`tests/ue418_assistant_test.py`。 |
| unreal-assistant | `legacy/ue418/README.md` | 更新旧摘要。UE5 的 `src/unreal_assistant/_dock.py` 默认读取 SDK 的 `PIN`。 |
| blender-assistant | `docs/offline-blender.md` | 更新夹具说明中的旧摘要，另核对操作方独立维护的 `blender-distribution-v1.py` 的 `WEB_PIN`。 |

`dcc-assistant-host/tools/build_workspace.py` 检查锁文件和 SDK 摘要一致。
`tools/stage_web.py` 验证 ZIP 后产生 `_web/.release-sha256`。
`tools/build_kit.py` 再核对展开文件和 SDK wheel 中的代码，并为 Unreal 额外携带原 ZIP。
应重建 wheel 和套件，避免手动改写已安装的标记。

Maya、Houdini、3ds Max 和 Blender 的面板共用 SDK 校验过的入口。
五个仓库 `maya-assistant`、`houdini-assistant`、`3dsmax-assistant`、`blender-assistant`、`unreal-assistant`
的 `pyproject.toml` 均固定 `dcc-assistant-host==0.1.0`。
若 SDK 包版本变化，需要同时更新这些依赖、Blender 的 `tests/test_distribution.py`、Unreal 的
`tests/python/test_package.py` 及 SDK 集成锁中对应宿主的源码版本。
