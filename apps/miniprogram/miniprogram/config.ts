export type ApiMode = 'local' | 'http' | 'cloudrun';

export const APP_CONFIG = {
  /**
   * - 'local': 纯本地离线引擎模式（默认，微信开发者工具打开即用，无需启动后端）
   * - 'http': 连接本地开发服务器 http://127.0.0.1:3000
   * - 'cloudrun': 通过 wx.cloud.callContainer 连接微信云托管（上线推荐，免域名备案）
   */
  API_MODE: 'cloudrun' as ApiMode,

  /** 本地调试地址（API_MODE === 'http' 时生效） */
  HTTP_BASE_URL: 'http://127.0.0.1:3000',

  /** 微信云托管环境 ID 与服务名（API_MODE === 'cloudrun' 时生效） */
  CLOUD_ENV: 'prod-d1gshp0m9b5f9d955',
  CLOUD_SERVICE: 'lets-meet-server',
};
