import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.andreictinn.parallax',
  appName: 'Parallax',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#FAF6F0',
  },
};

export default config;
