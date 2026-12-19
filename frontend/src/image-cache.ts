/**
 * expo-image cache policy for a picture.
 *
 * A bundled picture (a require() number) is an Android resource, and its numeric id can change from
 * one build to the next when pictures are added. expo-image keys its disk cache on that id and only
 * clears it when the versionCode changes, so after an update without a new versionCode (every test
 * build) the disk cache can show another picture: the Senja backdrop where Langit was chosen.
 * Bundled pictures are in the app already, so they are kept in memory only, which starts empty on
 * every launch. Files and web addresses keep the disk cache: their address does not change.
 */
export function imageCache(source: unknown): 'memory' | 'memory-disk' {
  return typeof source === 'number' ? 'memory' : 'memory-disk';
}
