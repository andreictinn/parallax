import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.andreictinn.parallax',
  appName: 'Parallax',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#FAF6F0',
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'css',
      initialViewportFitValueHint: 'cover',
    },
  },
};

export default config;
