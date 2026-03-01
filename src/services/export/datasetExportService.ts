import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { zip } from 'react-native-zip-archive';
import { ensureDatasetStructure } from '../dataset/datasetService';

function requireCacheDirectory(): string {
  if (FileSystem.cacheDirectory) {
    return FileSystem.cacheDirectory;
  }

  if (FileSystem.documentDirectory) {
    return FileSystem.documentDirectory;
  }

  throw new Error('No writable cache/document directory is available for zip export.');
}

function fileUriToNativePath(fileUri: string): string {
  if (!fileUri.startsWith('file://')) {
    return fileUri;
  }

  return decodeURIComponent(fileUri.replace('file://', ''));
}

function nativePathToFileUri(nativePath: string): string {
  if (nativePath.startsWith('file://')) {
    return nativePath;
  }

  const normalized = nativePath.replace(/\\/g, '/');
  const encoded = encodeURI(normalized).replace(/#/g, '%23');
  return normalized.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
}

function formatZipTimestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const sec = pad(date.getSeconds());
  return `${yyyy}${mm}${dd}_${hh}${min}${sec}`;
}

function stripTrailingSlash(path: string): string {
  return path.endsWith('/') ? path.slice(0, -1) : path;
}

export type ExportDatasetZipResult = {
  zipUri: string;
  zipFileName: string;
};

export async function exportDatasetZip(): Promise<ExportDatasetZipResult> {
  const paths = await ensureDatasetStructure();

  const sharingAvailable = await Sharing.isAvailableAsync();
  if (!sharingAvailable) {
    throw new Error('Sharing is not available on this device.');
  }

  const cacheDirUri = requireCacheDirectory();
  const zipFileName = `cry_dataset_${formatZipTimestamp(new Date())}.zip`;
  const zipUri = `${cacheDirUri}${zipFileName}`;

  await FileSystem.deleteAsync(zipUri, { idempotent: true });

  const sourcePath = stripTrailingSlash(fileUriToNativePath(paths.rootDirUri));
  const targetPath = fileUriToNativePath(zipUri);

  const zippedPath = await zip(sourcePath, targetPath);
  const finalZipUri = nativePathToFileUri(zippedPath);

  const zipInfo = await FileSystem.getInfoAsync(finalZipUri);
  const isValidZip =
    zipInfo.exists &&
    !zipInfo.isDirectory &&
    typeof zipInfo.size === 'number' &&
    zipInfo.size > 0;

  if (!isValidZip) {
    throw new Error('Zip export failed: generated file is missing or empty.');
  }

  await Sharing.shareAsync(finalZipUri, {
    dialogTitle: 'Exporter le dataset BabyCry',
    mimeType: 'application/zip',
    UTI: 'public.zip-archive',
  });

  return {
    zipUri: finalZipUri,
    zipFileName,
  };
}

