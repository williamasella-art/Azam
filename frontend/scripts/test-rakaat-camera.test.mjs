import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const meter = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamCameraLight.kt');
const module = read('modules/azam-blocker/android/src/main/java/com/azam/blocker/AzamBlockerModule.kt');
const api = read('modules/azam-blocker/src/index.ts');
const sheet = read('src/components/RakaatCounter.tsx');
const ui4 = read('src/i18n-ui4.ts');
const ui6 = read('src/i18n-ui6.ts');

test('the front-camera light meter reads only an average brightness and keeps no picture', () => {
  assert.match(meter, /CameraCharacteristics\.LENS_FACING_FRONT/);
  assert.match(meter, /checkSelfPermission\(Manifest\.permission\.CAMERA\) != PackageManager\.PERMISSION_GRANTED\) return false/);
  assert.match(meter, /ImageReader\.newInstance\(size\.first, size\.second, ImageFormat\.YUV_420_888, 2\)/);
  assert.match(meter, /luma = CameraLightRule\.meanLuma\(plane\.buffer[^)]*\)\s+\} finally \{\s+image\.close\(\)/);
  assert.match(meter, /CaptureResult\.SENSOR_EXPOSURE_TIME/);
  assert.match(meter, /CaptureResult\.SENSOR_SENSITIVITY/);
  assert.match(meter, /CaptureRequest\.CONTROL_AE_MODE_ON/);
  assert.doesNotMatch(meter, /FileOutputStream|compress\(|MediaStore|Bitmap|createCaptureRequest\(CameraDevice\.TEMPLATE_STILL_CAPTURE/);
  // Closing happens on the camera thread with the objects of that run, so a quick restart is safe.
  assert.match(meter, /if \(oldHandler == null \|\| !oldHandler\.post\(close\)\) close\.run\(\)/);
});

test('the module exposes start, stop and availability, and stops the camera when torn down', () => {
  assert.match(module, /Events\("onHeading", "onProximity", "onCameraLight"[^)]*\)/);
  assert.match(module, /Function\("startCameraLight"\)/);
  assert.match(module, /Function\("stopCameraLight"\) \{ cameraLight\?\.stop\(\) \}/);
  assert.match(module, /Function\("hasFrontCamera"\)/);
  assert.match(module, /cameraLight\?\.stop\(\)\s+cameraLight = null/);
  assert.match(api, /export function watchCameraLight\(listener: \(lux: number\) => void, onError\?: \(\) => void\)/);
  assert.match(api, /export function hasFrontCamera\(\): boolean/);
});

test('the counter measures with the front camera when the light sensor is missing or reads 0, after asking for the camera', () => {
  assert.match(sheet, /const camera = frontCamera && \(sensor === false \|\| lightZero\);/);
  assert.match(sheet, /PermissionsAndroid\.request\(PermissionsAndroid\.PERMISSIONS\.CAMERA\) === PermissionsAndroid\.RESULTS\.GRANTED/);
  assert.match(sheet, /if \(!granted\) \{ notify\(t\('ui4\.rakaat\.cameraDenied'\)\); picked\.current = true; setMode\('touch'\); return; \}/);
  assert.match(sheet, /<RakaatSession mode=\{running\} camera=\{running === 'sensor' && runCamera\}/);
  assert.match(sheet, /light = watchCameraLight\(value => \{ lux = value; \}, failed\);/);
  assert.match(sheet, /cameraFailed \? t\('ui4\.rakaat\.cameraFailed'\)/);
  assert.match(sheet, /t\(camera \? 'ui4\.rakaat\.cameraPrivacy' : 'ui4\.rakaat\.privacy2'\)/);
  assert.match(sheet, /camera \? 'ui4\.rakaat\.modeCamera' : 'ui9\.rk\.modeLight'/);
  for (const key of ['modeCamera', 'cameraSwitch', 'cameraPrivacy', 'cameraDenied', 'cameraFailed']) {
    assert.equal((ui4.match(new RegExp(`"ui4\\.rakaat\\.${key}": "`, 'g')) || []).length, 4, key);
  }
  assert.match(ui4, /"ui4\.rakaat\.cameraPrivacy": "Kamera depan menyala selama salat \(ada titik hijau\) hanya untuk mengukur terang\. Gambar tidak disimpan dan tidak dikirim\."/);
});

test('finger touch: the hand stays in its sujud place and the phone lies beside it', () => {
  assert.match(ui6, /"ui9\.rk\.t1": "Letakkan HP di sajadah dengan layar menghadap ke atas, tepat di samping tempat tanganmu saat sujud\."/);
  assert.match(ui6, /"ui9\.rk\.t2": "Setiap sujud, tangan tetap di posisi biasa\. Angkat sedikit jari telunjuk/);
  assert.equal((ui6.match(/"ui9\.rk\.t1": "/g) || []).length, 4);
});
