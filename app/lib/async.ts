/** 把异步任务推迟到微任务里启动（避免在组件函数体 / 追踪作用域里同步写信号） */
export function kick(task: () => void | Promise<void>): void {
  queueMicrotask(() => {
    try {
      const result = task();
      if (result && typeof (result as Promise<void>).catch === "function") {
        void (result as Promise<void>).catch(() => {});
      }
    } catch {
      /* 各加载函数自行处理错误 */
    }
  });
}
