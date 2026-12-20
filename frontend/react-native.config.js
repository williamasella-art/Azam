// The Meta (Facebook) SDK goes into the Android app only when the build has the Meta App ID and client
// token (same rule as app.config.ts). Without them the app carries none of its code, its advertising-ID
// permissions or its startup work. iOS never links it: ad events are Android only (see package.json).
const metaAppId = (process.env.META_APP_ID || '').trim();
const metaEnabled = /^\d+$/.test(metaAppId) && !!(process.env.META_CLIENT_TOKEN || '').trim();

module.exports = {
  dependencies: {
    'react-native-fbsdk-next': { platforms: { ios: null, ...(metaEnabled ? {} : { android: null }) } },
  },
};
