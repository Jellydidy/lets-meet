import { APP_CONFIG } from './config';

App({
  onLaunch() {
    if (APP_CONFIG.API_MODE === 'cloudrun' && wx.cloud) {
      wx.cloud.init({
        env: APP_CONFIG.CLOUD_ENV,
        traceUser: true,
      });
    }
  },
});
