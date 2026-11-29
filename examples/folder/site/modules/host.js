/**
 * 文件功能：封装 PinPage L1 多根目录只读文件夹接口（folderRead: 3），并在普通浏览器提供只读演示数据。
 * 说明：
 * 1. 对齐宿主 folderRead: 3 契约：支持 folder_roots、folder_pick({ mode })、folder_revoke、folder_list（含 createdMs）、folder_recent、folder_open/reveal。
 * 2. 不透明 rootId 仅用于接口定位，物理路径严格留在宿主端；所有路径输入强制校验防越界。
 * 3. 不再兼容旧版单根或无 folder_recent 的宿主版本；版本不足时显式提示升级。
 */

const DEMO_NOW = Date.now();
const HOUR = 3600_000;
const DAY = 24 * HOUR;

const INITIAL_DEMO_ROOTS = [
  {
    rootId: 'demo_work',
    rootLabel: '工作项目',
    status: 'ok',
    tree: {
      '': [
        {
          name: '01_项目交付',
          kind: 'dir',
          sizeBytes: 0,
          createdMs: DEMO_NOW - 15 * DAY,
          modifiedMs: DEMO_NOW - 1 * HOUR,
          hidden: false,
        },
        {
          name: '02_设计素材',
          kind: 'dir',
          sizeBytes: 0,
          createdMs: DEMO_NOW - 20 * DAY,
          modifiedMs: DEMO_NOW - 1 * DAY,
          hidden: false,
        },
        {
          name: 'node_modules',
          kind: 'dir',
          sizeBytes: 0,
          createdMs: DEMO_NOW - 30 * DAY,
          modifiedMs: DEMO_NOW - 2 * DAY,
          hidden: false,
        },
        {
          name: '.git',
          kind: 'dir',
          sizeBytes: 0,
          createdMs: DEMO_NOW - 30 * DAY,
          modifiedMs: DEMO_NOW - 5 * DAY,
          hidden: true,
        },
        {
          name: '需求评审纪要.md',
          kind: 'file',
          sizeBytes: 14820,
          createdMs: DEMO_NOW - 30 * 60_000,
          modifiedMs: DEMO_NOW - 30 * 60_000,
          hidden: false,
        },
        {
          name: 'Q4排期与交付表.xlsx',
          kind: 'file',
          sizeBytes: 192400,
          createdMs: DEMO_NOW - 22 * DAY,
          modifiedMs: DEMO_NOW - 4 * HOUR,
          hidden: false,
        },
      ],
      '01_项目交付': [
        {
          name: '接口文档',
          kind: 'dir',
          sizeBytes: 0,
          createdMs: DEMO_NOW - 12 * DAY,
          modifiedMs: DEMO_NOW - 2 * HOUR,
          hidden: false,
        },
        {
          name: '版本说明_v3.0.pdf',
          kind: 'file',
          sizeBytes: 642000,
          createdMs: DEMO_NOW - 5 * HOUR,
          modifiedMs: DEMO_NOW - 5 * HOUR,
          hidden: false,
        },
      ],
      '01_项目交付/接口文档': [
        {
          name: 'folder-read-v3.md',
          kind: 'file',
          sizeBytes: 9120,
          createdMs: DEMO_NOW - 18 * DAY,
          modifiedMs: DEMO_NOW - 20 * 60_000,
          hidden: false,
        },
      ],
      '02_设计素材': [
        {
          name: '磨砂主题规范.png',
          kind: 'file',
          sizeBytes: 2150400,
          createdMs: DEMO_NOW - 2 * DAY,
          modifiedMs: DEMO_NOW - 2 * DAY,
          hidden: false,
        },
      ],
    },
  },
  {
    rootId: 'demo_downloads',
    rootLabel: '下载收件箱',
    status: 'ok',
    tree: {
      '': [
        {
          name: '安装包',
          kind: 'dir',
          sizeBytes: 0,
          createdMs: DEMO_NOW - 10 * DAY,
          modifiedMs: DEMO_NOW - 1 * DAY,
          hidden: false,
        },
        {
          name: '桌面截图_20261128.png',
          kind: 'file',
          sizeBytes: 1120400,
          createdMs: DEMO_NOW - 15 * 60_000,
          modifiedMs: DEMO_NOW - 15 * 60_000,
          hidden: false,
        },
        {
          name: '工具配置备份.json',
          kind: 'file',
          sizeBytes: 3420,
          createdMs: DEMO_NOW - 12 * DAY,
          modifiedMs: DEMO_NOW - 12 * HOUR,
          hidden: false,
        },
      ],
      安装包: [
        {
          name: 'pinpage-setup.exe',
          kind: 'file',
          sizeBytes: 19512832,
          createdMs: DEMO_NOW - 2 * HOUR,
          modifiedMs: DEMO_NOW - 2 * HOUR,
          hidden: false,
        },
      ],
    },
  },
];

const EXTRA_DEMO_ROOT = {
  rootId: 'demo_docs',
  rootLabel: '常用文档库',
  status: 'ok',
  tree: {
    '': [
      {
        name: '周报模板.docx',
        kind: 'file',
        sizeBytes: 42100,
        createdMs: DEMO_NOW - 40 * DAY,
        modifiedMs: DEMO_NOW - 1 * DAY,
        hidden: false,
      },
      {
        name: '年度规划.pptx',
        kind: 'file',
        sizeBytes: 3250000,
        createdMs: DEMO_NOW - 6 * DAY,
        modifiedMs: DEMO_NOW - 6 * DAY,
        hidden: false,
      },
    ],
  },
};

/**
 * 校验并规范化根内相对路径。
 * 输入：相对路径字符串。
 * 输出：规范化后的 `/` 分隔路径（根目录返回 `""`）。
 * 约束：发现反斜杠、冒号、空字节或 `..` 分量时抛出标准化错误。
 */
export function normalizeRelPath(rawPath) {
  if (rawPath == null) return '';
  const str = String(rawPath);
  if (str.includes('\\') || str.includes(':') || str.includes('\0')) {
    throw createHostError('folderPathInvalid', '路径包含非法字符');
  }
  const parts = str.split('/').filter((segment) => segment.length > 0);
  for (const part of parts) {
    if (part === '.' || part === '..') {
      throw createHostError('folderPathInvalid', '路径不能包含相对跳级分量');
    }
  }
  return parts.join('/');
}

/**
 * 构造带有机器错误码和中文提示的标准 Error 实例。
 * 输入：`code`、`message`、`detail`。
 * 输出：Error 对象。
 */
export function createHostError(code, message, detail = '') {
  const err = new Error(message);
  err.code = code;
  err.detail = detail;
  return err;
}

/**
 * 将宿主错误码映射为面向用户的清晰中文提示。
 * 输入：原始错误对象。
 * 输出：标准化后的 Error 实例。
 */
export function mapHostError(error) {
  const rawCode =
    (error && typeof error === 'object' && typeof error.code === 'string' && error.code) || '';
  const detail =
    (error && typeof error === 'object' && typeof error.detail === 'string' && error.detail) ||
    (error instanceof Error ? error.message : String(error || ''));

  const normalizedCode = rawCode.replace(/^errors\./, '');
  const codeMessages = {
    folderNoGrant: '该目录授权已不存在或尚未授权本地文件夹。',
    folderRootMissing: '该授权文件夹已移动、重命名或磁盘暂不可用，请重新选择位置或移除。',
    folderOutside: '访问路径超出授权根目录边界，已拦截读取。',
    folderNotFound: '目标文件或子目录已不存在，可能已被移动或删除。',
    folderReadFailed: '读取目录内容失败，请检查系统权限后重试。',
    folderOpenFailed: '无法使用系统默认程序打开该文件。',
    folderPathInvalid: '路径格式不合法，已拒绝请求。',
    folderPickInvalid: '目录选择器参数无效，请重试。',
    folderRootLimit: '当前页面最多支持固定 16 个授权目录，请先移除不常用的目录。',
    folderRootDuplicate: '选择的目录已在本页面另一条授权中存在，无法重复换绑。',
    folderRecentInvalid: '最近变更查询参数无效或数量超出限制。',
  };

  if (normalizedCode && codeMessages[normalizedCode]) {
    return createHostError(normalizedCode, codeMessages[normalizedCode], detail);
  }
  if (rawCode) {
    return createHostError(rawCode, detail || `宿主操作失败 (${rawCode})`, detail);
  }
  return createHostError('hostCallFailed', detail || '宿主调用失败，请稍后重试。', detail);
}

/**
 * 获取当前窗口的 PinPage IPC 桥接对象。
 * 输出：具备 `invoke` 方法的宿主对象，普通浏览器返回 `null`。
 */
function getTauriBridge() {
  if (typeof window === 'undefined') return null;
  const host = window.__TAURI_INTERNALS__;
  if (!host || typeof host.invoke !== 'function') return null;
  return host;
}

/**
 * 探测宿主环境与 `folderRead` 契约版本（要求 >= 3）。
 * 输出：`{ available, demoMode, appVersion, platform, locale, folderReadVersion }`。
 */
export async function probeHostCapabilities() {
  const bridge = getTauriBridge();
  if (!bridge) {
    return {
      available: false,
      demoMode: true,
      appVersion: 'preview',
      platform: 'browser',
      locale: 'zh-CN',
      folderReadVersion: 0,
    };
  }
  try {
    const info = await bridge.invoke('host_info');
    const caps = (info && info.capabilities) || {};
    const folderReadVersion = Number(caps.folderRead || 0);
    return {
      available: folderReadVersion >= 3,
      demoMode: false,
      appVersion: String(info?.appVersion || ''),
      platform: String(info?.platform || 'windows'),
      locale: String(info?.locale || 'zh-CN'),
      folderReadVersion,
    };
  } catch (err) {
    throw mapHostError(err);
  }
}

/**
 * 在浏览器演示模式下模拟 `folder_recent`（深度最多 3 层，匹配创建或修改时间）。
 */
function collectDemoRecentFiles(demoStore, rootIds, sinceMs, limit) {
  const matches = [];
  const rootStatuses = [];

  for (const rootId of rootIds) {
    const root = demoStore.get(rootId);
    if (!root || root.status === 'missing') {
      rootStatuses.push({ rootId, status: 'missing' });
      continue;
    }

    const queue = [{ path: '', depth: 1 }];
    let depthHit = false;

    while (queue.length > 0) {
      const current = queue.shift();
      const rows = root.tree[current.path] || [];
      for (const entry of rows) {
        const relPath = current.path ? `${current.path}/${entry.name}` : entry.name;
        if (entry.kind === 'dir') {
          if (current.depth < 3) {
            queue.push({ path: relPath, depth: current.depth + 1 });
          } else {
            depthHit = true;
          }
          continue;
        }
        const createdMs = entry.createdMs ?? null;
        const modifiedMs = entry.modifiedMs ?? null;
        const hit =
          (createdMs !== null && createdMs >= sinceMs) ||
          (modifiedMs !== null && modifiedMs >= sinceMs);
        if (hit) {
          matches.push({ rootId, path: relPath, createdMs, modifiedMs });
        }
      }
    }

    rootStatuses.push({ rootId, status: depthHit ? 'depthLimit' : 'complete' });
  }

  matches.sort((a, b) => {
    const aTime = Math.max(a.createdMs || 0, a.modifiedMs || 0);
    const bTime = Math.max(b.createdMs || 0, b.modifiedMs || 0);
    if (bTime !== aTime) return bTime - aTime;
    if (a.rootId !== b.rootId) return a.rootId.localeCompare(b.rootId);
    return a.path.localeCompare(b.path);
  });

  const truncated = matches.length > limit;
  return {
    entries: matches.slice(0, limit),
    roots: rootStatuses,
    truncated,
  };
}

/**
 * 创建面向 folderRead: 3 的多根目录访问客户端，支持真实宿主与浏览器预览演示。
 * 输入：`demoMode`（是否在普通浏览器开启只读演示数据）。
 * 输出：包含根目录管理、单层列表、`getRecentFiles`、打开与定位方法的客户端对象。
 */
export function createFolderHostClient(demoMode = false) {
  const demoStore = new Map(
    INITIAL_DEMO_ROOTS.map((r) => [
      r.rootId,
      { rootId: r.rootId, rootLabel: r.rootLabel, status: r.status, tree: r.tree },
    ]),
  );
  let extraAdded = false;

  return {
    isDemo: Boolean(demoMode),

    /**
     * 获取当前页面已授权的全部根目录列表及可用状态。
     */
    async getRoots() {
      if (demoMode) {
        return {
          roots: Array.from(demoStore.values()).map(({ rootId, rootLabel, status }) => ({
            rootId,
            rootLabel,
            status,
          })),
        };
      }
      const bridge = getTauriBridge();
      if (!bridge) {
        throw createHostError('hostUnavailable', '当前不在 PinPage 宿主环境中');
      }
      try {
        const res = await bridge.invoke('folder_roots');
        const roots = Array.isArray(res?.roots)
          ? res.roots
              .filter((r) => r && r.rootId)
              .map((r) => ({
                rootId: String(r.rootId),
                rootLabel: String(r.rootLabel || '未命名目录'),
                status: r.status === 'missing' ? 'missing' : 'ok',
              }))
          : [];
        return { roots };
      } catch (err) {
        throw mapHostError(err);
      }
    },

    /**
     * 调用原生目录选择器追加一个新的授权根目录。
     */
    async addRoot() {
      if (demoMode) {
        if (!extraAdded) {
          extraAdded = true;
          demoStore.set(EXTRA_DEMO_ROOT.rootId, { ...EXTRA_DEMO_ROOT });
          return {
            rootId: EXTRA_DEMO_ROOT.rootId,
            rootLabel: EXTRA_DEMO_ROOT.rootLabel,
            deduplicated: false,
          };
        }
        return {
          rootId: 'demo_work',
          rootLabel: '工作项目',
          deduplicated: true,
        };
      }
      const bridge = getTauriBridge();
      if (!bridge) {
        throw createHostError('hostUnavailable', '当前不在 PinPage 宿主环境中');
      }
      try {
        const res = await bridge.invoke('folder_pick', { mode: 'add' });
        if (!res || typeof res !== 'object') return null;
        return {
          rootId: String(res.rootId),
          rootLabel: String(res.rootLabel || '未命名目录'),
          deduplicated: Boolean(res.deduplicated),
        };
      } catch (err) {
        throw mapHostError(err);
      }
    },

    /**
     * 重新选择指定 rootId 对应的物理目录，保留其 ID 与排列顺序。
     */
    async replaceRoot(rootId) {
      if (!rootId) {
        throw createHostError('folderPickInvalid', '缺少要替换的根目录标识');
      }
      if (demoMode) {
        const item = demoStore.get(rootId);
        if (!item) {
          throw createHostError('folderNoGrant', '演示目录不存在');
        }
        item.status = 'ok';
        return { rootId: item.rootId, rootLabel: item.rootLabel };
      }
      const bridge = getTauriBridge();
      if (!bridge) {
        throw createHostError('hostUnavailable', '当前不在 PinPage 宿主环境中');
      }
      try {
        const res = await bridge.invoke('folder_pick', { mode: 'replace', rootId });
        if (!res || typeof res !== 'object') return null;
        return {
          rootId: String(res.rootId || rootId),
          rootLabel: String(res.rootLabel || '已授权目录'),
        };
      } catch (err) {
        throw mapHostError(err);
      }
    },

    /**
     * 撤销指定 rootId 的授权记录。
     */
    async revokeRoot(rootId) {
      if (!rootId) {
        throw createHostError('folderNoGrant', '未指定要移除的根目录');
      }
      if (demoMode) {
        const removed = demoStore.delete(rootId);
        if (rootId === EXTRA_DEMO_ROOT.rootId) extraAdded = false;
        return { removed };
      }
      const bridge = getTauriBridge();
      if (!bridge) {
        throw createHostError('hostUnavailable', '当前不在 PinPage 宿主环境中');
      }
      try {
        const res = await bridge.invoke('folder_revoke', { rootId });
        return { removed: Boolean(res?.removed) };
      } catch (err) {
        throw mapHostError(err);
      }
    },

    /**
     * 列出指定根目录内某一相对路径下的直接子条目（含 createdMs / modifiedMs）。
     */
    async listFolder(rootId, relPath = '') {
      if (!rootId) {
        throw createHostError('folderNoGrant', '未选择有效的授权根目录');
      }
      const cleanPath = normalizeRelPath(relPath);
      if (demoMode) {
        const root = demoStore.get(rootId);
        if (!root) throw createHostError('folderNoGrant', '示例根目录未授权');
        if (root.status === 'missing') throw createHostError('folderRootMissing', '示例目录已失效');
        const rows = root.tree[cleanPath];
        if (!rows) throw createHostError('folderNotFound', '示例目录不存在');
        return {
          rootId: root.rootId,
          rootLabel: root.rootLabel,
          entries: rows.map((entry) => ({ ...entry })),
          truncated: false,
        };
      }
      const bridge = getTauriBridge();
      if (!bridge) {
        throw createHostError('hostUnavailable', '当前不在 PinPage 宿主环境中');
      }
      try {
        const data = await bridge.invoke('folder_list', { rootId, path: cleanPath });
        return {
          rootId: String(data?.rootId || rootId),
          rootLabel: String(data?.rootLabel || '已授权文件夹'),
          entries: Array.isArray(data?.entries) ? data.entries : [],
          truncated: Boolean(data?.truncated),
        };
      } catch (err) {
        throw mapHostError(err);
      }
    },

    /**
     * 查询多个授权根目录下近期创建或修改的普通文件列表（folder_recent）。
     * 输入：`{ rootIds, sinceMs, limit }`。
     * 输出：`{ entries: [{ rootId, path, createdMs, modifiedMs }], roots: [{ rootId, status }], truncated }`。
     */
    async getRecentFiles({ rootIds, sinceMs, limit = 100 }) {
      const uniqueRootIds = [];
      const seen = new Set();
      for (const id of rootIds || []) {
        const clean = String(id || '').trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          uniqueRootIds.push(clean);
        }
      }
      if (uniqueRootIds.length === 0 || uniqueRootIds.length > 16) {
        throw createHostError('folderRecentInvalid', '查询的授权根目录数量需在 1～16 个之间');
      }
      const cleanSinceMs = Math.max(0, Math.floor(Number(sinceMs) || 0));
      const cleanLimit = Math.min(200, Math.max(1, Math.floor(Number(limit) || 100)));

      if (demoMode) {
        return collectDemoRecentFiles(demoStore, uniqueRootIds, cleanSinceMs, cleanLimit);
      }
      const bridge = getTauriBridge();
      if (!bridge) {
        throw createHostError('hostUnavailable', '当前不在 PinPage 宿主环境中');
      }
      try {
        const data = await bridge.invoke('folder_recent', {
          rootIds: uniqueRootIds,
          sinceMs: cleanSinceMs,
          limit: cleanLimit,
        });
        return {
          entries: Array.isArray(data?.entries)
            ? data.entries
                .filter((item) => item && item.rootId && item.path)
                .map((item) => ({
                  rootId: String(item.rootId),
                  path: String(item.path),
                  createdMs: item.createdMs == null ? null : Number(item.createdMs),
                  modifiedMs: item.modifiedMs == null ? null : Number(item.modifiedMs),
                }))
            : [],
          roots: Array.isArray(data?.roots)
            ? data.roots.map((r) => ({
                rootId: String(r.rootId),
                status: String(r.status || 'complete'),
              }))
            : [],
          truncated: Boolean(data?.truncated),
        };
      } catch (err) {
        throw mapHostError(err);
      }
    },

    /**
     * 使用系统默认关联程序打开指定授权根目录内的文件。
     */
    async openFile(rootId, relPath) {
      if (!rootId) {
        throw createHostError('folderNoGrant', '未指定授权根目录');
      }
      const cleanPath = normalizeRelPath(relPath);
      if (!cleanPath) {
        throw createHostError('folderPathInvalid', '文件路径不能为空');
      }
      if (demoMode) {
        return { opened: true, demo: true, rootId, path: cleanPath };
      }
      const bridge = getTauriBridge();
      if (!bridge) {
        throw createHostError('hostUnavailable', '当前不在 PinPage 宿主环境中');
      }
      try {
        await bridge.invoke('folder_open', { rootId, path: cleanPath });
        return { opened: true, demo: false, rootId, path: cleanPath };
      } catch (err) {
        throw mapHostError(err);
      }
    },

    /**
     * 在系统资源管理器中定位目标条目或打开对应目录。
     */
    async revealPath(rootId, relPath = '') {
      if (!rootId) {
        throw createHostError('folderNoGrant', '未指定授权根目录');
      }
      const cleanPath = normalizeRelPath(relPath);
      if (demoMode) {
        return { revealed: true, demo: true, rootId, path: cleanPath };
      }
      const bridge = getTauriBridge();
      if (!bridge) {
        throw createHostError('hostUnavailable', '当前不在 PinPage 宿主环境中');
      }
      try {
        await bridge.invoke('folder_reveal', { rootId, path: cleanPath });
        return { revealed: true, demo: false, rootId, path: cleanPath };
      } catch (err) {
        throw mapHostError(err);
      }
    },
  };
}
