export interface NavMetrics {
  statusBarHeight: number;
  capsuleTop: number;
  capsuleHeight: number;
  capsuleRightInset: number;
  navBottom: number;
}

export function getNavMetrics(): NavMetrics {
  let statusBarHeight = 24;
  let windowWidth = 375;

  try {
    if (typeof wx.getWindowInfo === 'function') {
      const info = wx.getWindowInfo();
      statusBarHeight = info.statusBarHeight || 24;
      windowWidth = info.windowWidth || 375;
    } else {
      const sys = wx.getSystemInfoSync();
      statusBarHeight = sys.statusBarHeight || 24;
      windowWidth = sys.windowWidth || 375;
    }
  } catch {
    // keep safe defaults
  }

  let capsuleTop = statusBarHeight + 6;
  let capsuleHeight = 32;
  let capsuleRightInset = 104;

  try {
    const rect = wx.getMenuButtonBoundingClientRect();
    if (rect && rect.height > 0) {
      capsuleTop = rect.top;
      capsuleHeight = rect.height;
      capsuleRightInset = Math.max(96, windowWidth - rect.left + 12);
    }
  } catch {
    // keep safe defaults
  }

  return {
    statusBarHeight,
    capsuleTop,
    capsuleHeight,
    capsuleRightInset,
    navBottom: capsuleTop + capsuleHeight + 10,
  };
}
