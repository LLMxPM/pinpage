# 宿主能力契约

内容页是不受信任页面。宿主按分级提供环境信息、只读目录和受控网络请求：页面不获得 Shell、窗口管理或任意文件系统权限，也不为此放宽工作台 CSP 与资源协议边界。本文约定内容页可调用的原生能力；智能体的 CLI 命令见 [CLI 手册](cli.md)。

## 接入与能力探测

只在需要宿主数据时接入，通过 `window.__TAURI_INTERNALS__.invoke(command, args)` 调用下文列出的命令。独立静态页无需引入 Tauri npm 包；普通浏览器没有宿主对象时显示明确的不可用状态，演示数据需标注。

```javascript
// 功能：提供独立页面的宿主环境探测入口。
/// 返回宿主信息；普通浏览器返回 null，原生调用失败交给调用方显示结构化错误。
export async function readHostInfo() {
  const host = window.__TAURI_INTERNALS__;
  if (!host || typeof host.invoke !== 'function') return null;
  return host.invoke('host_info');
}
```

先读取 `host_info.capabilities`，按能力名和契约版本探测后再使用；不根据应用版本猜测能力，不尝试其他应用命令。异步调用失败时处理消息码、保留当前可用内容，不把失败当成零值或空文件夹。

L1 提供文件列表和打开／定位操作，不读取文件正文。CLI 安装源码不会授予内容页访问源码目录的权限；来源更新后需要重新授权。用户主动选择数据文件、联网及缓存实现见 [页面制作指南](page-development.md#数据来源联网与持久状态)。

## 分级模型

| 级别        | 能力                                                         | 授权方式                       | 现状         |
| ----------- | ------------------------------------------------------------ | ------------------------------ | ------------ |
| L0 环境信息 | `host_info`、`system_stats`                                  | 默认可用，只读聚合             | 已提供       |
| L1 逐页授权 | `folder_roots`、`folder_pick`、`folder_revoke`、`folder_list`、`folder_recent`、`folder_open`、`folder_reveal` | 原生选择器逐页确认，根目录边界 | 已提供，只读 |
| L1 逐页授权 | `net_grants`、`net_request_grant`、`net_revoke`、`net_fetch` | 原生确认域名或局域网服务地址 | 已提供 |
| L2 更高权限 | 写入、删除、事件推送、通知、剪贴板等                         | 需另行设计授权与审计           | 暂不提供     |

- 所有命令先校验调用方是已登记的内容窗口（`ensure_content`），再校验授权与路径边界；不依赖前端隐藏按钮。
- `host_info.capabilities` 返回能力名到整数契约版本，如 `{ "folderRead": 3, "systemStats": 1, "netFetch": 2 }`。页面按所实现的契约版本探测能力。
- 错误统一为 `{ code, args?, detail? }`（camelCase）。`code` 是宿主消息码，页面可自行映射为提示；`detail` 只保留系统诊断原文。

## L0：宿主信息与系统采样

- `host_info` → `{ appVersion, platform, locale, capabilities }`。`platform` 为 `windows` / `macos` / `linux`，`locale` 是宿主已解析的有效语言。
- `system_stats` → 最近一次共享采样：`{ sampledAt, cpu: { usagePercent, cores }, memory: { totalBytes, usedBytes }, network: { rxBytesPerSec, txBytesPerSec }, disks: [{ label, totalBytes, usedBytes }], battery: { percent, charging } | null, uptimeSecs }`。
- 采样由宿主单线程约每秒刷新一次，所有页面读同一份缓存；页面数量不增加采样成本。应用启动初期缓存未就绪时以 `errors.statsUnavailable` 拒绝，页面应等待重试而非视为故障。
- 隐私边界：不含进程列表、主机名、用户名与 MAC 地址；磁盘 `label` 为挂载点（如 `C:\`）。台式机或查询失败时 `battery` 为 `null`。
- 页面轮询建议：可见时 1 秒、隐藏时放宽（参考示例用 5 秒），恢复可见立即补一次；只更新变化的文本。

## L1 文件夹只读访问

当前契约版本为 `folderRead: 3`。每页可授权最多 16 个根目录。宿主生成不透明的 `rootId`，用于切换根及保存文件引用。内容页的结果和错误只携带公开字段，物理路径保存在宿主配置中。版本 2 提供多根浏览，页面需要兼容该版本时可探测版本并隐藏最近文件入口。

- `folder_roots` → `{ roots: [{ rootId, rootLabel, status }] }`，按授权顺序返回。每个根独立探测，`status` 为 `"ok"` 或 `"missing"`。失效或在探测时限内无法确认的根标记为 `"missing"`，刷新可重新检查状态。
- `folder_pick { mode: "add" }` → 打开以内容窗口为父窗口的原生目录选择器。确认返回 `{ rootId, rootLabel }`，取消返回 `null`。选择已授权的规范路径时复用原 ID，并返回 `deduplicated: true`。父目录和子目录可以各自授权。
- `folder_pick { mode: "replace", rootId }` → 重新选择指定根的目录，保留其 ID 和顺序。确认返回 `{ rootId, rootLabel }`，取消返回 `null`。选择已被另一根授权的路径返回 `errors.folderRootDuplicate`。重新选择目录后，页面应刷新该根的列表和保存的文件引用。
- `folder_revoke { rootId }` → `{ removed: boolean }`。授权不存在时返回 `removed: false`。撤销提交后，该 ID 的路径操作返回 `errors.folderNoGrant`。
- `folder_list { rootId, path }` → `{ rootId, rootLabel, entries, truncated }`。`rootId` 必填，`path` 为以 `/` 分隔的根内相对路径，空串表示根。`entries` 为 `{ name, kind: "file" | "dir", sizeBytes, createdMs, modifiedMs, hidden }`，按名称排序，单次上限 2000 条，超限时 `truncated: true`。符号链接条目跳过。`createdMs` 从版本 3 提供；时间字段使用 Unix 毫秒，取不到时为 `null`。
- `folder_open { rootId, path }` 以系统默认程序打开指定根内的文件。`folder_reveal { rootId, path }` 在资源管理器中打开条目所在目录，若条目是目录则打开该目录。`rootId` 必填。
- 路径规则：不做百分号解码，文件名中的 `%` 按字面；拒绝反斜杠、冒号、空字节与上级分量；根与目标规范化后确认边界，符号链接与目录联接指向根外时拒绝。
- 授权随页面配置持久化。旧配置中的单根授权迁移为 ID `default`。更换页面来源时清除全部授权并作废旧文档发起的选择操作。授权不随页面包导出，导入后需重新选择。
- 目录操作的主要消息码包括 `folderNoGrant`（当前页无该根授权）、`folderRootMissing`（根失效）、`folderOutside`（越界或非法字符）、`folderNotFound`（目标缺失）、`folderReadFailed`、`folderOpenFailed` 和 `folderPathInvalid`。选择器另外返回 `folderPickInvalid`（模式与参数不匹配）、`folderRootLimit`（达到上限）或 `folderRootDuplicate`（换绑到已授权目录）。

### 最近创建或修改的文件

`folder_recent { rootIds, sinceMs, limit? }` 在 `folderRead: 3` 可用。传入 1～16 个当前页已授权的 ID，重复 ID 只按首次出现的位置查询。`sinceMs` 是包含边界的非负 Unix 毫秒。`limit` 默认为 100，可指定 1～200。ID 数量或返回条数超限时返回 `errors.folderRecentInvalid`。任一 ID 未授权，或任一授权在扫描期间被撤销或换绑，整个调用返回 `errors.folderNoGrant`。

返回 `{ entries, roots, truncated }`：

- `entries` 中每项为 `{ rootId, path, createdMs, modifiedMs }`，仅包含普通文件。创建或修改时间至少有一项达到 `sinceMs`；按两者中较新的时间倒序排列，同一时间按根 ID、相对路径排序。时间取不到时为 `null`。分别授权父目录和子目录时，同一文件可按不同根 ID 返回。
- `roots` 中每项为 `{ rootId, status }`，按请求中 ID 首次出现的顺序返回。`complete` 表示该根已扫完，`depthLimit` 表示有子目录超出深度，`entryLimit` 表示超出访问上限，`timeout` 表示在时限内未扫完，`busy` 表示没有可用的扫描名额，`missing` 表示无法确认原授权根仍可用，`readFailed` 表示部分目录或条目读取失败。预算耗尽或读取失败时仍可返回已收集的匹配。
- `truncated` 表示已找到的匹配超过 `limit`。通过 `roots` 判断哪些根未扫完；列表为空时也应检查扫描状态。

单次查询共用 2 秒扫描时限。每根最多处理 5000 个目录条目，最多扫描 3 层（根的直接子项计为第 1 层）。扫描限定在各自的授权根内，跳过符号链接、Windows 重解析点（含目录联接）和无法表示为 IPC 相对路径的条目。已有文件系统调用阻塞时，最多 16 个后台扫描仍占用名额。

页面可在窗口打开、切回前台或手动刷新时查询。创建时间表示文件系统记录的创建时间；要识别移入目录的旧文件，应对比覆盖范围一致且完整的目录快照。

## L1 宿主网络请求

导入页在文档加载完成后通过 `host_info.capabilities.netFetch >= 1` 探测域名授权，局域网授权要求版本 2。适用于无 CORS 的公开接口；浏览器直接 HTTPS 出站继续遵循网页 CSP 与 CORS。授权不共享给远程 URL 页面。工作台的「页面设置 → 内容」可查看、添加与撤销网络授权。浏览器和宿主都可能发送目录信息，文件夹授权与网络授权的先后顺序不改变此风险。

| 命令 | 契约 |
| --- | --- |
| `net_grants` | 返回 `{ grants: [{ grantId, hostPattern }] }`。 |
| `net_request_grant { hostPattern }` | 原生确认后返回授权，取消返回 `null`。重复申请返回原记录，每页最多 32 项。精确域名或 `*.example.com`，后者仅含子域。公共后缀和共享租户后缀不可整体授权。版本 2 也接受带协议、私有 IP 字面量和显式端口的服务地址，如 `http://192.168.1.20:8080`。 |
| `net_revoke { grantId }` | 返回 `{ removed }`。撤销终止本页在途传输，已发出的请求无法收回。 |
| `net_fetch { request: { url, method?, headers?, bodyText?, responseType? } }` | 返回 `{ status, headers, finalUrl, bodyText? , bodyBase64? }`。默认 GET 和 UTF-8 文本（无效字节替换）；二进制选 `responseType: "base64"`。两种正文字段互斥。HTTP 4xx／5xx 也返回状态和响应体。 |

公网域名仅允许 HTTPS 443。Windows 默认跟随当前用户的系统代理，可在工作台「设置 → 通用」关闭。每跳先核对页面授权，再由 Windows 为该 URL 选择路由。使用 HTTP(S) 代理时，PinPage 把原域名交给代理连接，并校验目标站点的 TLS 证书。FlClash 开启系统代理即可兼容 Fake IP。系统要求直连、关闭选项或在其他平台运行时，PinPage 自行解析并固定同次校验通过的公网 IP。仅开 TUN 且 DNS 返回 Fake IP 时，直连仍返回 errors.netSsrfBlocked。

局域网授权只接受 IPv4 私网或 IPv6 ULA 地址，如 http://192.168.1.20:8080 或 https://[fd00::20]:8443。协议、地址和有效端口必须全部匹配，可访问该服务下的各路径。局域网请求始终直连，HTTP 为明文。回环、链路本地、Fake IP、公网 IP 字面量均不可授权。局域网重定向只允许同源；公网请求不能重定向进入局域网。

两类目标共用 GET、HEAD、POST、15 秒总时限和 2 MiB 流式响应上限。请求头限 Accept、Content-Type、Authorization、X-Api-Key，合计 16 KiB。仅 POST 可带正文（256 KiB）。仅返回 Content-Type、Cache-Control、ETag、Last-Modified、Retry-After 响应头。宿主使用 identity 编码，无 Cookie 或页面登录态。GET／HEAD 最多重定向五次，每跳重新授权，跨源清除全部调用者请求头。POST 禁止重定向。

每页并发 2、每分钟 30 次，进程并发 8；DNS、重定向、读取合计 15 秒。来源替换清空授权；导航、关闭或撤销会取消在途请求。页面提供的密钥对页面脚本可见，宿主不托管或记录它。若页面自行写入 Web 存储，带数据导出时可能随包携带。

错误码带 `errors.` 前缀：`netNoGrant`、`netHostBlocked`、`netSsrfBlocked`、`netInvalidRequest`、`netRedirectBlocked`、`netRateLimited`、`netTimeout`、`netProxyUnavailable`、`netBodyTooLarge`、`netGrantLimit`、`netRequestFailed`。文档已失效时也可返回 `errors.windowNotAuthorized`。响应中的 finalUrl 可能含查询参数，请避免写入日志。

## 内容页出站 CSP

资源协议为内容页响应追加独立 CSP（收紧而非放宽）：`default-src 'self'`；`script-src 'self'`；`style-src 'self' 'unsafe-inline'`；`img-src 'self' data:`；`connect-src 'self' ipc: http://ipc.localhost https:`；`object-src 'none'`；`base-uri 'self'`；`frame-src 'none'`。数据恢复引导页加载宿主保留的同源脚本，也遵守相同策略。

对页面作者的含义：脚本与模块必须同源随包提供，不能引用 CDN 脚本或内联 `<script>`；样式可内联；`fetch` 允许同源与 HTTPS 出站；不能嵌入 iframe 或加载 http 明文资源。管理界面 CSP 不受影响。

## 联调与降级

浏览器预览只检查不可用／演示状态及布局。原生选择器、取消授权、根目录失效、越界拒绝、真实采样和 CSP 响应头需要在 PinPage 中验证；使用 [CLI 诊断与截图](cli.md#诊断与真实桌面截图)记录结果。页面目录、透明、滚动和尺寸适配统一见 [页面制作指南](page-development.md)。
