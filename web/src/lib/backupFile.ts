import { registerPlugin } from '@capacitor/core';
import { isNativeCapacitorRuntime } from './api';

interface BackupFilePlugin {
  /** Opens Android's "Save to…" screen; `saved` is false if it was cancelled. */
  save(options: {
    filename: string;
    content: string;
  }): Promise<{ saved: boolean }>;
}

// Native half: web/android/.../BackupFilePlugin.java
const BackupFile = registerPlugin<BackupFilePlugin>('BackupFile');

/** True once the file is written (or, in a browser, handed to its downloads). */
export async function saveBackupFile(
  filename: string,
  content: string,
): Promise<boolean> {
  if (isNativeCapacitorRuntime()) {
    // Android's WebView silently ignores browser-style downloads
    return (await BackupFile.save({ filename, content })).saved;
  }
  const url = URL.createObjectURL(
    new Blob([content], { type: 'application/json' }),
  );
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  return true;
}
